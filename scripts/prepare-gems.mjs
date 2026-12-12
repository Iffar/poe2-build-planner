#!/usr/bin/env node
// Builds the skill-gem and unique-item data the planner's Skills and Gear
// workshops use, from Path of Building (PoE2)'s generated data files.
// PoB is MIT; the game data and gem art inside it are (c) Grinding Gear Games.
//
// Outputs (all served same-origin, git-ignored, regenerated on dev/build):
//   public/data/gems.json      active skills + supports (name, colour, tags,
//                              description, skill types for socket rules,
//                              gem cutting tables from RePoE)
//   public/assets/gem-icons.png  64px icon sheet, 32 per row (gems.json → icon)
//   public/data/uniques.json   unique items by slot with their mod lines
//
// No npm deps: Node's zlib does zstd, BC1 is decoded here, PNG written here.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import zlib from "node:zlib";

const APP = join(dirname(fileURLToPath(import.meta.url)), "..");
const PUB = join(APP, "public");
const REPO = process.env.POB_REPO || "https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2.git";
// Pinned commit on PoB-PoE2's default branch (their release tags lag the
// 1.0 data). Bump to pick up new gems/uniques.
const REF = process.env.POB_REF || "9a6af7793233bdf4d7e7d8be50896d58a02f98e1";
const CACHE = join(APP, ".cache", "pob-poe2");
const SPARSE = ["/src/Data/Gems.lua", "/src/Data/Skills/", "/src/Data/Uniques/", "/src/Data/Bases/"];

function git(...args) {
  return execFileSync("git", args, { stdio: ["ignore", "pipe", "inherit"] }).toString();
}

// ---- fetch -----------------------------------------------------------------
if (!existsSync(join(CACHE, ".git"))) {
  mkdirSync(CACHE, { recursive: true });
  git("init", "--quiet", CACHE);
  git("-C", CACHE, "remote", "add", "origin", REPO);
  git("-C", CACHE, "config", "remote.origin.promisor", "true");
  git("-C", CACHE, "config", "remote.origin.partialclonefilter", "blob:none");
  git("-C", CACHE, "sparse-checkout", "set", "--no-cone", ...SPARSE);
}
// Older caches were set up before Bases/ was needed: widen the checkout.
git("-C", CACHE, "sparse-checkout", "set", "--no-cone", ...SPARSE);
let have = "";
try {
  have = execFileSync("git", ["-C", CACHE, "rev-parse", "HEAD"], { stdio: ["ignore", "pipe", "ignore"] }).toString().trim();
} catch {}
if (have !== REF) {
  git("-C", CACHE, "fetch", "--quiet", "--depth", "1", "--filter=blob:none", "origin", REF);
  git("-C", CACHE, "checkout", "--quiet", REF);
}
const DATA = join(CACHE, "src", "Data");

// ---- gem cutting tables ------------------------------------------------------
// PoB doesn't export which gem cutting table (Bow, Mace, Elemental, Occult,
// Primal…) a gem is cut at. RePoE's PoE2 export does (SkillGems.CraftingTypes),
// so take just that one field from its skill_gems.json, pinned by commit.
const REPOE_REPO = process.env.REPOE_REPO || "https://github.com/repoe-fork/poe2.git";
const REPOE_REF = process.env.REPOE_REF || "4eb0262760c83dde068921479bfa689bb9d576cd";
const REPOE_CACHE = join(APP, ".cache", "repoe-poe2");
if (!existsSync(join(REPOE_CACHE, ".git"))) {
  mkdirSync(REPOE_CACHE, { recursive: true });
  git("init", "--quiet", REPOE_CACHE);
  git("-C", REPOE_CACHE, "remote", "add", "origin", REPOE_REPO);
}
let repoeJson;
try {
  repoeJson = execFileSync("git", ["-C", REPOE_CACHE, "show", `${REPOE_REF}:data/skill_gems.json`], { stdio: ["ignore", "pipe", "ignore"], maxBuffer: 64 << 20 });
} catch {
  git("-C", REPOE_CACHE, "fetch", "--quiet", "--depth", "1", "--filter=blob:none", "origin", REPOE_REF);
  repoeJson = execFileSync("git", ["-C", REPOE_CACHE, "show", `${REPOE_REF}:data/skill_gems.json`], { stdio: ["ignore", "pipe", "inherit"], maxBuffer: 64 << 20 });
}
const tablesById = new Map(); // gem item id → cutting tables
const tablesByName = new Map();
for (const [id, g] of Object.entries(JSON.parse(repoeJson.toString()))) {
  // "Coming Soon" placeholders sit in tables with no real gems yet.
  if (!g.crafting_types?.length || g.base_item?.display_name === "Coming Soon") continue;
  tablesById.set(id.replace("/Gems/", "/Gem/"), g.crafting_types);
  if (!tablesByName.has(g.base_item.display_name)) tablesByName.set(g.base_item.display_name, g.crafting_types);
}
// Gems newer than RePoE's export (e.g. 1.0's Sword and Dagger skills) fall back
// to the weapon they need: a weapon's skills are cut at that weapon's table.
const WEAPON_TABLES = ["Sword", "Dagger", "Bow", "Crossbow", "Spear", "Quarterstaff", "Mace", "Axe", "Flail"];
const tablesOf = (g) => {
  const t = tablesById.get(String(g.gameId).replace("/Gems/", "/Gem/")) ?? tablesByName.get(g.name);
  if (t) return t;
  if (!g.Tier || !g.weaponRequirements) return [];
  return WEAPON_TABLES.filter((x) => new RegExp(`\\b${x}`).test(g.weaponRequirements));
};

// ---- a small Lua table reader (enough for PoB's generated data) -------------
function parseLua(src, start = 0) {
  let i = start;
  const ws = () => {
    for (;;) {
      while (i < src.length && /\s/.test(src[i])) i++;
      if (src.startsWith("--", i)) {
        if (src.startsWith("--[[", i)) i = src.indexOf("]]", i) + 2;
        else while (i < src.length && src[i] !== "\n") i++;
      } else return;
    }
  };
  const str = () => {
    if (src.startsWith("[[", i)) {
      const e = src.indexOf("]]", i);
      const s = src.slice(i + 2, e);
      i = e + 2;
      return s;
    }
    const q = src[i++];
    let s = "";
    while (src[i] !== q) {
      if (src[i] === "\\") {
        const c = src[i + 1];
        s += c === "n" ? "\n" : c === "t" ? "\t" : c;
        i += 2;
      } else s += src[i++];
    }
    i++;
    return s;
  };
  const value = () => {
    ws();
    const c = src[i];
    if (c === "{") return table();
    if (c === '"' || c === "'" || src.startsWith("[[", i)) return str();
    const m = /^(-?[0-9.]+(?:e-?\d+)?|true|false|nil|[A-Za-z_][\w.]*(?:\([^)]*\))?)/.exec(src.slice(i, i + 200));
    if (!m) throw new Error("lua parse error at " + i + ": " + src.slice(i, i + 40));
    i += m[0].length;
    const t = m[0];
    if (t === "true") return true;
    if (t === "false") return false;
    if (t === "nil") return null;
    if (/^-?[0-9]/.test(t)) return Number(t);
    return t; // identifiers like SkillType.Spell stay as strings
  };
  const table = () => {
    i++; // {
    const arr = [];
    const obj = {};
    let isObj = false;
    for (;;) {
      ws();
      if (src[i] === "}") {
        i++;
        break;
      }
      let key = null;
      if (src[i] === "[" && src[i + 1] !== "[") {
        i++;
        key = value();
        ws();
        i++; // ]
        ws();
        i++; // =
      } else {
        const m = /^([A-Za-z_]\w*)\s*=(?!=)/.exec(src.slice(i, i + 100));
        if (m) {
          key = m[1];
          i += m[0].length;
        }
      }
      const v = value();
      if (key === null) arr.push(v);
      else {
        obj[key] = v;
        isObj = true;
      }
      ws();
      if (src[i] === "," || src[i] === ";") i++;
    }
    if (!isObj) return arr;
    arr.forEach((v, k) => (obj[k + 1] = v));
    return obj;
  };
  const v = value();
  return { v, end: i };
}

const readLuaReturn = (file) => {
  const src = readFileSync(file, "utf8");
  return parseLua(src, src.indexOf("return") + 6).v;
};

// skills["Id"] = { ... } blocks; statSets/levels are skipped (not needed).
function readSkills(file) {
  const src = readFileSync(file, "utf8");
  const out = {};
  const re = /^skills\["([^"]+)"\]\s*=\s*\{/gm;
  let m;
  while ((m = re.exec(src))) {
    const id = m[1];
    const body = src.slice(m.index, src.indexOf("\n}", m.index));
    const field = (k) => {
      const r = new RegExp(`^\\t${k} = (.*?),?$`, "m").exec(body);
      return r ? r[1] : null;
    };
    const q = (k) => {
      const r = new RegExp(`^\\t${k} = "((?:[^"\\\\]|\\\\.)*)"`, "m").exec(body);
      return r ? r[1].replace(/\\"/g, '"').replace(/\\n/g, "\n") : null;
    };
    const types = (k) => {
      const f = field(k);
      if (!f) return [];
      return [...f.matchAll(/SkillType\.(\w+)/g)].map((x) => x[1]);
    };
    out[id] = {
      name: q("name"),
      icon: q("icon"),
      description: q("description"),
      color: Number(field("color") || 0),
      support: field("support") === "true",
      hidden: field("hidden") === "true",
      skillTypes: types("skillTypes"),
      require: types("requireSkillTypes"),
      exclude: types("excludeSkillTypes"),
      // Spirit reserved at gem level 1 (persistent skills only).
      spirit: Number((/spiritReservationFlat = (\d+)/.exec(body) || [])[1] ?? 0),
      // Character level each gem level needs (index 0 = gem level 1).
      levelReq: [...body.matchAll(/levelRequirement = (\d+)/g)].map((x) => Number(x[1])),
      family: (/^\tgemFamily = \{\s*"([^"]+)"/m.exec(body) || [])[1] ?? null,
    };
  }
  return out;
}

// ---- gems ------------------------------------------------------------------
const gemsLua = readLuaReturn(join(DATA, "Gems.lua"));
const skills = {};
for (const f of readdirSync(join(DATA, "Skills"))) {
  if (f.endsWith(".lua") && f !== "SkillAssets.lua") Object.assign(skills, readSkills(join(DATA, "Skills", f)));
}
const assets = readLuaReturn(join(DATA, "Skills", "SkillAssets.lua"));
const ICON_SHEET = "gem-icons_64_64_BC1.dds.zst";
const iconLayer = assets.ddsCoords[ICON_SHEET]; // icon path → 1-based layer

const ATTR = { 1: "str", 2: "dex", 3: "int" };
const actives = [];
const supports = [];
const usedLayers = new Map(); // layer → sheet index
const seen = new Set();
for (const g of Object.values(gemsLua)) {
  const name = g.name;
  if (!name || name.includes("[DNT") || name.startsWith("Uncut") || seen.has(name)) continue;
  const sk = skills[g.grantedEffectId];
  if (!sk || sk.hidden || name.includes("{")) continue;
  const tags = g.tagString ? g.tagString.split(", ").filter(Boolean) : [];
  const attr = ATTR[sk.color] ?? (g.reqStr ? "str" : g.reqDex ? "dex" : g.reqInt ? "int" : "none");
  const base = { name, attr, tags, desc: sk.description ?? "", tables: tablesOf(g) };
  if (g.gemType === "Support") {
    supports.push({ ...base, family: sk.family ?? name.replace(/ [IVX]+$/, ""), require: sk.require, exclude: sk.exclude });
  } else if (g.tags?.grants_active_skill && attr !== "none") {
    // Colourless "gems" are skills granted by items or ascendancies, not cut.
    let icon = -1;
    const layer = sk.icon ? iconLayer[sk.icon] : undefined;
    if (layer) {
      if (!usedLayers.has(layer)) usedLayers.set(layer, usedLayers.size);
      icon = usedLayers.get(layer);
    }
    const tier = g.Tier ?? 0;
    actives.push({
      ...base,
      // Uncut Spirit Gems cut into persistent skills at tiers 4, 8 and 14;
      // Uncut Skill Gems cover the odd tiers (persistent minions included).
      // Untiered (item/ascendancy) skills go by their Persistent tag.
      kind: (tier > 0 ? tier % 2 === 0 : tags.includes("Persistent")) ? "spirit" : "skill",
      spirit: sk.spirit || 0,
      type: g.gemType,
      tier,
      weapon: g.weaponRequirements ?? "",
      types: sk.skillTypes,
      icon,
      // Attribute requirement weights (0-100) and the character level each gem
      // level needs, for PoB's requirement formula (src/lib/stats.ts).
      reqW: [g.reqStr || 0, g.reqDex || 0, g.reqInt || 0],
      levelReq: sk.levelReq.slice(0, 40),
    });
  } else continue;
  seen.add(name);
}
// By gem tier (as cut from uncut gems), untiered skills last.
const byTier = (a, b) => (a.tier || 99) - (b.tier || 99) || a.name.localeCompare(b.name);
actives.sort(byTier);
supports.sort((a, b) => a.name.localeCompare(b.name));

// ---- gem icons: zstd → DDS (DX10 BC1 texture array) → PNG sheet ------------
function decodeBC1(src, off, w, h) {
  const out = new Uint8Array(w * h * 4);
  const c = new Uint8Array(16);
  const rgb = (v, o) => {
    c[o] = ((v >> 11) & 31) * 255 / 31;
    c[o + 1] = ((v >> 5) & 63) * 255 / 63;
    c[o + 2] = (v & 31) * 255 / 31;
    c[o + 3] = 255;
  };
  for (let by = 0; by < h / 4; by++)
    for (let bx = 0; bx < w / 4; bx++) {
      const c0 = src[off] | (src[off + 1] << 8);
      const c1 = src[off + 2] | (src[off + 3] << 8);
      rgb(c0, 0);
      rgb(c1, 4);
      for (let k = 0; k < 3; k++) {
        if (c0 > c1) {
          c[8 + k] = (2 * c[k] + c[4 + k]) / 3;
          c[12 + k] = (c[k] + 2 * c[4 + k]) / 3;
        } else {
          c[8 + k] = (c[k] + c[4 + k]) / 2;
          c[12 + k] = 0;
        }
      }
      c[11] = 255;
      c[15] = c0 > c1 ? 255 : 0;
      const bits = src[off + 4] | (src[off + 5] << 8) | (src[off + 6] << 16) | (src[off + 7] << 24);
      for (let p = 0; p < 16; p++) {
        const idx = (bits >>> (p * 2)) & 3;
        const x = bx * 4 + (p & 3);
        const y = by * 4 + (p >> 2);
        out.set(c.subarray(idx * 4, idx * 4 + 4), (y * w + x) * 4);
      }
      off += 8;
    }
  return out;
}

function crc32(buf) {
  let c = ~0;
  for (let n = 0; n < buf.length; n++) {
    c ^= buf[n];
    for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1;
  }
  return ~c >>> 0;
}
function png(w, h, rgba) {
  const chunk = (type, data) => {
    const b = Buffer.alloc(12 + data.length);
    b.writeUInt32BE(data.length, 0);
    b.write(type, 4, "ascii");
    data.copy(b, 8);
    b.writeUInt32BE(crc32(b.subarray(4, 8 + data.length)), 8 + data.length);
    return b;
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 6; // RGBA
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) Buffer.from(rgba.buffer, y * w * 4, w * 4).copy(raw, y * (w * 4 + 1) + 1);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", zlib.deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

const dds = zlib.zstdDecompressSync(readFileSync(join(DATA, "Skills", ICON_SHEET)));
const S = 64;
if (dds.toString("ascii", 0, 4) !== "DDS " || dds.toString("ascii", 84, 88) !== "DX10" || dds.readUInt32LE(128) !== 71)
  throw new Error("unexpected gem icon sheet format");
const mips = dds.readUInt32LE(28) || 1;
let layerBytes = 0;
for (let m = 0, s = S; m < mips; m++, s = Math.max(1, s >> 1)) layerBytes += Math.max(1, Math.ceil(s / 4)) ** 2 * 8;
const COLS = 32;
const n = usedLayers.size;
const rows = Math.max(1, Math.ceil(n / COLS));
const sheet = new Uint8Array(COLS * S * rows * S * 4);
for (const [layer, idx] of usedLayers) {
  const px = decodeBC1(dds, 148 + (layer - 1) * layerBytes, S, S);
  const ox = (idx % COLS) * S;
  const oy = Math.floor(idx / COLS) * S;
  for (let y = 0; y < S; y++) sheet.set(px.subarray(y * S * 4, (y + 1) * S * 4), ((oy + y) * COLS * S + ox) * 4);
}

// ---- item bases: defences, spirit, block and requirements -----------------
const bases = new Map();
for (const f of readdirSync(join(DATA, "Bases"))) {
  if (!f.endsWith(".lua")) continue;
  const src = readFileSync(join(DATA, "Bases", f), "utf8");
  for (const m of src.matchAll(/^itemBases\["[^"]+"\] = \{\n([\s\S]*?)\n\}/gm)) {
    const b = m[1];
    const name = (/^\tname = "([^"]+)"/m.exec(b) || [])[1];
    if (!name || bases.has(name)) continue;
    const num = (re) => Number((re.exec(b) || [])[1] ?? 0);
    const arm = (/^\tarmour = \{([^}]*)\}/m.exec(b) || [])[1] ?? "";
    const a = (k) => Number((new RegExp(`\\b${k} = ([\\d.]+)`).exec(arm) || [])[1] ?? 0);
    const req = (/^\treq = \{([^}]*)\}/m.exec(b) || [])[1] ?? "";
    const r = (k) => Number((new RegExp(`\\b${k} = (\\d+)`).exec(req) || [])[1] ?? 0);
    const base = { ar: a("Armour"), ev: a("Evasion"), es: a("EnergyShield"), block: a("BlockChance"), spirit: num(/^\tspirit = (\d+)/m), req: [r("level"), r("str"), r("dex"), r("int")] };
    // Drop all-zero fields to keep the JSON small.
    for (const k of Object.keys(base)) if (base[k] === 0) delete base[k];
    if (base.req && base.req.every((x) => x === 0)) delete base.req;
    bases.set(name, base);
  }
}

// ---- uniques ---------------------------------------------------------------
// Slot families match the planner's inventory slots.
const SLOT_OF = {
  helmet: "helmet", body: "body", gloves: "gloves", boots: "boots", belt: "belt",
  amulet: "amulet", ring: "ring", shield: "offhand", focus: "offhand", quiver: "offhand",
  flask: "flask", jewel: "jewel",
};
const WEAPONS = ["axe", "bow", "claw", "crossbow", "dagger", "flail", "mace", "sceptre", "spear", "staff", "sword", "talisman", "traptool", "wand"];
const uniques = [];
for (const f of readdirSync(join(DATA, "Uniques"))) {
  if (!f.endsWith(".lua")) continue;
  const kind = f.slice(0, -4);
  const slot = SLOT_OF[kind] ?? (WEAPONS.includes(kind) ? "weapon" : null);
  if (!slot) continue;
  const blocks = readLuaReturn(join(DATA, "Uniques", f));
  for (const b of Object.values(blocks)) {
    if (typeof b !== "string") continue;
    const lines = b.split("\n").map((l) => l.trim()).filter(Boolean);
    const [name, base, ...rest] = lines;
    // Variant lines: keep the last (current) variant only.
    const variants = rest.filter((l) => l.startsWith("Variant:")).length;
    const mods = [];
    let req = "";
    for (const l of rest) {
      if (/^(Variant|League|Source|Selected Variant|Has Alt Variant|Implicits|Sockets|Limited to|Radius|Item Level|Quality|Requires)/.test(l)) {
        if (l.startsWith("Requires")) req = l;
        continue;
      }
      const v = /^\{variant:([\d,]+)\}/.exec(l);
      if (v && variants && !v[1].split(",").map(Number).includes(variants)) continue;
      const text = l.replace(/\{[^}]*\}/g, "").trim();
      if (text) mods.push(text);
    }
    if (name && base) uniques.push({ name, base, slot, kind, mods, req, ...(bases.has(base) ? { stats: bases.get(base) } : {}) });
  }
}
uniques.sort((a, b) => a.name.localeCompare(b.name));

// ---- write -----------------------------------------------------------------
mkdirSync(join(PUB, "data"), { recursive: true });
mkdirSync(join(PUB, "assets"), { recursive: true });
writeFileSync(join(PUB, "assets", "gem-icons.png"), png(COLS * S, rows * S, sheet));
writeFileSync(join(PUB, "data", "gems.json"), JSON.stringify({ source: `PathOfBuilding-PoE2 ${REF.slice(0, 7)}`, iconSize: S, iconCols: COLS, actives, supports }));
writeFileSync(join(PUB, "data", "uniques.json"), JSON.stringify({ source: `PathOfBuilding-PoE2 ${REF.slice(0, 7)}`, uniques }));
console.log(`gems: ${actives.length} skills, ${supports.length} supports, ${n} icons; uniques: ${uniques.length}`);

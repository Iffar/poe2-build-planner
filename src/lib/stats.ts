// Stat totals: add up the mod lines of allocated passives, ascendancy nodes and
// gear into the character sheet numbers people check while planning (life,
// ES, resistances, attributes, spirit…) and group everything else by theme.
//
// This is a sum of lines, not a damage calculator: conditional mods ("while
// on low life") count as if always on, and skill damage isn't computed.
// Formulas and constants follow Path of Building (PoE2): CalcSetup.lua,
// CalcPerform.lua, Misc.lua characterConstants and calcLib.getGemStatRequirement.
import type { BuildInventorySlot, BuildSkill } from "./buildFile";
import type { ActiveGem, GemDb, ItemDb, UniqueItem } from "./gemDb";
import type { Tag } from "./buildState";
import type { AttrPick } from "./shareLink";
import type { ClassInfo, NodeOverride, ParsedTree, TreeNode } from "../types";

/** A value that may be a range (uniques roll), as [low, high]. */
export type R = [number, number];
const Z: R = [0, 0];
const add = (...xs: R[]): R => xs.reduce<R>((a, b) => [a[0] + b[0], a[1] + b[1]], [0, 0]);
const scale = (a: R, k: number): R => [a[0] * k, a[1] * k];
const mulInc = (a: R, inc: R): R => [a[0] * (1 + inc[0] / 100), a[1] * (1 + inc[1] / 100)];

export interface StatSettings {
  level: number | null; // null = from points spent
  weaponSet: 1 | 2 | 3;
  resPenalty: number; // e.g. -60 late game; 0 = none
  questSpirit: number;
}

export const defaultStatSettings = (): StatSettings => ({
  level: null,
  weaponSet: 1,
  resPenalty: 0,
  questSpirit: 100,
});

const ANY_ATTR = /^\+(\d+) to any \[?Attributes?\|?(?:Attributes?)?\]?$/i;

/** A "+5 to any Attribute" passive, where the player picks Str, Dex or Int. */
export const isAnyAttrNode = (n: TreeNode) => n.stats.length === 1 && ANY_ATTR.test(n.stats[0]);

export const ATTR_NAMES = ["Strength", "Dexterity", "Intelligence"] as const;

// ---- parsing ---------------------------------------------------------------

/** "[Armour|Armour] and [Evasion]" → "Armour and Evasion" */
export const cleanLine = (s: string) =>
  s
    .replace(/\[([^\]|]*)\|([^\]]*)\]/g, "$2")
    .replace(/\[([^\]]*)\]/g, "$1")
    .replace(/\s+/g, " ")
    .trim();

const NUM = /\((-?\d+(?:\.\d+)?)\s*-\s*(-?\d+(?:\.\d+)?)\)|(\d+(?:\.\d+)?)/g;

interface Parsed {
  key: string; // lower-case template, "reduced"/"less" folded into "increased"/"more"
  template: string; // display template with # for each number
  vals: R[];
}

export function parseLine(raw: string): Parsed | null {
  const line = cleanLine(raw);
  const vals: R[] = [];
  let template = line.replace(NUM, (_m, a, b, c) => {
    if (c != null) vals.push([+c, +c]);
    else vals.push([+a, +b]);
    return "#";
  });
  if (!vals.length) return null;
  // "10% reduced X" is "-10% increased X"; same for less/more.
  if (vals.length === 1) {
    const flip = /\breduced\b/.test(template) ? ["reduced", "increased"] : /\bless\b/.test(template) ? ["less", "more"] : null;
    if (flip) {
      template = template.replace(new RegExp(`\\b${flip[0]}\\b`), flip[1]);
      vals[0] = [-vals[0][1], -vals[0][0]];
    }
  }
  return { key: template.toLowerCase(), template, vals };
}

// ---- sources ---------------------------------------------------------------

export interface Source {
  label: string; // node or item name
  kind: "passive" | "ascendancy" | "gear";
  lines: string[];
}

interface Line {
  template: string;
  vals: R[];
  more: boolean;
  sources: string[];
}

/** One summed modifier for display. */
export interface ModTotal {
  key: string;
  text: string;
  sources: string[];
}

export interface Check {
  label: string;
  what: "gem" | "item";
  detail: string; // "gem level 18" / base name
  need: [number, number, number]; // str, dex, int
  level?: number;
  short: string[]; // e.g. ["12 Strength"]
}

export interface StatSheet {
  level: number;
  attrs: { str: R; dex: R; int: R };
  anyAttr: { nodes: number; each: number; picked: [number, number, number]; unpicked: string[] };
  life: R;
  mana: R;
  es: R;
  spirit: R;
  armour: R;
  evasion: R;
  accuracy: R;
  block: R;
  moveSpeed: R;
  res: { fire: R; cold: R; lightning: R; chaos: R };
  maxRes: { fire: R; cold: R; lightning: R; chaos: R };
  groups: { title: string; mods: ModTotal[] }[];
  effects: ModTotal[]; // lines with no numbers (keystones, "Grants Skill")
  checks: Check[];
  counts: { passives: number; asc: number; items: number };
}

// ---- formatting --------------------------------------------------------------

const fmtNum = (n: number) => {
  const r = Math.round(n * 10) / 10;
  return Number.isInteger(r) ? String(r) : r.toFixed(1);
};
export const fmtR = (v: R, round = true): string => {
  const f = round ? (n: number) => String(Math.round(n)) : fmtNum;
  return Math.abs(v[0] - v[1]) < 0.05 ? f(v[0]) : `${f(v[0])}–${f(v[1])}`;
};

function render(l: Line): string {
  let i = 0;
  let t = l.template;
  const v0 = l.vals[0];
  // Negative "increased" reads better as "reduced".
  if (l.vals.length === 1 && v0[1] < 0) {
    t = t.replace(/\bincreased\b/, "reduced").replace(/\bmore\b/, "less").replace(/\+#/, "-#");
    return t.replace("#", fmtR([-v0[1], -v0[0]], false));
  }
  return t.replace(/#/g, () => fmtR(l.vals[i++] ?? Z, false));
}

// ---- grouping --------------------------------------------------------------

const GROUPS: [string, RegExp][] = [
  ["Minions, companions and totems", /minion|companion|totem|allies|ally\b/],
  ["Life, mana and recovery", /\blife\b|\bmana\b|energy shield|spirit|recoup|leech|regenerat|recover|flask|charm/],
  ["Defence", /armour|evasion|deflect|block|resist|threshold|damage taken|on you|avoid|ward\b|guard/],
  ["Critical hits", /critical/],
  ["Ailments and debuffs", /ignite|shock|freez|chill|poison|bleed|ailment|electrocut|stun|flammab|\bpin|daze|blind|curse|exposure|break|wither|slow|hinder|maim|intimidat/],
  ["Speed, area and duration", /speed|cooldown|duration|area of effect|\bradius|presence/],
  ["Damage", /damage|penetrat|\badds\b/],
];

// Mods consumed by the sheet's headline numbers (kept out of the groups).
const SHEET_KEYS = new Set(
  [
    "+# to strength",
    "+# to dexterity",
    "+# to intelligence",
    "+# to all attributes",
    "+# to strength and dexterity",
    "+# to strength and intelligence",
    "+# to dexterity and intelligence",
    "+# to any attribute",
    "+# to any attributes",
    "+# to maximum life",
    "#% increased maximum life",
    "+# to maximum mana",
    "#% increased maximum mana",
    "+# to maximum energy shield",
    "#% increased maximum energy shield",
    "+# to spirit",
    "#% increased spirit",
    "+# to armour",
    "#% increased armour",
    "+# to evasion rating",
    "#% increased evasion rating",
    "#% increased armour and evasion",
    "#% increased armour and evasion rating",
    "#% increased armour and energy shield",
    "#% increased evasion and energy shield",
    "#% increased evasion rating and energy shield",
    "#% increased global defences",
    "+# to accuracy rating",
    "#% increased accuracy rating",
    "#% increased movement speed",
    "#% increased block chance",
    "+#% to block chance",
    "+#% to maximum block chance",
    "#% increased energy shield",
  ].concat(
    ...["fire", "cold", "lightning", "chaos"].map((e) => [`+#% to ${e} resistance`, `+#% to maximum ${e} resistance`]),
    "+#% to all elemental resistances",
    "+#% to maximum all elemental resistances",
    "+#% to all maximum elemental resistances",
    "+#% to fire and cold resistances",
    "+#% to fire and lightning resistances",
    "+#% to cold and lightning resistances",
    "+#% to all resistances"
  )
);

// Armour-slot mods that modify the item itself (PoE "local" mods).
const LOCAL_FLAT: Record<string, "ar" | "ev" | "es"> = {
  "+# to armour": "ar",
  "+# to evasion rating": "ev",
  "+# to maximum energy shield": "es",
};
const LOCAL_INC: Record<string, ("ar" | "ev" | "es")[]> = {
  "#% increased armour": ["ar"],
  "#% increased evasion rating": ["ev"],
  "#% increased energy shield": ["es"],
  "#% increased armour and evasion": ["ar", "ev"],
  "#% increased armour and energy shield": ["ar", "es"],
  "#% increased evasion and energy shield": ["ev", "es"],
  "#% increased armour, evasion and energy shield": ["ar", "ev", "es"],
};
const ARMOUR_SLOTS = new Set(["helmet", "body", "gloves", "boots", "offhand"]);

// ---- gem requirements -------------------------------------------------------

/** PoB-PoE2 calcLib.getGemStatRequirement. */
export function gemStatRequirement(reqLevel: number, weight: number): number {
  if (!weight) return 0;
  const req = Math.floor((5 + (reqLevel - 3) * 1.7) * Math.pow(weight / 100, 0.9) + 0.5) + 4;
  return req < 8 ? 0 : req;
}

/** Highest gem level usable at a character level (capped at 20), and its level requirement. */
export function gemLevelAt(g: ActiveGem, charLevel: number): { gemLevel: number; reqLevel: number } {
  const lr = g.levelReq ?? [];
  let gemLevel = 1;
  for (let i = 0; i < Math.min(20, lr.length); i++) if (lr[i] <= charLevel) gemLevel = i + 1;
  return { gemLevel, reqLevel: lr[gemLevel - 1] ?? 0 };
}

// ---- main ------------------------------------------------------------------

export interface StatInput {
  tree: ParsedTree;
  cls: ClassInfo | null;
  overrides: Map<string, NodeOverride> | null;
  alloc: Map<string, Tag>;
  ascAlloc: Set<string>;
  // Weapon set of each Master at Arms Weapon Mastery (only active on it).
  ascTags?: Map<string, 1 | 2 | 3>;
  // Passives allocated by items (anoints): active on every weapon set.
  granted?: Set<string>;
  attrPicks: Map<string, AttrPick>;
  inventory: BuildInventorySlot[];
  skills: BuildSkill[];
  itemDb: ItemDb | null | undefined;
  gemDb: GemDb | null | undefined;
  settings: StatSettings;
  pointsSpent: number;
}

/**
 * Points come from 99 level-ups plus 24 from quests (123 total): the level a
 * build of N points needs. Pass the cost without points granted by passives.
 */
export const levelForPoints = (n: number) => Math.max(1, Math.min(100, n - 23));

export function computeStats(inp: StatInput): StatSheet {
  const { tree, settings: st } = inp;
  const level = Math.max(1, Math.min(100, st.level ?? levelForPoints(inp.pointsSpent)));
  const sources: Source[] = [];

  let nPassive = 0;
  const picked: [number, number, number] = [0, 0, 0];
  const unpicked: string[] = [];
  const entries: [string, number][] = [...inp.alloc];
  for (const k of inp.granted ?? []) if (!inp.alloc.has(k)) entries.push([k, 0]);
  for (const [key, tag] of entries) {
    if (tag !== 0 && tag !== st.weaponSet) continue;
    const n = tree.nodes.get(key);
    if (!n) continue;
    const ov = inp.overrides?.get(key);
    let lines = ov?.stats ?? n.stats;
    if (!lines.length) continue;
    const pk = inp.attrPicks.get(key);
    if (pk != null && isAnyAttrNode(n)) {
      const v = ANY_ATTR.exec(n.stats[0])![1];
      lines = [`+${v} to ${ATTR_NAMES[pk]}`];
      picked[pk]++;
    } else if (isAnyAttrNode(n)) unpicked.push(key);
    nPassive++;
    const byItem = inp.granted?.has(key) && !inp.alloc.has(key);
    sources.push({ label: (ov?.name || n.name || "Passive") + (byItem ? " (anointed)" : ""), kind: "passive", lines });
  }
  let nAsc = 0;
  for (const key of inp.ascAlloc) {
    const ws = inp.ascTags?.get(key);
    if (ws && ws !== st.weaponSet) continue;
    const n = tree.nodes.get(key);
    if (!n || !n.stats.length) continue;
    nAsc++;
    sources.push({ label: n.name || "Ascendancy", kind: "ascendancy", lines: n.stats });
  }

  // Gear: drop the other weapon set, and resolve armour-slot local defences.
  // Slots: set I = Weapon1/2, set II = Weapon1Swap, set III = Weapon1Swap2.
  const off = st.weaponSet === 1 ? /Swap\d*$/ : st.weaponSet === 2 ? /^Weapon\d$|Swap2$/ : /^Weapon\d$|Swap$/;
  const local = { ar: Z, ev: Z, es: Z, block: Z, spirit: Z };
  const checks: Check[] = [];
  let nItems = 0;
  for (const slot of inp.inventory) {
    if (off.test(slot.inventory_id)) continue;
    const name = slot.unique?.trim();
    const item: UniqueItem | undefined = name ? inp.itemDb?.byName.get(name.toLowerCase()) : undefined;
    // Rares are free text: any line in the note with a number counts as a mod.
    const lines = item ? [...item.mods] : [];
    const hint = (slot.hint ?? "").split(/\n|,|;/).map((s) => s.trim()).filter((s) => /\d/.test(s));
    if (!item) lines.push(...hint);
    if (!lines.length && !item) continue;
    nItems++;
    const label = item?.name ?? (name || `Planned ${slot.inventory_id.replace(/\d|Swap/g, "").toLowerCase()}`);
    const base = item?.stats;
    if (item && base && ARMOUR_SLOTS.has(item.slot)) {
      const flat = { ar: Z, ev: Z, es: Z };
      const inc = { ar: Z, ev: Z, es: Z };
      let blockInc: R = Z;
      const rest: string[] = [];
      for (const l of lines) {
        const p = parseLine(l);
        const f = p && p.vals.length === 1 ? LOCAL_FLAT[p.key] : undefined;
        const i = p && p.vals.length === 1 ? LOCAL_INC[p.key] : undefined;
        if (p && f) flat[f] = add(flat[f], p.vals[0]);
        else if (p && i) for (const k of i) inc[k] = add(inc[k], p.vals[0]);
        else if (p && item.slot === "offhand" && p.key === "#% increased block chance") blockInc = add(blockInc, p.vals[0]);
        else rest.push(l);
      }
      for (const k of ["ar", "ev", "es"] as const) {
        const b: R = [base[k] ?? 0, base[k] ?? 0];
        if (b[0] || flat[k][0] || flat[k][1]) local[k] = add(local[k], mulInc(add(b, flat[k]), inc[k]));
      }
      if (base.block) local.block = add(local.block, mulInc([base.block, base.block], blockInc));
      lines.splice(0, lines.length, ...rest);
    }
    if (base?.spirit) local.spirit = add(local.spirit, [base.spirit, base.spirit]);
    if (lines.length) sources.push({ label, kind: "gear", lines });
    if (item && base?.req) {
      const [lv, s, d, i] = base.req;
      checks.push({ label: item.name, what: "item", detail: item.base, need: [s, d, i], level: lv || undefined, short: [] });
    }
  }

  // Sum lines by template.
  const lines = new Map<string, Line>();
  const effects = new Map<string, ModTotal>();
  let anyNodes = 0;
  for (const src of sources) {
    for (const raw0 of src.lines) {
      for (const raw of raw0.split("\n")) {
        const p = parseLine(raw);
        if (!p) {
          const text = cleanLine(raw);
          if (!text) continue;
          const e = effects.get(text) ?? { key: text, text, sources: [] };
          e.sources.push(src.label);
          effects.set(text, e);
          continue;
        }
        if (p.key === "+# to any attribute" || p.key === "+# to any attributes") anyNodes++;
        const more = /\bmore\b/.test(p.key);
        const cur = lines.get(p.key);
        if (!cur) lines.set(p.key, { template: p.template, vals: p.vals, more, sources: [src.label] });
        else {
          cur.vals = cur.vals.map((v, i) => {
            const w = p.vals[i] ?? Z;
            return more && cur.vals.length === 1
              ? [((1 + v[0] / 100) * (1 + w[0] / 100) - 1) * 100, ((1 + v[1] / 100) * (1 + w[1] / 100) - 1) * 100]
              : add(v, w);
          });
          cur.sources.push(src.label);
        }
      }
    }
  }
  const g = (key: string): R => lines.get(key)?.vals[0] ?? Z;

  // Attributes.
  const cls = inp.cls;
  const anyEach = anyNodes ? (g("+# to any attribute")[0] + g("+# to any attributes")[0]) / anyNodes : 5;
  const all = g("+# to all attributes");
  const str = add([cls?.base_str ?? 0, cls?.base_str ?? 0], g("+# to strength"), all, g("+# to strength and dexterity"), g("+# to strength and intelligence"));
  const dex = add([cls?.base_dex ?? 0, cls?.base_dex ?? 0], g("+# to dexterity"), all, g("+# to strength and dexterity"), g("+# to dexterity and intelligence"));
  const int = add([cls?.base_int ?? 0, cls?.base_int ?? 0], g("+# to intelligence"), all, g("+# to strength and intelligence"), g("+# to dexterity and intelligence"));

  // Pools.
  const L = level;
  const life = mulInc(add([16 + 12 * L, 16 + 12 * L], scale(str, 2), g("+# to maximum life")), g("#% increased maximum life"));
  const mana = mulInc(add([30 + 4 * L, 30 + 4 * L], scale(int, 2), g("+# to maximum mana")), g("#% increased maximum mana"));
  const globalDef = g("#% increased global defences");
  const es = mulInc(
    add(local.es, g("+# to maximum energy shield")),
    add(g("#% increased maximum energy shield"), g("#% increased energy shield"), g("#% increased armour and energy shield"), g("#% increased evasion and energy shield"), g("#% increased evasion rating and energy shield"), globalDef)
  );
  const armour = mulInc(
    add(local.ar, g("+# to armour")),
    add(g("#% increased armour"), g("#% increased armour and evasion"), g("#% increased armour and evasion rating"), g("#% increased armour and energy shield"), globalDef)
  );
  const evasion = mulInc(
    add([7, 7], local.ev, g("+# to evasion rating")),
    add(g("#% increased evasion rating"), g("#% increased armour and evasion"), g("#% increased armour and evasion rating"), g("#% increased evasion and energy shield"), g("#% increased evasion rating and energy shield"), globalDef)
  );
  const spirit = mulInc(add([st.questSpirit, st.questSpirit], local.spirit, g("+# to spirit")), g("#% increased spirit"));
  const accuracy = mulInc(add([6 * L - 6, 6 * L - 6], scale(dex, 6), g("+# to accuracy rating")), g("#% increased accuracy rating"));
  const block = add(mulInc(local.block, g("#% increased block chance")), g("+#% to block chance"));

  // Resistances.
  const pen: R = [st.resPenalty, st.resPenalty];
  const allEle = add(g("+#% to all elemental resistances"), g("+#% to all resistances"));
  const res = {
    fire: add(pen, g("+#% to fire resistance"), allEle, g("+#% to fire and cold resistances"), g("+#% to fire and lightning resistances")),
    cold: add(pen, g("+#% to cold resistance"), allEle, g("+#% to fire and cold resistances"), g("+#% to cold and lightning resistances")),
    lightning: add(pen, g("+#% to lightning resistance"), allEle, g("+#% to fire and lightning resistances"), g("+#% to cold and lightning resistances")),
    chaos: add(pen, g("+#% to chaos resistance"), g("+#% to all resistances")),
  };
  const maxAll = add([75, 75], g("+#% to maximum all elemental resistances"), g("+#% to all maximum elemental resistances"));
  const maxRes = {
    fire: add(maxAll, g("+#% to maximum fire resistance")),
    cold: add(maxAll, g("+#% to maximum cold resistance")),
    lightning: add(maxAll, g("+#% to maximum lightning resistance")),
    chaos: add([75, 75], g("+#% to maximum chaos resistance")),
  };

  // Gem requirements at this level (gems levelled as high as the level allows).
  const have = [str[0], dex[0], int[0]];
  const ATTRS = ["Strength", "Dexterity", "Intelligence"];
  const gemChecks: Check[] = [];
  for (const sk of inp.skills) {
    const gem = inp.gemDb?.activeByName.get(sk.id.toLowerCase());
    if (!gem?.reqW) continue;
    const { gemLevel, reqLevel } = gemLevelAt(gem, L);
    const need = gem.reqW.map((w) => gemStatRequirement(reqLevel, w)) as [number, number, number];
    gemChecks.push({ label: gem.name, what: "gem", detail: `gem level ${gemLevel}`, need, short: [] });
  }
  const allChecks = [...gemChecks, ...checks];
  for (const c of allChecks) {
    c.short = c.need.flatMap((n, i) => (n > have[i] ? [`${Math.ceil(n - have[i])} ${ATTRS[i]}`] : []));
    if (c.level && c.level > L) c.short.push(`level ${c.level}`);
  }

  // Everything else, grouped.
  const grouped = new Map<string, ModTotal[]>();
  for (const [key, l] of lines) {
    if (SHEET_KEYS.has(key)) continue;
    const title = GROUPS.find(([, re]) => re.test(key))?.[0] ?? "Other";
    const list = grouped.get(title) ?? [];
    list.push({ key, text: render(l), sources: l.sources });
    grouped.set(title, list);
  }
  const order = [...GROUPS.map(([t]) => t), "Other"];
  const groups = order
    .filter((t) => grouped.has(t))
    .map((title) => ({ title, mods: grouped.get(title)!.sort((a, b) => a.text.replace(/^[\d.+\-–% ]+/, "").localeCompare(b.text.replace(/^[\d.+\-–% ]+/, ""))) }));

  return {
    level: L,
    attrs: { str, dex, int },
    anyAttr: { nodes: anyNodes + picked[0] + picked[1] + picked[2], each: anyEach, picked, unpicked },
    life,
    mana,
    es,
    spirit,
    armour,
    evasion,
    accuracy,
    block,
    moveSpeed: g("#% increased movement speed"),
    res,
    maxRes,
    groups,
    effects: [...effects.values()],
    checks: allChecks,
    counts: { passives: nPassive, asc: nAsc, items: nItems },
  };
}

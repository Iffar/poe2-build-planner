#!/usr/bin/env node
// Sanity-checks the generated data in public/ before an automatic update is
// merged. The build only proves the code compiles; this proves the new data
// still has the shape the planner reads, and that nothing it needs vanished.
//
//   node scripts/validate-data.mjs [--baseline DIR] [--report FILE]
//
// --baseline DIR  a copy of the currently deployed data/ and assets/ (the
//                 workflow downloads them from the live site); used to flag
//                 big drops in node/gem/unique counts and new item slots.
// --report FILE   write a Markdown report (always written, pass or fail).
//
// Exits 1 when any check fails. Each failure says what is wrong, where, and
// which part of the code is likely to need work.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const APP = join(dirname(fileURLToPath(import.meta.url)), "..");
const PUB = join(APP, "public");
const arg = (name) => {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
};
const baselineDir = arg("--baseline");
const reportFile = arg("--report");

const errors = []; // block the merge
const warnings = []; // shown, but don't block
const facts = []; // counts, for the report
const fail = (area, msg, fix) => errors.push({ area, msg, fix });
const warn = (area, msg) => warnings.push({ area, msg });

function readJson(dir, rel, area) {
  const p = join(dir, rel);
  if (!existsSync(p)) {
    if (area) fail(area, `\`${rel}\` was not generated.`, "scripts/prepare-data.sh / prepare-gems.mjs");
    return undefined;
  }
  try {
    return JSON.parse(readFileSync(p, "utf8"));
  } catch (e) {
    if (area) fail(area, `\`${rel}\` is not valid JSON (${e.message}).`, "scripts/prepare-data.sh / prepare-gems.mjs");
    return undefined;
  }
}
const base = (rel) => (baselineDir ? readJson(baselineDir, rel) : undefined);
const src = (rel) => readFileSync(join(APP, rel), "utf8");
const list = (xs, n = 12) => xs.slice(0, n).map((x) => `\`${x}\``).join(", ") + (xs.length > n ? `, ...(+${xs.length - n})` : "");

// A count that fell by more than `pct` versus the live site is suspicious.
function compareCount(area, label, now, before, pct = 0.15) {
  facts.push(`${label}: ${now}${before != null ? ` (live: ${before})` : ""}`);
  if (before && now < before * (1 - pct))
    fail(area, `${label} dropped from ${before} to ${now} (more than ${pct * 100}%).`, "the upstream format may have changed; check the parser");
}

// Code-side tables the data has to line up with.
const ascLayout = new Set([...src("src/lib/treeData.ts").matchAll(/\b([A-Z][a-z]+\d+[a-z]?)\s*:\s*\{\s*x:/g)].map((m) => m[1]));
const bgClasses = new Set(
  [...(src("src/lib/atlas.ts").match(/BG_CLASSES[^=]*=\s*\[([^\]]*)\]/)?.[1] ?? "").matchAll(/"([a-z]+)"/g)].map((m) => m[1]),
);

// ---- passive tree -------------------------------------------------------------
{
  const A = "Passive tree";
  const t = readJson(PUB, "data/data-1.0.json", A);
  if (t) {
    for (const k of ["nodes", "groups"]) if (!t[k] || typeof t[k] !== "object") fail(A, `Missing top-level \`${k}\`.`, "src/lib/treeData.ts");
    if (!Array.isArray(t.classes)) fail(A, "Missing top-level `classes` array.", "src/lib/treeData.ts");
    for (const k of ["min_x", "min_y", "max_x", "max_y"]) if (typeof t[k] !== "number") fail(A, `\`${k}\` is not a number.`, "src/lib/treeData.ts");
  }
  if (t?.nodes && t.groups && Array.isArray(t.classes)) {
    const nodes = Object.entries(t.nodes);
    const placed = nodes.filter(([, n]) => typeof n.x === "number" && typeof n.y === "number");
    const bt = base("data/data-1.0.json");
    compareCount(A, "Tree nodes", placed.length, bt && Object.values(bt.nodes ?? {}).filter((n) => typeof n.x === "number").length);
    if (placed.length < 1000) fail(A, `Only ${placed.length} nodes have x/y positions.`, "node positions moved or were renamed; see src/lib/treeData.ts loadTree");

    const keys = new Set(nodes.map(([k]) => k));
    const dangling = [];
    for (const [k, n] of nodes) for (const to of n.out ?? []) if (!keys.has(String(to))) dangling.push(`${k}→${to}`);
    if (dangling.length > 20) fail(A, `${dangling.length} connections point at nodes that don't exist: ${list(dangling)}.`, "edge format changed; see rawEdges in src/lib/treeData.ts");
    else if (dangling.length) warn(A, `${dangling.length} connections point at missing nodes: ${list(dangling)}.`);
    if (!nodes.some(([, n]) => n.out?.length) && !t.edges) fail(A, "No node has an `out` list and there is no `edges` list, so the tree would have no connections.", "rawEdges in src/lib/treeData.ts");

    const noGroup = placed.filter(([, n]) => n.group != null && !t.groups[n.group]).map(([k]) => k);
    if (noGroup.length) warn(A, `${noGroup.length} nodes reference a missing group: ${list(noGroup)}.`);

    const noName = placed.filter(([, n]) => !n.ascendancyId && !n.classStartIndex && !n.name).map(([k]) => k);
    if (noName.length > placed.length * 0.05) fail(A, `${noName.length} nodes have no name: ${list(noName)}.`, "node field names changed; see loadTree in src/lib/treeData.ts");

    // Classes and ascendancies need hand-placed positions and background art.
    const starts = new Set(placed.filter(([, n]) => n.isAscendancyStart).map(([, n]) => n.ascendancyId));
    const ascIds = [];
    for (const c of t.classes) {
      const asc = (c.ascendancies ?? []).filter((a) => a?.id && a?.name);
      if (!asc.length) continue;
      if (!bgClasses.has(c.name.toLowerCase()))
        fail(A, `New class **${c.name}** has no background art entry.`, "add it to BG_CLASSES in src/lib/atlas.ts");
      const bg = readJson(PUB, `assets/background-${c.name.toLowerCase()}.json`);
      for (const a of asc) {
        ascIds.push(a.id);
        if (!ascLayout.has(a.id))
          fail(A, `New ascendancy **${a.name}** (\`${a.id}\`, ${c.name}) has no position on the ascendancy ring, so it would be drawn on top of another one.`, "add it to ASC_LAYOUT in src/lib/treeData.ts");
        if (!starts.has(a.id)) warn(A, `Ascendancy ${a.name} (\`${a.id}\`) has no start node.`);
        const m = a.id.match(/(\d+)([a-z]*)$/i);
        const frame = `class${c.name}:Class${m ? (m[2] ? 0 : +m[1]) : "?"}`;
        if (bg && !bg.frames?.[frame]) warn(A, `No background art frame \`${frame}\` for ${a.name}.`);
      }
    }
    facts.push(`Ascendancies: ${ascIds.length}`);
    if (ascIds.length < 20) fail(A, `Only ${ascIds.length} named ascendancies found.`, "class/ascendancy format changed; see src/lib/treeData.ts");

    // Node icons must exist in the sprite atlas.
    const skills = readJson(PUB, "assets/skills.json", A);
    if (skills) {
      if (!skills.frames) fail(A, "`assets/skills.json` has no `frames`.", "src/lib/atlas.ts");
      else {
        const have = new Set(Object.keys(skills.frames).map((k) => k.slice(k.indexOf(":") + 1)));
        const withIcon = placed.filter(([, n]) => n.icon && !n.isMastery);
        const missing = withIcon.filter(([, n]) => !have.has(n.icon)).map(([, n]) => n.name || n.icon);
        const share = withIcon.length ? missing.length / withIcon.length : 0;
        facts.push(`Node icons found in atlas: ${withIcon.length - missing.length}/${withIcon.length}`);
        if (share > 0.05) fail(A, `${missing.length} node icons are missing from the sprite atlas: ${list(missing)}.`, "atlas naming changed; see src/lib/atlas.ts and resolveIconKey in src/render/draw.ts");
        else if (missing.length) warn(A, `${missing.length} node icons are missing from the sprite atlas: ${list(missing)}.`);
      }
    }
    for (const a of ["skills-disabled", "frame", "mastery-effect-active"]) readJson(PUB, `assets/${a}.json`, A);
  }
}

// ---- gems -------------------------------------------------------------------
{
  const A = "Gems";
  const g = readJson(PUB, "data/gems.json", A);
  if (g) {
    const b = base("data/gems.json");
    for (const k of ["actives", "supports"]) {
      if (!Array.isArray(g[k])) {
        fail(A, `\`gems.json\` has no \`${k}\` list.`, "scripts/prepare-gems.mjs");
        continue;
      }
      compareCount(A, k === "actives" ? "Skill gems" : "Support gems", g[k].length, b?.[k]?.length);
      if (g[k].length < 100) fail(A, `Only ${g[k].length} ${k}.`, "PoB's Gems.lua / Skills format may have changed; see scripts/prepare-gems.mjs");
      const bad = g[k].filter((x) => !x.name || !x.desc).map((x) => x.name || "(no name)");
      if (bad.length > g[k].length * 0.1) fail(A, `${bad.length} ${k} have no name or description: ${list(bad)}.`, "scripts/prepare-gems.mjs");
      else if (bad.length) warn(A, `${bad.length} ${k} have no name or description: ${list(bad)}.`);
    }
    const noIcon = (g.actives ?? []).filter((x) => x.icon == null).map((x) => x.name);
    if (noIcon.length > (g.actives?.length ?? 0) * 0.2) fail(A, `${noIcon.length} skill gems have no icon: ${list(noIcon)}.`, "icon sheet parsing in scripts/prepare-gems.mjs");
    else if (noIcon.length) warn(A, `${noIcon.length} skill gems have no icon: ${list(noIcon)}.`);
    if (!existsSync(join(PUB, "assets/gem-icons.png"))) fail(A, "`assets/gem-icons.png` was not generated.", "scripts/prepare-gems.mjs");
  }
}

// ---- uniques ----------------------------------------------------------------
{
  const A = "Uniques";
  const u = readJson(PUB, "data/uniques.json", A);
  if (u && !Array.isArray(u.uniques)) fail(A, "`uniques.json` has no `uniques` list.", "scripts/prepare-gems.mjs");
  else if (u) {
    const b = base("data/uniques.json");
    compareCount(A, "Uniques", u.uniques.length, b?.uniques?.length);
    if (u.uniques.length < 100) fail(A, `Only ${u.uniques.length} uniques.`, "PoB's Uniques format may have changed; see scripts/prepare-gems.mjs");
    const bad = u.uniques.filter((x) => !x.name || !x.slot).map((x) => x.name || "(no name)");
    if (bad.length > u.uniques.length * 0.1) fail(A, `${bad.length} uniques have no name or slot: ${list(bad)}.`, "scripts/prepare-gems.mjs");
    if (b?.uniques) {
      const known = new Set(b.uniques.map((x) => x.slot));
      const fresh = [...new Set(u.uniques.map((x) => x.slot))].filter((s) => s && !known.has(s));
      if (fresh.length) warn(A, `New item slot(s) ${list(fresh)}; the Gear step may not show them.`);
    }
  }
}

if (!baselineDir || !existsSync(join(baselineDir, "data"))) warn("Baseline", "No copy of the live data to compare against, so count drops were not checked.");

// ---- report -----------------------------------------------------------------
const lines = [];
lines.push(errors.length ? `### ❌ Data check failed (${errors.length} problem${errors.length > 1 ? "s" : ""})` : "### ✅ Data check passed");
if (errors.length) {
  lines.push("", "This update was **not** merged. What needs work:", "");
  for (const e of errors) lines.push(`- **${e.area}**: ${e.msg}${e.fix ? `\n  - Where to look: ${e.fix}` : ""}`);
}
if (warnings.length) {
  lines.push("", "<details><summary>Warnings (not blocking)</summary>", "");
  for (const w of warnings) lines.push(`- **${w.area}**: ${w.msg}`);
  lines.push("", "</details>");
}
lines.push("", "<details><summary>Counts</summary>", "", ...facts.map((f) => `- ${f}`), "", "</details>");
const report = lines.join("\n");
console.log(report);
if (reportFile) writeFileSync(reportFile, report + "\n");
process.exit(errors.length ? 1 : 0);

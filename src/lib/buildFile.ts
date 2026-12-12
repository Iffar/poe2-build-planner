// PoE2 `.build` file (pathofexile.com/developer/docs/game). JSON authored here
// and dropped into the game's Preferences/BuildPlanner folder.
import { reach } from "./allocation";
import type { ParsedTree } from "../types";
import type { SetTag, Tag } from "./buildState";
import { MAX_IMPORT_BYTES, sanitizeDoc, sanitizeSelection } from "./sanitize";

export type LevelInterval = number | number[]; // e.g. 12 or [0, 100]

export interface BuildInventorySlot {
  inventory_id: string;
  unique?: string;
  hint?: string;
  level_interval?: LevelInterval;
}

// Internal (planner) skill/support shape — supports are always objects here;
// export simplifies a support with no level to a bare id string.
export interface BuildSupport {
  id: string;
  level_interval?: LevelInterval;
  additional_text?: string;
}
export interface BuildSkill {
  id: string;
  level_interval?: LevelInterval;
  supports?: BuildSupport[];
  additional_text?: string;
}

/** split a level_interval into [start, end] strings for the two inputs */
export function levelParts(li?: LevelInterval): [string, string] {
  if (li == null) return ["", ""];
  if (Array.isArray(li)) return [li[0] != null ? String(li[0]) : "", li[1] != null ? String(li[1]) : ""];
  return [String(li), ""];
}

/** build a level_interval from start/end fields: [a,b], a single uint, or undefined */
export function makeLevel(startStr: string, endStr: string): LevelInterval | undefined {
  const a = startStr.trim() === "" ? undefined : parseInt(startStr, 10);
  const b = endStr.trim() === "" ? undefined : parseInt(endStr, 10);
  const av = a != null && !isNaN(a) ? a : undefined;
  const bv = b != null && !isNaN(b) ? b : undefined;
  if (av != null && bv != null) return [av, bv];
  if (av != null) return av;
  if (bv != null) return bv;
  return undefined;
}

// allocated_by_item: planner extension for anointed / item-granted passives
export type BuildPassiveEntry = string | { id: string; weapon_set?: number; additional_text?: string; allocated_by_item?: boolean };

// File shapes (supports may be bare ids or objects in a real .build).
type RawSupport = string | { id: string; level_interval?: LevelInterval; additional_text?: string };
interface RawSkill {
  id: string;
  level_interval?: LevelInterval;
  supports?: RawSupport[];
  additional_text?: string;
}

export interface BuildBody {
  name: string;
  author?: string;
  description?: string;
  ascendancy?: string;
  passives?: BuildPassiveEntry[];
  skills?: RawSkill[];
  inventory_slots?: BuildInventorySlot[];
}

// The docs describe a root object named `Build`; we emit { Build: {...} } and
// accept either that or a bare body on import.
export interface BuildFile {
  Build: BuildBody;
}

/** Editable metadata + gear/skills the wizard collects (passives live in the tree). */
export interface PlannerDoc {
  name: string;
  author: string;
  description: string;
  inventory: BuildInventorySlot[];
  skills: BuildSkill[];
  notes: Record<string, string>; // node key -> additional_text
}

export const emptyDoc = (): PlannerDoc => ({
  name: "",
  author: "",
  description: "",
  inventory: [],
  skills: [],
  notes: {},
});

function idToKeyMap(tree: ParsedTree): Map<string, string> {
  const m = new Map<string, string>();
  for (const n of tree.nodeList) if (n.id) m.set(n.id, n.key);
  return m;
}

/** Assemble a `.build` file from current planner + tree state. */
export function exportBuild(
  tree: ParsedTree,
  alloc: Map<string, Tag>,
  ascAlloc: Set<string>,
  selectedAsc: string | null,
  doc: PlannerDoc,
  ascTags: Map<string, SetTag> = new Map(),
  granted: Set<string> = new Set()
): BuildFile {
  const noteFor = (key: string) => doc.notes[key]?.trim();
  const passives: BuildPassiveEntry[] = [];
  for (const [key, tag] of alloc) {
    const id = tree.nodes.get(key)?.id;
    if (!id) continue;
    const note = noteFor(key);
    if (tag === 0 && !note) passives.push(id);
    else {
      const e: { id: string; weapon_set?: number; additional_text?: string } = { id };
      if (tag !== 0) e.weapon_set = tag;
      if (note) e.additional_text = note;
      passives.push(e);
    }
  }
  for (const key of ascAlloc) {
    const id = tree.nodes.get(key)?.id;
    if (!id) continue;
    const note = noteFor(key);
    const ws = ascTags.get(key);
    if (!note && !ws) passives.push(id);
    else {
      const e: { id: string; weapon_set?: number; additional_text?: string } = { id };
      if (ws) e.weapon_set = ws; // Master at Arms Weapon Mastery
      if (note) e.additional_text = note;
      passives.push(e);
    }
  }

  for (const key of granted) {
    const id = tree.nodes.get(key)?.id;
    if (id) passives.push({ id, allocated_by_item: true });
  }

  const body: BuildBody = { name: doc.name.trim() || "Untitled Build" };
  if (doc.author.trim()) body.author = doc.author.trim();
  if (doc.description.trim()) body.description = doc.description.trim();
  if (selectedAsc) body.ascendancy = selectedAsc;
  if (passives.length) body.passives = passives;

  const skills: RawSkill[] = doc.skills
    .filter((s) => s.id.trim())
    .map((s) => {
      const out: RawSkill = { id: s.id.trim() };
      if (s.level_interval != null) out.level_interval = s.level_interval;
      const sup: RawSupport[] = (s.supports ?? [])
        .filter((x) => x.id.trim())
        .map((x) => {
          const o: { id: string; level_interval?: LevelInterval; additional_text?: string } = { id: x.id.trim() };
          if (x.level_interval != null) o.level_interval = x.level_interval;
          if (x.additional_text?.trim()) o.additional_text = x.additional_text.trim();
          return o.level_interval != null || o.additional_text ? o : o.id;
        });
      if (sup.length) out.supports = sup;
      if (s.additional_text?.trim()) out.additional_text = s.additional_text.trim();
      return out;
    });
  if (skills.length) body.skills = skills;

  const inv = doc.inventory.filter((s) => s.unique?.trim() || s.hint?.trim() || s.level_interval != null);
  if (inv.length) body.inventory_slots = inv;

  return { Build: body };
}

export interface ParsedBuild {
  selectedClass: number | null;
  selectedAsc: string | null;
  alloc: Map<string, Tag>;
  ascAlloc: Set<string>;
  ascTags: Map<string, SetTag>;
  granted: Set<string>;
  doc: PlannerDoc;
}

/** Parse an imported `.build` into app state. Throws on malformed JSON. */
export function parseBuildFile(text: string, tree: ParsedTree): ParsedBuild {
  if (text.length > MAX_IMPORT_BYTES) throw new Error("File is too large to be a build");
  const json = JSON.parse(text);
  const body: BuildBody = json && json.Build ? json.Build : json;
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error("Not a build file");

  const idToKey = idToKeyMap(tree);
  const alloc = new Map<string, Tag>();
  const ascAlloc = new Set<string>();
  const ascTags = new Map<string, SetTag>();
  const granted = new Set<string>();
  const notes: Record<string, string> = Object.create(null);

  for (const entry of Array.isArray(body.passives) ? body.passives : []) {
    if (typeof entry !== "string" && (!entry || typeof entry !== "object")) continue;
    const id = typeof entry === "string" ? entry : entry.id;
    const ws = typeof entry === "string" ? 0 : entry.weapon_set ?? 0;
    if (typeof id !== "string") continue;
    const key = idToKey.get(id);
    if (!key) continue;
    if (typeof entry !== "string" && entry.allocated_by_item === true) {
      granted.add(key);
      continue;
    }
    if (tree.nodes.get(key)?.ascendancyId) {
      ascAlloc.add(key);
      if (ws === 1 || ws === 2 || ws === 3) ascTags.set(key, ws);
    } else alloc.set(key, (ws === 1 || ws === 2 || ws === 3 ? ws : 0) as Tag);
    if (typeof entry !== "string" && typeof entry.additional_text === "string") notes[key] = entry.additional_text;
  }

  const selectedAsc = typeof body.ascendancy === "string" ? body.ascendancy : null;
  const selectedClass = inferClass(tree, selectedAsc, alloc);

  // Field types aren't trusted: sanitizeDoc coerces/drops anything malformed.
  const doc = sanitizeDoc(
    {
      name: body.name,
      author: body.author,
      description: body.description,
      inventory: body.inventory_slots,
      skills: body.skills,
      notes,
    },
    new Set(tree.nodes.keys())
  );

  return sanitizeSelection(tree, { selectedClass, selectedAsc, alloc, ascAlloc, ascTags, granted, doc });
}

/** Class from the ascendancy prefix, else the class start that best reaches the allocation. */
function inferClass(tree: ParsedTree, asc: string | null, alloc: Map<string, Tag>): number | null {
  if (asc) {
    const m = asc.match(/^([A-Za-z]+)\d+$/);
    if (m) {
      const idx = tree.classes.findIndex((c) => c.name === m[1]);
      if (idx >= 0) return idx;
    }
  }
  if (alloc.size === 0) return null;
  let best: number | null = null;
  let bestHits = -1;
  for (const [idx, start] of tree.classStart) {
    const r = reach(tree.adjacency, start.key, (k) => alloc.has(k));
    let hits = 0;
    alloc.forEach((_t, k) => r.has(k) && hits++);
    if (hits > bestHits) {
      bestHits = hits;
      best = idx;
    }
  }
  return best;
}

/** Trigger a download of the build as `<name>.build`. */
export function downloadBuild(file: BuildFile): void {
  const name = (file.Build.name || "build").replace(/[^\w.-]+/g, "_");
  const blob = new Blob([JSON.stringify(file, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${name}.build`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

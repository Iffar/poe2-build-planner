// Untrusted-input guards for builds that arrive from outside the app: share
// links (#b=…), imported .build files and PoB strings. Anything we can't map
// onto the loaded tree is dropped so a crafted input can't crash rendering.
import type { ParsedTree } from "../types";
import type { SetTag, Tag } from "./buildState";
import type { BuildInventorySlot, BuildSkill, BuildSupport, LevelInterval, PlannerDoc } from "./buildFile";

/** Upper bound for any pasted/imported text (PoB strings, .build files). */
export const MAX_IMPORT_BYTES = 2 * 1024 * 1024;
/** Upper bound for an inflated PoB XML payload (zip-bomb guard). */
export const MAX_INFLATED_BYTES = 16 * 1024 * 1024;

const MAX_TEXT = 10_000;
const MAX_LIST = 500;
const MAX_BUDGET = 1000;
const MAX_GRANTED = 20;

export interface LoadedSelection {
  selectedClass: number | null;
  selectedAsc: string | null;
  alloc: Map<string, Tag>;
  ascAlloc: Set<string>;
  // weapon set of each allocated Master at Arms Weapon Mastery
  ascTags?: Map<string, SetTag>;
  // passives allocated by items (anoints)
  granted?: Set<string>;
}

/** Keep only a class, ascendancy and nodes that exist in `tree`. */
export function sanitizeSelection<T extends LoadedSelection>(tree: ParsedTree, s: T): T {
  const cls =
    typeof s.selectedClass === "number" &&
    Number.isInteger(s.selectedClass) &&
    s.selectedClass >= 0 &&
    s.selectedClass < tree.classes.length
      ? s.selectedClass
      : null;
  const asc =
    cls != null && typeof s.selectedAsc === "string" &&
    tree.classes[cls].ascendancies.some((a) => a && a.id === s.selectedAsc)
      ? s.selectedAsc
      : null;
  const alloc = new Map<string, Tag>();
  for (const [k, tag] of s.alloc) {
    const n = tree.nodes.get(k);
    if (n && !n.ascendancyId) alloc.set(k, (tag === 1 || tag === 2 || tag === 3 ? tag : 0) as Tag);
  }
  const ascAlloc = new Set<string>();
  for (const k of s.ascAlloc) {
    const n = tree.nodes.get(k);
    if (n && n.ascendancyId && n.ascendancyId === asc) ascAlloc.add(k);
  }
  // At most one Weapon Mastery per weapon set; untagged ones (e.g. from a
  // PoB import) take the first free set, extra ones are dropped.
  const ascTags = new Map<string, SetTag>();
  const taken = new Set<number>();
  for (const [k, t] of s.ascTags ?? []) {
    if (ascAlloc.has(k) && tree.nodes.get(k)?.weaponMastery && (t === 1 || t === 2 || t === 3) && !taken.has(t)) {
      ascTags.set(k, t);
      taken.add(t);
    }
  }
  for (const k of [...ascAlloc]) {
    if (!tree.nodes.get(k)?.weaponMastery || ascTags.has(k)) continue;
    const t = ([1, 2, 3] as const).find((x) => !taken.has(x));
    if (t) {
      ascTags.set(k, t);
      taken.add(t);
    } else ascAlloc.delete(k);
  }
  // Only anointable / item-only notables can be granted by items.
  const granted = new Set<string>();
  for (const k of s.granted ?? []) {
    const n = tree.nodes.get(k);
    if (n && !n.ascendancyId && (n.recipe || n.itemOnly) && granted.size < MAX_GRANTED) granted.add(k);
  }
  return { ...s, selectedClass: cls, selectedAsc: asc, alloc, ascAlloc, ascTags, granted };
}

export function clampBudget(n: unknown, fallback: number): number {
  return typeof n === "number" && Number.isInteger(n) && n >= 0 && n <= MAX_BUDGET ? n : fallback;
}

const str = (v: unknown, max = MAX_TEXT): string => (typeof v === "string" ? v.slice(0, max) : "");
const optStr = (v: unknown): string | undefined => (typeof v === "string" && v ? v.slice(0, MAX_TEXT) : undefined);
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v.slice(0, MAX_LIST) : []);
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

function level(v: unknown): LevelInterval | undefined {
  const ok = (x: unknown) => typeof x === "number" && Number.isFinite(x);
  if (ok(v)) return v as number;
  if (Array.isArray(v) && v.length <= 2 && v.every(ok)) return v as number[];
  return undefined;
}

function support(v: unknown): BuildSupport | null {
  if (typeof v === "string") return { id: v.slice(0, 200) };
  if (!isObj(v) || typeof v.id !== "string") return null;
  return { id: v.id.slice(0, 200), level_interval: level(v.level_interval), additional_text: optStr(v.additional_text) };
}

function skill(v: unknown): BuildSkill | null {
  if (!isObj(v) || typeof v.id !== "string") return null;
  return {
    id: v.id.slice(0, 200),
    level_interval: level(v.level_interval),
    supports: list(v.supports).map(support).filter((x): x is BuildSupport => x != null),
    additional_text: optStr(v.additional_text),
  };
}

function slot(v: unknown): BuildInventorySlot | null {
  if (!isObj(v) || typeof v.inventory_id !== "string") return null;
  return {
    inventory_id: v.inventory_id.slice(0, 100),
    unique: optStr(v.unique),
    hint: optStr(v.hint),
    level_interval: level(v.level_interval),
  };
}

/** Coerce the editable planner doc into the expected shape (strings, arrays, bounded sizes). */
export function sanitizeDoc(d: unknown, nodeKeys: Set<string>): PlannerDoc {
  const o = isObj(d) ? d : {};
  // Object.create(null): keys come from the tree, but never inherit from Object.prototype.
  const notes: Record<string, string> = Object.create(null);
  if (isObj(o.notes)) {
    for (const [k, v] of Object.entries(o.notes)) {
      if (nodeKeys.has(k) && typeof v === "string") notes[k] = v.slice(0, MAX_TEXT);
    }
  }
  return {
    name: str(o.name, 200),
    author: str(o.author, 200),
    description: str(o.description),
    inventory: list(o.inventory).map(slot).filter((x): x is BuildInventorySlot => x != null),
    skills: list(o.skills).map(skill).filter((x): x is BuildSkill => x != null),
    notes,
  };
}

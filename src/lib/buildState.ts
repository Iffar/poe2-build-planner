import { reach, pathFrom, prunedSet } from "./allocation";
import type { ParsedTree, TreeNode } from "../types";

export const ASC_BUDGET = 8;
export const SWAP_MAX = 25; // base weapon set points: max passives PER weapon set

// Weapon-set tag on an allocated main-tree node: 0 = shared (gold),
// 1 = Set I (red), 2 = Set II (green), 3 = Set III (blue; Master at Arms).
export type Tag = 0 | 1 | 2 | 3;
export type SetTag = 1 | 2 | 3;

/**
 * Weapon set point limits for the allocated ascendancy: the per-set cap
 * (base plus points converted by nodes such as Witchhunter's Weapon Master)
 * and whether a third weapon set exists (Master at Arms' Manifold Master).
 */
export function weaponSetRules(
  tree: ParsedTree,
  st: Pick<BuildState, "ascAlloc">
): { cap: number; converted: number; sets: SetTag[] } {
  let converted = 0;
  let third = false;
  st.ascAlloc.forEach((k) => {
    const n = tree.nodes.get(k);
    if (n?.weaponPoints) converted += n.weaponPoints;
    if (n?.extraWeaponSet) third = true;
  });
  return { cap: SWAP_MAX + converted, converted, sets: third ? [1, 2, 3] : [1, 2] };
}

export interface BuildState {
  selectedClass: number | null;
  selectedAsc: string | null;
  mode: Tag; // brush: which layer new allocations belong to
  alloc: Map<string, Tag>; // main-tree allocations -> weapon tag
  ascAlloc: Set<string>;
  baseBudget: number;
}

export const initialBuild: BuildState = {
  selectedClass: null,
  selectedAsc: null,
  mode: 0,
  alloc: new Map(),
  ascAlloc: new Set(),
  baseBudget: 123,
};

export type BuildAction =
  | { type: "selectClass"; idx: number | null }
  | { type: "selectAsc"; id: string | null }
  | { type: "clickNode"; node: TreeNode; tree: ParsedTree }
  | { type: "setMode"; mode: Tag }
  | { type: "allocateKeys"; keys: string[]; tree: ParsedTree }
  | { type: "pruneLocked"; tree: ParsedTree }
  | { type: "setBudget"; n: number }
  | { type: "clear" }
  | {
      type: "load";
      selectedClass: number | null;
      selectedAsc: string | null;
      alloc: Map<string, Tag>;
      ascAlloc: Set<string>;
    };

const tagCount = (alloc: Map<string, Tag>, tag: Tag) => {
  let n = 0;
  alloc.forEach((t) => t === tag && n++);
  return n;
};

/**
 * Layer-aware connectivity: a node is kept only if it still connects to start
 * within its layer — shared through shared, Set I through shared+Set I, Set II
 * through shared+Set II (so the two sets never route through each other).
 */
function supported(adj: Map<string, string[]>, alloc: Map<string, Tag>, start: string): Map<string, Tag> {
  const tag = (k: string) => alloc.get(k);
  const shared = reach(adj, start, (k) => tag(k) === 0);
  const set1 = reach(adj, start, (k) => shared.has(k) || tag(k) === 1);
  const set2 = reach(adj, start, (k) => shared.has(k) || tag(k) === 2);
  const set3 = reach(adj, start, (k) => shared.has(k) || tag(k) === 3);
  const out = new Map<string, Tag>();
  for (const [k, t] of alloc) {
    if (t === 0 ? shared.has(k) : t === 1 ? set1.has(k) : t === 2 ? set2.has(k) : set3.has(k)) out.set(k, t);
  }
  return out;
}

/**
 * The path that clicking `node` would newly allocate, with the tag it'd get.
 * Returns null when the click wouldn't allocate (already allocated, no class,
 * unreachable, or would exceed a cap). Used for the hover preview and reused
 * by the reducer to stay consistent.
 */
/** Ascendancy points spent — multiple-choice options are free. */
function ascPoints(set: Set<string>, tree: ParsedTree): number {
  let n = 0;
  set.forEach((k) => {
    if (!tree.nodes.get(k)?.mcOption) n++;
  });
  return n;
}

export function previewAllocation(
  tree: ParsedTree,
  st: Pick<BuildState, "selectedClass" | "selectedAsc" | "mode" | "alloc" | "ascAlloc">,
  node: TreeNode
): { keys: string[]; tag: Tag } | null {
  const adj = tree.adjacency;

  if (node.ascendancyId) {
    if (st.selectedAsc !== node.ascendancyId) return null;
    const start = tree.ascStart.get(node.ascendancyId);
    if (!start || node.key === start.key || st.ascAlloc.has(node.key)) return null;
    const sources = new Set<string>([start.key, ...st.ascAlloc]);
    const path = pathFrom(adj, sources, node.key, (k) => tree.nodes.get(k)?.ascendancyId === node.ascendancyId);
    if (!path) return null;
    const addCost = path.reduce((n, k) => n + (tree.nodes.get(k)?.mcOption ? 0 : 1), 0);
    if (ascPoints(st.ascAlloc, tree) + addCost > ASC_BUDGET) return null;
    return { keys: path, tag: 0 };
  }

  const rules = mainTreeRules(tree, st);
  if (!rules || node.key === rules.startKey || st.alloc.has(node.key) || !isUnlocked(node, st)) return null;
  const m = st.mode;
  const path = pathFrom(adj, rules.sources, node.key, rules.canTraverse);
  if (!path) return null;
  if (m !== 0 && tagCount(st.alloc, m) + path.length > weaponSetRules(tree, st).cap) return null;
  return { keys: path, tag: m };
}

/**
 * Where new main-tree passives may connect from (class start + shared + the
 * active weapon set's nodes) and which nodes a path may pass through, for the
 * current allocation brush. Null when no class is chosen.
 */
export function mainTreeRules(
  tree: ParsedTree,
  st: Pick<BuildState, "selectedClass" | "selectedAsc" | "mode" | "alloc" | "ascAlloc">
): { startKey: string; sources: Set<string>; canTraverse: (k: string) => boolean } | null {
  const sk = st.selectedClass != null ? tree.classStart.get(st.selectedClass)?.key ?? null : null;
  if (!sk) return null;
  const m = st.mode;
  const sources = new Set<string>([sk]);
  st.alloc.forEach((t, k) => {
    if (t === 0 || t === m) sources.add(k);
  });
  const canTraverse = (k: string) => {
    const t = st.alloc.get(k);
    if (t === undefined) {
      const n = tree.nodes.get(k);
      return !!n && !n.ascendancyId && isUnlocked(n, st);
    }
    return t === 0 || t === m;
  };
  return { startKey: sk, sources, canTraverse };
}

/**
 * Whether a passive with an unlock constraint is available: its ascendancy is
 * selected and one of the unlocking ascendancy passives is allocated.
 * Passives without a constraint are always available.
 */
export function isUnlocked(node: TreeNode, st: Pick<BuildState, "selectedAsc" | "ascAlloc">): boolean {
  const u = node.unlock;
  if (!u) return true;
  return st.selectedAsc === u.ascendancy && u.nodes.some((k) => st.ascAlloc.has(k));
}

/**
 * What unallocating `node` would take with it: the node plus everything that
 * loses its connection to the start, and the points that frees. Null when the
 * node isn't allocated (or is a start node).
 */
export function previewRemoval(
  tree: ParsedTree,
  st: Pick<BuildState, "selectedClass" | "selectedAsc" | "alloc" | "ascAlloc">,
  node: TreeNode
): { keys: string[]; points: number } | null {
  const adj = tree.adjacency;
  if (node.ascendancyId) {
    if (!st.ascAlloc.has(node.key)) return null;
    const start = tree.ascStart.get(node.ascendancyId);
    if (!start) return null;
    const next = new Set(st.ascAlloc);
    next.delete(node.key);
    const kept = prunedSet(adj, next, start.key);
    const keys = [...st.ascAlloc].filter((k) => !kept.has(k));
    return { keys, points: ascPoints(st.ascAlloc, tree) - ascPoints(kept, tree) };
  }
  const sk = st.selectedClass != null ? tree.classStart.get(st.selectedClass)?.key ?? null : null;
  if (!sk || !st.alloc.has(node.key)) return null;
  const next = new Map(st.alloc);
  next.delete(node.key);
  const kept = supported(adj, next, sk);
  const keys = [...st.alloc.keys()].filter((k) => !kept.has(k));
  return { keys, points: keys.length };
}

export function buildReducer(s: BuildState, a: BuildAction): BuildState {
  switch (a.type) {
    case "selectClass":
      return { ...s, selectedClass: a.idx, selectedAsc: null, mode: 0, alloc: new Map(), ascAlloc: new Set() };
    case "selectAsc":
      return { ...s, selectedAsc: a.id, ascAlloc: new Set() };
    case "setMode":
      return { ...s, mode: a.mode };
    case "setBudget":
      return { ...s, baseBudget: a.n };
    case "allocateKeys": {
      // A planned route (already validated against the current brush).
      const m = s.mode;
      const add = a.keys.filter((k) => !s.alloc.has(k));
      if (m !== 0 && tagCount(s.alloc, m) + add.length > weaponSetRules(a.tree, s).cap) return s;
      const next = new Map(s.alloc);
      add.forEach((k) => next.set(k, m));
      return { ...s, alloc: next };
    }
    case "pruneLocked": {
      // Drop passives whose unlock (e.g. Oracle's The Unseen Path) is gone,
      // and anything that only connected through them.
      const sk = s.selectedClass != null ? a.tree.classStart.get(s.selectedClass)?.key ?? null : null;
      if (!sk) return s;
      // Same for weapon set III passives once Manifold Master is gone.
      const third = weaponSetRules(a.tree, s).sets.length === 3;
      const next = new Map(s.alloc);
      let changed = false;
      for (const [k, t] of s.alloc) {
        const n = a.tree.nodes.get(k);
        if ((n && !isUnlocked(n, s)) || (t === 3 && !third)) {
          next.delete(k);
          changed = true;
        }
      }
      const mode = s.mode === 3 && !third ? 0 : s.mode;
      if (!changed && mode === s.mode) return s;
      return { ...s, mode, alloc: changed ? supported(a.tree.adjacency, next, sk) : s.alloc };
    }
    case "clear":
      return { ...s, alloc: new Map(), ascAlloc: new Set() };
    case "load":
      return {
        ...s,
        selectedClass: a.selectedClass,
        selectedAsc: a.selectedAsc,
        mode: 0,
        alloc: a.alloc,
        ascAlloc: a.ascAlloc,
      };
    case "clickNode": {
      const { node, tree } = a;
      const adj = tree.adjacency;

      // Ascendancy node → single-layer allocation within selected ascendancy.
      if (node.ascendancyId) {
        const ascId = node.ascendancyId;
        if (s.selectedAsc !== ascId) return { ...s, selectedAsc: ascId, ascAlloc: new Set() };
        const start = tree.ascStart.get(ascId);
        if (!start || node.key === start.key) return s;
        const cur = s.ascAlloc;
        if (cur.has(node.key)) {
          const next = new Set(cur);
          next.delete(node.key);
          return { ...s, ascAlloc: prunedSet(adj, next, start.key) };
        }
        const sources = new Set<string>([start.key, ...cur]);
        const path = pathFrom(adj, sources, node.key, (k) => tree.nodes.get(k)?.ascendancyId === ascId);
        if (!path) return s;
        // multiple-choice options are free; only point-costing nodes hit the budget
        const addCost = path.reduce((n, k) => n + (tree.nodes.get(k)?.mcOption ? 0 : 1), 0);
        if (ascPoints(cur, tree) + addCost > ASC_BUDGET) return s;
        const next = new Set(cur);
        path.forEach((k) => next.add(k));
        // enforce "pick one" per multiple-choice group for any option just added
        for (const k of path) {
          const n = tree.nodes.get(k);
          if (!n?.mcOption || !n.mcParent) continue;
          for (const other of [...next]) {
            const on = tree.nodes.get(other);
            if (other !== k && on?.mcOption && on.mcParent === n.mcParent) next.delete(other);
          }
        }
        return { ...s, ascAlloc: next };
      }

      // Main-tree node.
      const sk = s.selectedClass != null ? tree.classStart.get(s.selectedClass)?.key ?? null : null;
      if (!sk || node.key === sk) return s;

      if (s.alloc.has(node.key)) {
        const next = new Map(s.alloc);
        next.delete(node.key);
        return { ...s, alloc: supported(adj, next, sk) };
      }

      const m = s.mode;
      if (!isUnlocked(node, s)) return s; // e.g. Oracle-only passive
      const rules = mainTreeRules(tree, s)!;
      const path = pathFrom(adj, rules.sources, node.key, rules.canTraverse);
      if (!path) return s;
      if (m !== 0 && tagCount(s.alloc, m) + path.length > weaponSetRules(tree, s).cap) return s;
      const next = new Map(s.alloc);
      path.forEach((k) => next.set(k, m));
      return { ...s, alloc: next };
    }
    default:
      return s;
  }
}

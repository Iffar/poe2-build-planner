import type { PreviewTag } from "../render/draw";

/** Point cost shown in the tooltip for the hovered node. */
export type CostInfo =
  // allocating it (and the path to it) costs `points`; `left` remains after
  // (`passives` placed, when that differs: weapon set passives below the
  // fullest set's count cost no point)
  | { kind: "add"; points: number; left: number; asc: boolean; set?: 1 | 2 | 3; passives?: number }
  // unallocating it frees `points` (it plus everything cut off by it)
  | { kind: "remove"; points: number; asc: boolean }
  // route planner: dropping this target saves `points`
  // route forced through the hovered node: `total` points to reach every
  // target via it, `best` for the cheapest route, `direct` to allocate just it
  | { kind: "via"; total: number; best: number; onBest: boolean; direct: number | null }
  | { kind: "planRemove"; points: number; total: number }
  | { kind: "unreachable" };

export interface HoverInfo {
  keys: string[]; // nodes to highlight on the tree
  edges?: string[]; // exact edgeId()s to draw (route previews); else inferred from keys
  tag: PreviewTag;
  cost: CostInfo | null;
}

export const pts = (n: number) => `${n} point${n === 1 ? "" : "s"}`;

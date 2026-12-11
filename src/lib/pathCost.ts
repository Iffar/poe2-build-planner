import type { PreviewTag } from "../render/draw";

/** Point cost shown in the tooltip for the hovered node. */
export type CostInfo =
  // allocating it (and the path to it) costs `points`; `left` remains after
  | { kind: "add"; points: number; left: number; asc: boolean }
  // unallocating it frees `points` (it plus everything cut off by it)
  | { kind: "remove"; points: number; asc: boolean }
  // route planner: adding / dropping it as a target changes the route by `points`
  | { kind: "planAdd"; points: number; total: number }
  | { kind: "planRemove"; points: number; total: number }
  | { kind: "unreachable" };

export interface HoverInfo {
  keys: string[]; // nodes to highlight on the tree
  tag: PreviewTag;
  cost: CostInfo | null;
}

export const pts = (n: number) => `${n} point${n === 1 ? "" : "s"}`;

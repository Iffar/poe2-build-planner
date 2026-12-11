import { forwardRef, useImperativeHandle, useState } from "react";
import Tooltip from "./Tooltip";
import type { TreeNode, VersionDiff, NodeOverride } from "../types";
import type { CostInfo } from "../lib/pathCost";

export interface HoverHandle {
  setHover: (node: TreeNode | null, x: number, y: number, cost: CostInfo | null) => void;
}

interface Props {
  diff: VersionDiff | null;
  diffOn: boolean;
  overrides: Map<string, NodeOverride> | null;
  className?: string;
  notes: Record<string, string>;
  attrPicks: Map<string, number>;
  isAttrNode: (n: TreeNode) => boolean;
}

/**
 * Owns hover state so the rest of the app never re-renders on mousemove.
 * Re-renders only when the *hovered node* changes (enter / leave / switch),
 * not on every pixel of movement.
 */
const HoverLayer = forwardRef<HoverHandle, Props>(function HoverLayer(
  { diff, diffOn, overrides, className, notes, attrPicks, isAttrNode },
  ref
) {
  const [h, setH] = useState<{ node: TreeNode; x: number; y: number; cost: CostInfo | null } | null>(null);

  useImperativeHandle(
    ref,
    () => ({
      setHover: (node, x, y, cost) =>
        setH((prev) => {
          const prevKey = prev?.node.key ?? null;
          const nextKey = node?.key ?? null;
          // same target and cost → bail, no re-render
          if (prevKey === nextKey && sameCost(prev?.cost ?? null, cost)) return prev;
          if (!node) return null;
          // Keep the tooltip where it was when only the cost changed (after a click).
          return prevKey === nextKey && prev ? { ...prev, cost } : { node, x, y, cost };
        }),
    }),
    []
  );

  if (!h) return null;
  return (
    <Tooltip
      node={h.node}
      x={h.x}
      y={h.y}
      diff={diff?.byKey.get(h.node.key)}
      diffOn={diffOn}
      override={overrides?.get(h.node.key)}
      className={className}
      note={notes[h.node.key]}
      cost={h.cost}
      attrPick={isAttrNode(h.node) ? attrPicks.get(h.node.key) ?? null : undefined}
    />
  );
});

function sameCost(a: CostInfo | null, b: CostInfo | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return JSON.stringify(a) === JSON.stringify(b);
}

export default HoverLayer;

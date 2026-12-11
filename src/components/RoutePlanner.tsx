import { memo } from "react";
import type { TreeNode } from "../types";
import { KIND_LABEL } from "../lib/text";
import { pts } from "../lib/pathCost";

export interface RouteSummary {
  cost: number; // points the route needs
  left: number; // budget left after allocating it
  sequential: number; // cost of clicking the targets one by one, in order
  perTarget: Map<string, number>; // what each target adds to the route
  unreachable: Set<string>;
  blockedBySet: string | null; // reason "Allocate route" is unavailable
}

interface Props {
  planning: boolean;
  setPlanning: (b: boolean) => void;
  targets: TreeNode[];
  allocated: Set<string>;
  summary: RouteSummary | null;
  onRemove: (key: string) => void;
  onFocus: (n: TreeNode) => void;
  onClear: () => void;
  onAllocate: () => void;
  nameOf: (n: TreeNode) => string;
}

/**
 * Pick several passives you want and see the cheapest way to reach them all,
 * how many points that costs, and what each target adds.
 */
function RoutePlanner(p: Props) {
  const s = p.summary;
  const pending = p.targets.filter((t) => !p.allocated.has(t.key));
  const saves = s ? s.sequential - s.cost : 0;
  return (
    <div className="route">
      <div className="route__head">
        <button
          className={"btn btn--small route__toggle" + (p.planning ? " is-on" : "")}
          aria-pressed={p.planning}
          onClick={() => p.setPlanning(!p.planning)}
        >
          {p.planning ? "Done picking targets" : "Pick targets"}
        </button>
        {p.targets.length > 0 && (
          <button className="btn btn--quiet btn--small" onClick={p.onClear}>
            Clear
          </button>
        )}
      </div>

      {p.targets.length === 0 && (
        <p className="pane__hint">
          {p.planning
            ? "Click the passives you want. The cheapest route to all of them shows in blue, with its point cost."
            : "Choose the passives you're aiming for and see the cheapest way to reach them all. Then hover any other passive to see the route through it. You can also right-click a passive to add it."}
        </p>
      )}

      {p.targets.length > 0 && (
        <ul className="route__list">
          {p.targets.map((t) => {
            const done = p.allocated.has(t.key);
            const bad = s?.unreachable.has(t.key);
            const add = s?.perTarget.get(t.key);
            return (
              <li key={t.key} className={"route__row" + (done ? " is-done" : "") + (bad ? " is-bad" : "")}>
                <button className="route__name" onClick={() => p.onFocus(t)} title="Show on the tree">
                  <span>{p.nameOf(t)}</span>
                  <small>{KIND_LABEL[t.kind]}</small>
                </button>
                <span className="route__cost" title="Points this target adds to the route (on the way: another target's path already passes it)">
                  {done ? "allocated" : bad ? "unreachable" : add === 0 ? "on the way" : add != null ? `+${add}` : ""}
                </span>
                <button className="route__x" onClick={() => p.onRemove(t.key)} aria-label={`Remove ${p.nameOf(t)}`}>
                  ×
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {s && pending.length > 0 && (
        <div className="route__total">
          <div className="route__sum">
            <b>{pts(s.cost)}</b>
            <span className={s.left < 0 ? "is-over" : ""}>
              {s.left < 0 ? `${-s.left} over budget` : `${s.left} left after`}
            </span>
          </div>
          <p className="pane__hint">Hover any passive to compare the route through it.</p>
          {saves > 0 && (
            <p className="pane__note">
              {pts(saves)} cheaper than clicking them one by one in this order ({s.sequential}).
            </p>
          )}
          <button
            className="btn btn--primary btn--small"
            onClick={p.onAllocate}
            disabled={s.cost === 0 || !!s.blockedBySet}
            title={s.blockedBySet ?? undefined}
          >
            Allocate route
          </button>
          {s.blockedBySet && <p className="pane__note">{s.blockedBySet}</p>}
        </div>
      )}
    </div>
  );
}

export default memo(RoutePlanner);

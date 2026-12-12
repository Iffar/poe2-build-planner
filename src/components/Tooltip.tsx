import type { TreeNode, DiffEntry, NodeOverride } from "../types";
import { cleanStat, emotionName, KIND_LABEL } from "../lib/text";
import { DIFF_COLORS } from "../lib/diff";
import MarkupText from "./MarkupText";
import { pts, type CostInfo } from "../lib/pathCost";

interface Props {
  node: TreeNode;
  x: number;
  y: number;
  diff: DiffEntry | undefined;
  diffOn: boolean;
  override?: NodeOverride;
  className?: string;
  note?: string;
  // "+5 to any Attribute" passives: the pick (0/1/2), null = not picked, undefined = not such a node
  attrPick?: number | null;
  cost?: CostInfo | null;
}

const DIFF_LABEL: Record<string, string> = {
  added: "New in 1.0",
  removed: "Removed in 1.0",
  stats: "Reworked in 1.0",
  renamed: "Renamed in 1.0",
};

const PICK = ["Strength", "Dexterity", "Intelligence"];

export default function Tooltip({ node, x, y, diff, diffOn, override, className, note, cost, attrPick }: Props) {
  const left = Math.min(x + 20, window.innerWidth - 360);
  const top = Math.min(y + 20, window.innerHeight - 280);
  const kindClass =
    node.kind === "keystone" ? "k-keystone" : node.kind.includes("otable") ? "k-notable" : "";
  const showDiff = diffOn && diff && diff.status !== "removed";

  // When a class is selected, some shared start nodes show a class-specific variant.
  const name = override?.name || node.name || "Unnamed";
  const stats = override?.stats ?? node.stats;

  return (
    <div className={`tooltip ${kindClass}`} style={{ left, top }}>
      {cost && <CostLine cost={cost} />}
      <div className="tooltip__name">{name}</div>
      <div className="tooltip__kind">
        {KIND_LABEL[node.kind]}
        {override ? ` · ${className} variant` : node.ascendancyId ? ` · ${node.ascendancyId}` : ""}
      </div>
      {node.unlock && <div className="tooltip__unseen">Only with {node.unlock.label}</div>}
      {node.requires && <div className="tooltip__unseen">Requires {node.requires.label}</div>}
      {node.itemOnly && <div className="tooltip__unseen">Only from an item (anoint or "Allocates")</div>}
      {stats.map((s, i) =>
        cleanStat(s)
          .split("\n")
          .map((line, j) => (
            <div className="tooltip__stat" key={`${i}-${j}`}>
              {line}
            </div>
          ))
      )}
      {attrPick !== undefined && (
        <div className="tooltip__pick">
          {attrPick != null ? (
            <span className={`tooltip__pickv tooltip__pickv--${attrPick}`}>Picked: {PICK[attrPick]}</span>
          ) : (
            <span>No attribute picked</span>
          )}
          <span className="tooltip__keys">Hold 1 Str · 2 Dex · 3 Int and click</span>
        </div>
      )}
      {node.variants && node.variants.length > 0 && (
        <>
          <div className="tooltip__stat" style={{ color: "var(--ink-faint)", marginTop: 4 }}>
            Choose one:
          </div>
          {node.variants.map((v, i) => (
            <div className="tooltip__stat" key={`v${i}`} style={{ paddingLeft: 10 }}>
              {i + 1}. {v.map(cleanStat).join(" · ")}
            </div>
          ))}
        </>
      )}
      {node.stats.length === 0 && node.kind === "mastery" && (
        <div className="tooltip__stat" style={{ color: "var(--ink-faint)" }}>
          Mastery — grants a choice of bonuses.
        </div>
      )}
      {node.recipe && (
        <div className="tooltip__anoint">Anoint: {node.recipe.map(emotionName).join(", ")}</div>
      )}
      {node.flavourText.length > 0 && (
        <div className="tooltip__flavour">{node.flavourText.join(" ")}</div>
      )}

      {note && note.trim() && (
        <div className="tooltip__note">
          <MarkupText text={note} />
        </div>
      )}

      {showDiff && (
        <div className="tooltip__diff">
          <span
            className="tooltip__diff-tag"
            style={{
              background: DIFF_COLORS[diff!.status] + "22",
              color: DIFF_COLORS[diff!.status],
              border: `1px solid ${DIFF_COLORS[diff!.status]}55`,
            }}
          >
            {DIFF_LABEL[diff!.status]}
          </span>
          {diff!.status === "renamed" && (
            <div className="tooltip__old">{diff!.oldName}</div>
          )}
          {diff!.status === "stats" && diff!.oldStats && (
            <>
              {diff!.oldStats.map((s, i) => (
                <div className="tooltip__old" key={i}>
                  {cleanStat(s)}
                </div>
              ))}
              <div style={{ height: 6 }} />
              {diff!.newStats!.map((s, i) => (
                <div className="tooltip__new" key={i}>
                  {cleanStat(s)}
                </div>
              ))}
            </>
          )}
        </div>
      )}
    </div>
  );
}

/** Point cost strip at the top of the tooltip. */
function CostLine({ cost }: { cost: CostInfo }) {
  switch (cost.kind) {
    case "add": {
      const over = cost.left < 0;
      return (
        <div className={"tooltip__cost" + (over ? " is-over" : "")}>
          <b>+{pts(cost.points)}</b>
          {cost.passives != null && cost.passives !== cost.points && <span>{cost.passives} on the weapon set</span>}
          <span>
            {over
              ? `${-cost.left} over ${cost.asc ? "the ascendancy limit" : cost.set ? `weapon set ${["", "I", "II", "III"][cost.set]}'s limit` : "your budget"}`
              : `${cost.left} left${cost.asc ? " for ascendancy" : cost.set ? ` in weapon set ${["", "I", "II", "III"][cost.set]}` : ""}`}
          </span>
        </div>
      );
    }
    case "remove":
      return (
        <div className="tooltip__cost tooltip__cost--remove">
          <b>Frees {pts(cost.points)}</b>
          <span>{cost.points > 1 ? "Click to unallocate it and what depends on it" : "Click to unallocate"}</span>
        </div>
      );
    case "via": {
      const d = cost.total - cost.best;
      return (
        <div className="tooltip__cost tooltip__cost--plan tooltip__cost--via">
          <div className="tooltip__cost-row">
            <b>Through here: {pts(cost.total)}</b>
            <span className={d > 0 ? "is-worse" : d < 0 ? "is-better" : ""}>
              {cost.onBest || d === 0
                ? "same as cheapest"
                : d > 0
                  ? `+${d} vs cheapest (${cost.best})`
                  : `${-d} cheaper than the route shown (${cost.best})`}
            </span>
          </div>
          {cost.direct != null && (
            <div className="tooltip__cost-row tooltip__cost-sub">
              <span>Allocating just this: +{pts(cost.direct)}</span>
            </div>
          )}
        </div>
      );
    }
    case "planRemove":
      return (
        <div className="tooltip__cost tooltip__cost--plan">
          <b>Target · saves {pts(cost.points)}</b>
          <span>Click to drop it from the route</span>
        </div>
      );
    case "unreachable":
      return (
        <div className="tooltip__cost is-over">
          <span>Can't connect from your allocated passives</span>
        </div>
      );
  }
}

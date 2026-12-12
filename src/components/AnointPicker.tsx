import { memo, useMemo, useState } from "react";
import type { TreeNode } from "../types";
import { cleanStat, emotionName } from "../lib/text";

// The stat line that matched the query, else the first one.
const hitLine = (n: TreeNode, q: string) => {
  const t = q.trim().toLowerCase();
  return n.stats.find((s) => s.toLowerCase().includes(t)) ?? n.stats[0];
};

interface Props {
  anointable: TreeNode[]; // notables an item can allocate
  granted: TreeNode[]; // currently allocated by items
  onToggle: (key: string) => void;
  onFocus: (node: TreeNode) => void;
}

/**
 * Passives allocated by items: an amulet anoint (Distilled Emotions) or an
 * "Allocates ..." mod. They cost no point and need no connection.
 */
function AnointPicker({ anointable, granted, onToggle, onFocus }: Props) {
  const [q, setQ] = useState("");
  const results = useMemo(() => {
    const t = q.trim().toLowerCase();
    if (!t) return [];
    const has = new Set(granted.map((n) => n.key));
    return anointable
      .filter((n) => !has.has(n.key) && (n.name.toLowerCase().includes(t) || n.stats.some((s) => s.toLowerCase().includes(t))))
      .sort((a, b) => +!a.name.toLowerCase().startsWith(t) - +!b.name.toLowerCase().startsWith(t) || a.name.localeCompare(b.name))
      .slice(0, 8);
  }, [q, anointable, granted]);

  return (
    <div className="anoint">
      {granted.map((n) => (
        <div className="anoint__row is-on" key={n.key}>
          <button className="anoint__name" onClick={() => onFocus(n)} title="Show on the tree">
            {n.name}
          </button>
          {n.recipe && <span className="anoint__recipe">{n.recipe.map(emotionName).join(" · ")}</span>}
          {n.itemOnly && !n.recipe && <span className="anoint__recipe">Item only</span>}
          <button className="anoint__remove" onClick={() => onToggle(n.key)} aria-label={`Remove ${n.name}`}>
            ×
          </button>
        </div>
      ))}
      <div className="find__field">
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Add an anointed notable"
          aria-label="Add an anointed notable"
          autoComplete="off"
          spellCheck={false}
        />
      </div>
      {results.length > 0 && (
        <div className="find__results">
          {results.map((n) => (
            <button
              className="find__row"
              key={n.key}
              onClick={() => {
                onToggle(n.key);
                setQ("");
              }}
            >
              <span className="find__row-body">
                <span className="find__row-head">
                  <span className="find__row-name">{n.name}</span>
                  <span className="find__row-kind">{n.itemOnly ? "Item only" : "Notable"}</span>
                </span>
                {n.stats[0] && <span className="find__row-desc">{cleanStat(hitLine(n, q)).split("\n")[0]}</span>}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export default memo(AnointPicker);

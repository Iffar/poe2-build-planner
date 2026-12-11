import { memo } from "react";
import type { TreeNode, VersionDiff, NodeOverride } from "../types";
import { KIND_LABEL, cleanStat } from "../lib/text";
import { DIFF_COLORS } from "../lib/diff";

interface Props {
  query: string;
  setQuery: (q: string) => void;
  results: TreeNode[];
  total: number;
  diff: VersionDiff | null;
  diffOn: boolean;
  onPick: (n: TreeNode) => void;
  // class-specific overrides → show the name actually displayed on the tree
  overrides?: Map<string, NodeOverride> | null;
}

const KIND_COLOR: Record<string, string> = {
  keystone: "#e0913f",
  notable: "#d9c184",
  ascNotable: "#c9a9e0",
  jewel: "#5fd6cd",
  mastery: "#c8a35a",
};

function SearchPanel({ query, setQuery, results, total, diff, diffOn, onPick, overrides }: Props) {
  return (
    <div className="find">
      <div className="find__field">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <circle cx="11" cy="11" r="7" />
          <line x1="21" y1="21" x2="16.65" y2="16.65" />
        </svg>
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Find a passive by name or stat"
          aria-label="Find a passive"
          autoComplete="off"
          spellCheck={false}
        />
        {query && <span className="find__count">{total}</span>}
      </div>

      {query && results.length > 0 && (
        <div className="find__results">
          {results.map((n) => {
            const d = diffOn ? diff?.byKey.get(n.key) : undefined;
            const dot = d ? DIFF_COLORS[d.status] : KIND_COLOR[n.kind] || "var(--ink-faint)";
            const ov = overrides?.get(n.key);
            const name = ov?.name ?? n.name;
            const stats = ov?.stats ?? n.stats;
            // Prefer the stat line that matched the query (so a description-only
            // hit is self-explanatory), else fall back to the first stat.
            const q = query.trim().toLowerCase();
            const hit = stats.find((s) => s.toLowerCase().includes(q)) ?? stats[0];
            const desc = hit ? cleanStat(hit).split("\n")[0] : "";
            return (
              <button className="find__row" key={n.key} onClick={() => onPick(n)}>
                <span className="find__dot" style={{ background: dot, boxShadow: `0 0 6px ${dot}` }} />
                <span className="find__row-body">
                  <span className="find__row-head">
                    <span className="find__row-name">{name}</span>
                    <span className="find__row-kind">{KIND_LABEL[n.kind]}</span>
                  </span>
                  {desc && <span className="find__row-desc">{desc}</span>}
                </span>
              </button>
            );
          })}
        </div>
      )}
      {query && results.length === 0 && (
        <p className="pane__hint">Nothing on the tree mentions “{query.trim()}”. Try a shorter word, like “armour” or “crit”.</p>
      )}
    </div>
  );
}

export default memo(SearchPanel);

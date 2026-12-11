import { memo } from "react";
import type { VersionDiff } from "../types";
import { DIFF_COLORS, ALL_DIFF_KINDS, type DiffKind } from "../lib/diff";

interface Props {
  version: "1.0" | "0.5";
  setVersion: (v: "1.0" | "0.5") => void;
  diffOn: boolean;
  setDiffOn: (b: boolean) => void;
  diff: VersionDiff | null;
  kinds: ReadonlySet<DiffKind>;
  setKinds: (k: ReadonlySet<DiffKind>) => void;
}

/** Compact top-right cluster: tree patch + "what changed" overlay. */
function VersionPanel({ version, setVersion, diffOn, setDiffOn, diff, kinds, setKinds }: Props) {
  const toggle = (k: DiffKind) => {
    const next = new Set(kinds);
    if (next.has(k)) next.delete(k);
    else next.add(k);
    setKinds(next);
  };
  const solo = kinds.size === 1 ? [...kinds][0] : null;
  const c = diff?.counts;
  const rows = c
    ? ([
        ["added", "New", c.added],
        ["stats", "Reworked", c.stats],
        ["renamed", "Renamed", c.renamed],
        ["removed", "Removed", c.removed],
        ["moved", "Moved", c.moved],
      ] as const)
    : [];
  return (
    <div className="patch">
      <div className="patch__bar">
        <div className="seg seg--tight" role="radiogroup" aria-label="Tree patch">
          {(["0.5", "1.0"] as const).map((v) => (
            <button
              key={v}
              role="radio"
              aria-checked={version === v}
              className={"seg__opt" + (version === v ? " is-on" : "")}
              onClick={() => setVersion(v)}
            >
              {v === "1.0" ? "Patch 1.0" : "0.5"}
            </button>
          ))}
        </div>
        <button
          className={"chip" + (diffOn ? " is-on" : "")}
          aria-pressed={diffOn}
          onClick={() => setDiffOn(!diffOn)}
          title="Ring every passive that changed since 0.5"
        >
          <span className="chip__lamp" />
          Show changes
        </button>
      </div>
      {diffOn && c && (
        <ul className="patch__legend">
          {rows.map(([k, label, n]) => {
            const on = kinds.has(k);
            return (
              <li key={k} className={"patch__row" + (on ? "" : " is-off")}>
                <button
                  className="patch__toggle"
                  aria-pressed={on}
                  onClick={() => toggle(k)}
                  title={on ? `Hide ${label.toLowerCase()} passives` : `Show ${label.toLowerCase()} passives`}
                >
                  <span className="patch__swatch" style={{ color: DIFF_COLORS[k] }} />
                  {label}
                  <span className="patch__n">{n}</span>
                </button>
                <button
                  className="patch__only"
                  onClick={() => setKinds(solo === k ? ALL_DIFF_KINDS : new Set([k]))}
                  title={solo === k ? "Show every change again" : `Show only ${label.toLowerCase()} passives`}
                >
                  {solo === k ? "all" : "only"}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

export default memo(VersionPanel);

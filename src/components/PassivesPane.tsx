import { memo, type ReactNode } from "react";
import type { Tag, SetTag } from "../lib/buildState";

interface Props {
  sets: readonly SetTag[]; // weapon sets available (a third with Master at Arms)
  hasClass: boolean;
  mode: Tag;
  setMode: (m: Tag) => void;
  baseBudget: number;
  bonus: number;
  setBaseBudget: (n: number) => void;
  onClearPassives: () => void;
  canClear: boolean;
  onChooseClass: () => void;
  search: ReactNode;
  route: ReactNode;
  anoint: ReactNode;
}

const MODES: { m: Tag; label: string; hint: string }[] = [
  { m: 0, label: "Both sets", hint: "Clicks allocate passives used by both weapon sets" },
  { m: 1, label: "Set I", hint: "Clicks allocate weapon set I passives (red)" },
  { m: 2, label: "Set II", hint: "Clicks allocate weapon set II passives (green)" },
  { m: 3, label: "Set III", hint: "Clicks allocate weapon set III passives (blue, from Master at Arms)" },
];

function PassivesPane(p: Props) {
  return (
    <div className="pane">
      {!p.hasClass && (
        <div className="pane__callout">
          <p>Passives connect outward from your class's starting point, so pick a class first.</p>
          <button className="btn btn--primary" onClick={p.onChooseClass}>
            Choose a class
          </button>
        </div>
      )}

      {p.hasClass && (
        <>
          <h3 className="pane__heading">Allocate to</h3>
          <div className="seg" role="radiogroup" aria-label="Allocate to">
            {MODES.filter(({ m }) => m === 0 || p.sets.includes(m as SetTag)).map(({ m, label, hint }) => (
              <button
                key={m}
                role="radio"
                aria-checked={p.mode === m}
                className={"seg__opt seg__opt--" + m + (p.mode === m ? " is-on" : "")}
                onClick={() => p.setMode(m)}
                title={hint}
              >
                {label}
              </button>
            ))}
          </div>
          {p.mode !== 0 && (
            <p className="pane__hint">
              A weapon set passive costs a point only while that set is your fullest one: the same points hold different passives in
              each set, up to the set's limit.
            </p>
          )}

          <div className="pane__row">
            <label className="inline-field">
              <span>Points from levels and quests</span>
              <input
                type="number"
                min={0}
                value={p.baseBudget}
                onChange={(e) => p.setBaseBudget(Math.max(0, parseInt(e.target.value || "0", 10)))}
              />
            </label>
            {p.bonus > 0 && <span className="pane__note">+{p.bonus} from passives</span>}
          </div>
          <button className="btn btn--quiet btn--small" onClick={p.onClearPassives} disabled={!p.canClear}>
            Unallocate all passives
          </button>

          <h3 className="pane__heading">Anointed passives</h3>
          <p className="pane__hint">An amulet anoint allocates a notable for free, without a connection.</p>
          {p.anoint}

          <h3 className="pane__heading">Plan a route</h3>
          {p.route}
        </>
      )}

      <h3 className="pane__heading">Find on tree</h3>
      {p.search}
    </div>
  );
}

export default memo(PassivesPane);

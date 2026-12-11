import { memo } from "react";
import type { ClassInfo } from "../types";

interface Props {
  classes: ClassInfo[];
  selectedClass: number | null;
  selectedAsc: string | null;
  newAscIds: Set<string>;
  onSelectClass: (idx: number | null) => void;
  onSelectAsc: (id: string | null) => void;
}

const isPlayable = (c: ClassInfo) => c.ascendancies.some((a) => a && a.name);

/** Class grid + the chosen class's ascendancies, as one radio-like flow. */
function ClassPicker({ classes, selectedClass, selectedAsc, newAscIds, onSelectClass, onSelectAsc }: Props) {
  const cls = selectedClass != null ? classes[selectedClass] : null;
  const ascendancies = cls ? cls.ascendancies.filter((a) => a && a.name) : [];

  return (
    <div className="picker">
      <div className="picker__group" role="radiogroup" aria-label="Class">
        {classes.map((c, i) =>
          isPlayable(c) ? (
            <button
              key={c.name}
              role="radio"
              aria-checked={selectedClass === i}
              className={"picker__class" + (selectedClass === i ? " is-on" : "")}
              // Re-clicking the current class would wipe the build, so it's a no-op.
              onClick={() => selectedClass !== i && onSelectClass(i)}
            >
              {c.name}
            </button>
          ) : null
        )}
      </div>

      {cls && (
        <>
          <h3 className="pane__heading">{cls.name} ascendancy</h3>
          <div className="picker__ascs" role="radiogroup" aria-label="Ascendancy">
            {ascendancies.map((a) => {
              const on = selectedAsc === a.id;
              return (
                <button
                  key={a.id}
                  role="radio"
                  aria-checked={on}
                  className={"picker__asc" + (on ? " is-on" : "")}
                  onClick={() => onSelectAsc(on ? null : a.id)}
                >
                  <span className="picker__asc-name">{a.name}</span>
                  {newAscIds.has(a.id) && <span className="picker__new">New in 1.0</span>}
                </button>
              );
            })}
          </div>
          {!selectedAsc && <p className="pane__hint">Pick one to view its wheel, or leave it for later.</p>}
        </>
      )}
    </div>
  );
}

export default memo(ClassPicker);

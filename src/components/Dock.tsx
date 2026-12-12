import type { ReactNode } from "react";

/** Left panel over the passive tree (class and passives steps). On narrow
 *  screens it becomes a bottom sheet with a grip. */
export default function Dock({
  open,
  setOpen,
  label,
  children,
}: {
  open: boolean;
  setOpen: (b: boolean) => void;
  label: string;
  children: ReactNode;
}) {
  return (
    <aside className={"codex dock" + (open ? " is-open" : "")} aria-label={label}>
      <button
        className="codex__grip"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        aria-label={open ? `Collapse ${label}` : `Expand ${label}`}
      />
      <div className="codex__body">{children}</div>
    </aside>
  );
}

export function Meter({ label, used, max, tone, note }: { label: string; used: number; max: number; tone?: string; note?: string }) {
  const pct = max > 0 ? Math.min(1, used / max) : 0;
  return (
    <div className={"meter" + (used > max ? " is-over" : "") + (tone ? ` meter--${tone}` : "")}>
      <div className="meter__row">
        <span className="meter__label">{label}</span>
        <span className="meter__val">
          {used}
          <span className="meter__max"> of {max}</span>
        </span>
      </div>
      <div className="meter__track" role="progressbar" aria-valuenow={used} aria-valuemax={max} aria-label={label}>
        <div className="meter__fill" style={{ width: `${pct * 100}%` }} />
      </div>
      {note && <div className="meter__note">{note}</div>}
    </div>
  );
}

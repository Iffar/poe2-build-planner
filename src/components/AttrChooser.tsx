import { useEffect, useRef } from "react";
import type { AttrPick } from "../lib/shareLink";

interface Props {
  x: number;
  y: number;
  pick: AttrPick | null;
  onPick: (a: AttrPick | null) => void;
  onUnallocate: () => void;
  onClose: () => void;
}

const OPTS: { a: AttrPick; label: string }[] = [
  { a: 0, label: "Strength" },
  { a: 1, label: "Dexterity" },
  { a: 2, label: "Intelligence" },
];

/** Small menu at an allocated "+5 to any Attribute" passive: pick Str/Dex/Int. */
export default function AttrChooser({ x, y, pick, onPick, onUnallocate, onClose }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const away = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) onClose();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("pointerdown", away, true);
    window.addEventListener("wheel", onClose, { passive: true });
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("pointerdown", away, true);
      window.removeEventListener("wheel", onClose);
      window.removeEventListener("keydown", key);
    };
  }, [onClose]);
  const left = Math.max(8, Math.min(x + 16, window.innerWidth - 190));
  const top = Math.max(8, Math.min(y - 20, window.innerHeight - 190));
  return (
    <div className="attr-chooser" ref={ref} style={{ left, top }} role="menu" aria-label="Pick an attribute">
      <div className="attr-chooser__title">+5 to any Attribute</div>
      {OPTS.map((o) => (
        <button key={o.a} role="menuitemradio" aria-checked={pick === o.a} className={`attr-chooser__opt attr-chooser__opt--${o.a}` + (pick === o.a ? " is-on" : "")} onClick={() => onPick(o.a)}>
          <span className="attr-chooser__dot" />
          {o.label}
        </button>
      ))}
      <div className="attr-chooser__foot">
        {pick != null && (
          <button className="btn btn--quiet btn--small" onClick={() => onPick(null)}>
            Clear pick
          </button>
        )}
        <button className="btn btn--quiet btn--small" onClick={onUnallocate}>
          Unallocate
        </button>
      </div>
    </div>
  );
}

import { useEffect, useRef, useState } from "react";

export type StepId = "class" | "skills" | "passives" | "gear" | "stats" | "notes";

// The order people plan a character in: who you are, what you press,
// then the passives and gear that make those skills work.
export const STEPS: { id: StepId; label: string }[] = [
  { id: "class", label: "Class" },
  { id: "skills", label: "Skills" },
  { id: "passives", label: "Passives" },
  { id: "gear", label: "Gear" },
  { id: "stats", label: "Stats" },
  { id: "notes", label: "Notes" },
];

interface Props {
  name: string;
  setName: (v: string) => void;
  lineage: { cls?: string; asc?: string };
  step: StepId;
  setStep: (s: StepId) => void;
  done: Record<StepId, string>; // short status per step, "" = nothing yet
  mainUsed: number;
  budget: number;
  onShare: () => Promise<boolean>;
  onExport: () => void;
  onImport: () => void;
  onStartOver: () => void;
  canExport: boolean;
}

export default function TopBar(p: Props) {
  const [share, setShare] = useState<"idle" | "copied" | "failed">("idle");
  const [menu, setMenu] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menu) return;
    const close = (e: PointerEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) {
        setMenu(false);
        setConfirmReset(false);
      }
    };
    window.addEventListener("pointerdown", close);
    return () => window.removeEventListener("pointerdown", close);
  }, [menu]);

  const doShare = async () => {
    const ok = await p.onShare();
    setShare(ok ? "copied" : "failed");
    window.setTimeout(() => setShare("idle"), 2000);
  };
  const over = p.mainUsed > p.budget;

  return (
    <header className="topbar">
      <div className="topbar__id">
        <input
          className="topbar__name"
          value={p.name}
          onChange={(e) => p.setName(e.target.value)}
          placeholder="Untitled build"
          aria-label="Build name"
          spellCheck={false}
        />
        <div className="topbar__lineage">
          {p.lineage.cls ? (
            <>
              {p.lineage.cls}
              {p.lineage.asc && <span className="codex__asc">{p.lineage.asc}</span>}
            </>
          ) : (
            <span className="topbar__muted">No class yet</span>
          )}
        </div>
      </div>

      <nav className="steps" aria-label="Plan your build">
        <ol>
          {STEPS.map((s, i) => (
            <li key={s.id}>
              <button
                className={"step" + (p.step === s.id ? " is-on" : "") + (p.done[s.id] ? " is-done" : "")}
                aria-current={p.step === s.id ? "step" : undefined}
                onClick={() => p.setStep(s.id)}
              >
                <span className="step__n">{i + 1}</span>
                <span className="step__text">
                  <span className="step__label">{s.label}</span>
                  <span className="step__status">{p.done[s.id] || " "}</span>
                </span>
              </button>
            </li>
          ))}
        </ol>
      </nav>

      <div className="topbar__tools">
        <div className={"topbar__points" + (over ? " is-over" : "")} title="Passive points used, of points available">
          <span className="topbar__pts">
            {p.mainUsed}
            <span className="meter__max">/{p.budget}</span>
          </span>
          <span className="topbar__ptsl">passives</span>
        </div>
        <button className="btn btn--primary" onClick={doShare}>
          {share === "copied" ? "Link copied" : share === "failed" ? "Copy from address bar" : "Share"}
        </button>
        <div className="menu" ref={menuRef}>
          <button className="btn" aria-expanded={menu} aria-haspopup="menu" onClick={() => setMenu(!menu)}>
            Build file
          </button>
          {menu && (
            <div className="menu__pop" role="menu">
              <button role="menuitem" disabled={!p.canExport} onClick={() => (p.onExport(), setMenu(false))}>
                Export .build for the game
              </button>
              <button role="menuitem" onClick={() => (p.onImport(), setMenu(false))}>
                Import from Path of Building or .build
              </button>
              <button
                role="menuitem"
                className={confirmReset ? "is-danger" : ""}
                onClick={() => {
                  if (!confirmReset) return setConfirmReset(true);
                  setConfirmReset(false);
                  setMenu(false);
                  p.onStartOver();
                }}
              >
                {confirmReset ? "Click again to clear everything" : "Start over"}
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}

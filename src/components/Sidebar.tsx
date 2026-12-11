import { useEffect, useRef, useState, type ReactNode } from "react";

export type TabId = "build" | "passives" | "skills" | "gear" | "notes";

const TABS: { id: TabId; label: string }[] = [
  { id: "build", label: "Class" },
  { id: "passives", label: "Passives" },
  { id: "skills", label: "Skills" },
  { id: "gear", label: "Gear" },
  { id: "notes", label: "Notes" },
];

interface Props {
  name: string;
  setName: (v: string) => void;
  lineage: { cls?: string; asc?: string };
  mainUsed: number;
  budget: number;
  ascUsed: number;
  ascBudget: number;
  set1: number;
  set2: number;
  swapMax: number;
  noteCount: number;
  tab: TabId;
  setTab: (t: TabId) => void;
  open: boolean;
  setOpen: (b: boolean) => void;
  onShare: () => Promise<boolean>;
  onExport: () => void;
  onImport: () => void;
  onStartOver: () => void;
  canExport: boolean;
  panes: Record<TabId, ReactNode>;
}

function Meter({ label, used, max, tone }: { label: string; used: number; max: number; tone?: string }) {
  const pct = max > 0 ? Math.min(1, used / max) : 0;
  const over = used > max;
  return (
    <div className={"meter" + (over ? " is-over" : "") + (tone ? ` meter--${tone}` : "")}>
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
    </div>
  );
}

export default function Sidebar(p: Props) {
  const [share, setShare] = useState<"idle" | "copied" | "failed">("idle");
  const [confirmReset, setConfirmReset] = useState(false);
  const resetTimer = useRef<number>(0);
  useEffect(() => () => window.clearTimeout(resetTimer.current), []);

  const doShare = async () => {
    const ok = await p.onShare();
    setShare(ok ? "copied" : "failed");
    window.setTimeout(() => setShare("idle"), 2000);
  };
  const doReset = () => {
    if (!confirmReset) {
      setConfirmReset(true);
      resetTimer.current = window.setTimeout(() => setConfirmReset(false), 3000);
      return;
    }
    window.clearTimeout(resetTimer.current);
    setConfirmReset(false);
    p.onStartOver();
  };

  const { cls, asc } = p.lineage;

  return (
    <aside className={"codex" + (p.open ? " is-open" : "")} aria-label="Build">
      <button
        className="codex__grip"
        onClick={() => p.setOpen(!p.open)}
        aria-expanded={p.open}
        aria-label={p.open ? "Collapse build panel" : "Expand build panel"}
      />
      <header className="codex__head">
        <input
          className="codex__name"
          value={p.name}
          onChange={(e) => p.setName(e.target.value)}
          placeholder="Untitled build"
          aria-label="Build name"
          spellCheck={false}
        />
        <div className="codex__lineage">
          {cls ? (
            <>
              {cls}
              {asc ? <span className="codex__asc">{asc}</span> : null}
            </>
          ) : (
            <button className="codex__choose" onClick={() => p.setTab("build")}>
              Choose a class to start allocating
            </button>
          )}
        </div>

        <div className="codex__meters">
          <Meter label="Passive points" used={p.mainUsed} max={p.budget} />
          <Meter label="Ascendancy" used={p.ascUsed} max={p.ascBudget} tone="asc" />
          {(p.set1 > 0 || p.set2 > 0) && (
            <div className="codex__sets">
              <Meter label="Weapon set I" used={p.set1} max={p.swapMax} tone="set1" />
              <Meter label="Weapon set II" used={p.set2} max={p.swapMax} tone="set2" />
            </div>
          )}
        </div>

        <div className="codex__actions">
          <button className="btn btn--primary" onClick={doShare} title="Copy a link that opens this build">
            {share === "copied" ? "Link copied" : share === "failed" ? "Copy from address bar" : "Copy share link"}
          </button>
          <button className="btn" onClick={p.onExport} disabled={!p.canExport} title="Download an in-game .build file">
            Export
          </button>
          <button className="btn" onClick={p.onImport} title="Import a Path of Building code or a .build file">
            Import
          </button>
          <button
            className={"btn btn--quiet" + (confirmReset ? " is-armed" : "")}
            onClick={doReset}
            title="Clear class, passives, skills, gear and notes"
          >
            {confirmReset ? "Click again to clear" : "Start over"}
          </button>
        </div>
      </header>

      <nav className="codex__tabs" role="tablist" aria-label="Build sections">
        {TABS.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={p.tab === t.id}
            className={"codex__tab" + (p.tab === t.id ? " is-on" : "")}
            onClick={() => {
              p.setTab(t.id);
              p.setOpen(true);
            }}
          >
            {t.label}
            {t.id === "notes" && p.noteCount > 0 && <span className="codex__count">{p.noteCount}</span>}
          </button>
        ))}
      </nav>

      <div className="codex__body" role="tabpanel">
        {p.panes[p.tab]}
      </div>
    </aside>
  );
}

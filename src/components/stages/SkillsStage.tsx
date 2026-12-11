import { Fragment, memo, useMemo, useState } from "react";
import { levelParts, makeLevel, type BuildSkill, type BuildSupport } from "../../lib/buildFile";
import { ATTR_LABEL, canSupport, useGemDb, type ActiveGem, type Attr, type GemDb, type SupportGem } from "../../lib/gemDb";
import { GemIcon, SupportStone } from "../gems/GemArt";
import MarkupEditor from "../MarkupEditor";

interface Props {
  skills: BuildSkill[];
  setSkills: (sk: BuildSkill[]) => void;
}

const SOCKETS = 5;
const ATTRS: (Attr | "all")[] = ["all", "str", "dex", "int"];
const ATTR_SHORT: Record<string, string> = { all: "All", str: "Strength", dex: "Dexterity", int: "Intelligence" };

const unknownActive = (name: string): ActiveGem => ({
  name,
  attr: "none",
  type: "",
  tags: [],
  desc: "",
  tier: 0,
  weapon: "",
  types: [],
  icon: -1,
});

function LevelRange({ value, onChange }: { value: BuildSkill["level_interval"]; onChange: (v: BuildSkill["level_interval"]) => void }) {
  const [a, b] = levelParts(value);
  return (
    <span className="lvl-range">
      <span>Use from level</span>
      <input inputMode="numeric" value={a} placeholder="1" onChange={(e) => onChange(makeLevel(e.target.value, b))} aria-label="From level" />
      <span>to</span>
      <input inputMode="numeric" value={b} placeholder="end" onChange={(e) => onChange(makeLevel(a, e.target.value))} aria-label="To level" />
    </span>
  );
}

/* ---- the cutting bench: browse every skill gem, cut one into the build --- */

function GemBench({ db, onCut, owned }: { db: GemDb; onCut: (g: ActiveGem) => void; owned: Set<string> }) {
  const [attr, setAttr] = useState<Attr | "all">("all");
  const [type, setType] = useState<string>("all");
  const [q, setQ] = useState("");
  const [pick, setPick] = useState<ActiveGem | null>(null);
  const types = useMemo(() => {
    const c = new Map<string, number>();
    db.actives.forEach((g) => c.set(g.type, (c.get(g.type) ?? 0) + 1));
    return [...c.entries()].sort((a, b) => b[1] - a[1]).map(([t]) => t);
  }, [db]);
  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    return db.actives.filter(
      (g) =>
        (attr === "all" || g.attr === attr) &&
        (type === "all" || g.type === type) &&
        (!s || g.name.toLowerCase().includes(s) || g.tags.some((t) => t.toLowerCase().includes(s)) || g.desc.toLowerCase().includes(s))
    );
  }, [db, attr, type, q]);
  const shown = pick ?? list[0] ?? null;

  return (
    <div className="bench">
      <div className="bench__browse">
        <div className="bench__filters">
          <div className="seg seg--tight" role="radiogroup" aria-label="Attribute">
            {ATTRS.map((a) => (
              <button
                key={a}
                role="radio"
                aria-checked={attr === a}
                className={"seg__opt" + (attr === a ? " is-on" : "") + (a !== "all" ? ` seg__opt--${a}` : "")}
                onClick={() => setAttr(a)}
              >
                {ATTR_SHORT[a]}
              </button>
            ))}
          </div>
          <div className="find__field bench__search">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
              <circle cx="11" cy="11" r="7" />
              <line x1="21" y1="21" x2="16.65" y2="16.65" />
            </svg>
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a skill, tag or effect" aria-label="Find a skill gem" spellCheck={false} />
          </div>
        </div>
        <div className="chips" role="radiogroup" aria-label="Skill type">
          {["all", ...types].map((t) => (
            <button key={t} role="radio" aria-checked={type === t} className={"chip" + (type === t ? " is-on" : "")} onClick={() => setType(t)}>
              {t === "all" ? "Every type" : t}
            </button>
          ))}
        </div>
        <div className="bench__grid" role="listbox" aria-label="Skill gems">
          {list.map((g, i) => (
            <Fragment key={g.name}>
            {(i === 0 || list[i - 1].tier !== g.tier) && (
              <h3 className="bench__tier">{g.tier > 0 ? `Tier ${g.tier}` : "Skills without a listed tier"}</h3>
            )}
            <button
              role="option"
              aria-selected={shown?.name === g.name}
              className={"gem-tile" + (shown?.name === g.name ? " is-on" : "") + (owned.has(g.name) ? " is-owned" : "")}
              onClick={() => setPick(g)}
              onDoubleClick={() => onCut(g)}
            >
              <GemIcon db={db} icon={g.icon} attr={g.attr} size={52} />
              <span className="gem-tile__name">{g.name}</span>
            </button>
            </Fragment>
          ))}
          {list.length === 0 && <p className="pane__hint">No skill gem matches. Clear the search or pick another type.</p>}
        </div>
      </div>

      <aside className="bench__detail" aria-live="polite">
        {shown ? (
          <>
            <div className={`gem-hero gem-hero--${shown.attr}`}>
              <GemIcon db={db} icon={shown.icon} attr={shown.attr} size={112} />
            </div>
            <h2 className="gem-detail__name">{shown.name}</h2>
            <p className="gem-detail__kind">
              {shown.type} {ATTR_LABEL[shown.attr].toLowerCase()} gem{shown.tier > 0 ? `, tier ${shown.tier}` : ""}
            </p>
            {shown.tags.length > 0 && <p className="gem-detail__tags">{shown.tags.join(", ")}</p>}
            <p className="gem-detail__desc">{shown.desc}</p>
            {shown.weapon && <p className="gem-detail__req">Needs {shown.weapon.toLowerCase()}</p>}
            <button className="btn btn--primary gem-detail__cut" onClick={() => onCut(shown)}>
              {owned.has(shown.name) ? `Cut another ${shown.name}` : `Cut ${shown.name}`}
            </button>
          </>
        ) : (
          <p className="pane__hint">Pick a skill gem to read what it does.</p>
        )}
      </aside>
    </div>
  );
}

/* ---- a cut gem on the bench: five support sockets ------------------------ */

function SocketBench({
  db,
  skill,
  gem,
  usedElsewhere,
  onChange,
  onRemove,
}: {
  db: GemDb;
  skill: BuildSkill;
  gem: ActiveGem;
  usedElsewhere: Map<string, string>;
  onChange: (s: BuildSkill) => void;
  onRemove: () => void;
}) {
  const supports = skill.supports ?? [];
  const [socket, setSocket] = useState<number>(Math.min(supports.length, SOCKETS - 1));
  const [q, setQ] = useState("");
  const [showAll, setShowAll] = useState(false);
  const current = supports[socket];
  const inThisGem = new Set(supports.map((s) => s.id.toLowerCase()));
  // A skill takes one support from each family, wherever the socket is.
  const familiesHere = new Map<string, string>();
  supports.forEach((s, i) => {
    const f = db.supportByName.get(s.id.toLowerCase())?.family;
    if (f && i !== socket) familiesHere.set(f, s.id);
  });

  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    return db.supports
      .map((sup) => ({ sup, ok: gem.types.length === 0 || canSupport(sup, gem) }))
      .filter(({ sup, ok }) => (showAll || ok) && (!s || sup.name.toLowerCase().includes(s) || sup.desc.toLowerCase().includes(s)));
  }, [db, gem, q, showAll]);

  const setSupport = (i: number, sup: BuildSupport | null) => {
    const next = [...supports];
    if (sup) next[i] = sup;
    else next.splice(i, 1);
    onChange({ ...skill, supports: next.filter((x) => x && x.id) });
  };
  const place = (sup: SupportGem) => {
    const i = Math.min(socket, supports.length);
    setSupport(i, { id: sup.name, level_interval: supports[i]?.level_interval });
    setSocket(Math.min(i + 1, SOCKETS - 1));
  };

  return (
    <div className="bench">
      <div className="bench__browse socketing">
        <div className="socketing__gem">
          <div className={`gem-hero gem-hero--${gem.attr}`}>
            <GemIcon db={db} icon={gem.icon} attr={gem.attr} size={96} />
          </div>
          <div className="socketing__title">
            <h2 className="gem-detail__name">{gem.name}</h2>
            <p className="gem-detail__kind">{gem.type ? `${gem.type}, ${gem.tags.join(", ")}` : "Not found in the gem list, kept as typed"}</p>
            {gem.desc && <p className="gem-detail__desc gem-detail__desc--clamp">{gem.desc}</p>}
          </div>
        </div>

        <div className="sockets" role="radiogroup" aria-label="Support sockets">
          {Array.from({ length: SOCKETS }, (_, i) => {
            const s = supports[i];
            const sg = s ? db.supportByName.get(s.id.toLowerCase()) : undefined;
            const reachable = i <= supports.length;
            return (
              <button
                key={i}
                role="radio"
                aria-checked={socket === i}
                disabled={!reachable}
                className={"socket" + (socket === i ? " is-on" : "") + (s ? " is-filled" : "")}
                onClick={() => setSocket(i)}
                title={s ? s.id : reachable ? "Empty socket" : "Fill the sockets in order"}
              >
                <span className="socket__ring">{s && <SupportStone attr={sg?.attr ?? "none"} size={34} />}</span>
                <span className="socket__name">{s ? s.id : "Empty"}</span>
              </button>
            );
          })}
        </div>

        <div className="socketing__detail">
          {current ? (
            <>
              <h3 className="pane__heading">{current.id}</h3>
              <p className="gem-detail__desc">{db.supportByName.get(current.id.toLowerCase())?.desc ?? "Not found in the support list, kept as typed."}</p>
              <LevelRange value={current.level_interval} onChange={(v) => setSupport(socket, { ...current, level_interval: v })} />
              <MarkupEditor
                value={current.additional_text ?? ""}
                onChange={(v) => setSupport(socket, { ...current, additional_text: v })}
                placeholder="Note on this support, shown in game"
                rows={1}
              />
              <button className="btn btn--quiet btn--small" onClick={() => setSupport(socket, null)}>
                Take out {current.id}
              </button>
            </>
          ) : (
            <p className="pane__hint">Choose a support on the right to put in this socket.</p>
          )}
          <h3 className="pane__heading">This skill</h3>
          <LevelRange value={skill.level_interval} onChange={(v) => onChange({ ...skill, level_interval: v })} />
          <MarkupEditor
            value={skill.additional_text ?? ""}
            onChange={(v) => onChange({ ...skill, additional_text: v })}
            placeholder="Note on this skill, shown in game"
            rows={2}
          />
          <button className="btn btn--quiet btn--small" onClick={onRemove}>
            Remove {gem.name} from the build
          </button>
        </div>
      </div>

      <aside className="bench__detail supports-pick">
        <h3 className="pane__heading">Supports for socket {socket + 1}</h3>
        <div className="find__field">
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a support" aria-label="Find a support gem" spellCheck={false} />
        </div>
        <label className="check">
          <input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} />
          Also show supports that can't support {gem.name}
        </label>
        <div className="supports-pick__list" role="listbox" aria-label="Support gems">
          {list.map(({ sup, ok }) => {
            const here = inThisGem.has(sup.name.toLowerCase());
            const sibling = !here ? familiesHere.get(sup.family) : undefined;
            const blocked = here || !!sibling;
            const elsewhere = usedElsewhere.get(sup.name.toLowerCase());
            return (
              <button
                key={sup.name}
                role="option"
                aria-selected={current?.id === sup.name}
                className={"support-row" + (ok ? "" : " is-incompatible") + (blocked ? " is-here" : "")}
                onClick={() => !blocked && place(sup)}
                disabled={blocked}
              >
                <SupportStone attr={sup.attr} size={26} />
                <span className="support-row__body">
                  <span className="support-row__name">
                    {sup.name}
                    {here && <span className="support-row__flag">In this gem</span>}
                    {sibling && <span className="support-row__flag">{sibling} is already socketed</span>}
                    {!blocked && elsewhere && <span className="support-row__flag">Used on {elsewhere}</span>}
                    {!ok && <span className="support-row__flag is-bad">Can't support this skill</span>}
                  </span>
                  <span className="support-row__desc">{sup.desc}</span>
                </span>
              </button>
            );
          })}
        </div>
      </aside>
    </div>
  );
}

/* ---- stage --------------------------------------------------------------- */

function SkillsStage({ skills, setSkills }: Props) {
  const db = useGemDb();
  const [sel, setSel] = useState<number | null>(skills.length ? 0 : null);
  const owned = useMemo(() => new Set(skills.map((s) => s.id)), [skills]);

  if (db === undefined) return <div className="stage stage--skills"><p className="stage__loading">Loading skill gems…</p></div>;

  const resolve = (name: string) => (db?.activeByName.get(name.toLowerCase()) ?? unknownActive(name));
  const cut = (g: ActiveGem) => {
    setSkills([...skills, { id: g.name, supports: [] }]);
    setSel(skills.length);
  };
  const selected = sel != null ? skills[sel] : null;
  const usedElsewhere = new Map<string, string>();
  skills.forEach((s, i) => {
    if (i === sel) return;
    (s.supports ?? []).forEach((x) => usedElsewhere.set(x.id.toLowerCase(), s.id));
  });

  return (
    <div className="stage stage--skills">
      <nav className="gem-rail" aria-label="Your skill gems">
        <h2 className="gem-rail__title">Your skill gems</h2>
        {skills.length === 0 && <p className="pane__hint">Cut your first skill gem from the bench. Your main skill usually comes first.</p>}
        <ol className="gem-rail__list">
          {skills.map((s, i) => {
            const g = resolve(s.id);
            return (
              <li key={i}>
                <button className={"gem-card" + (sel === i ? " is-on" : "")} onClick={() => setSel(i)}>
                  {db ? <GemIcon db={db} icon={g.icon} attr={g.attr} size={44} /> : <span className="gem-icon" />}
                  <span className="gem-card__body">
                    <span className="gem-card__name">{s.id || "Unnamed gem"}</span>
                    <span className="gem-card__sockets" aria-label={`${(s.supports ?? []).length} of ${SOCKETS} supports`}>
                      {Array.from({ length: SOCKETS }, (_, k) => {
                        const sup = s.supports?.[k];
                        const sg = sup && db ? db.supportByName.get(sup.id.toLowerCase()) : undefined;
                        return sup ? <SupportStone key={k} attr={sg?.attr ?? "none"} size={16} /> : <span key={k} className="mini-socket" />;
                      })}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
        <button className={"btn" + (sel == null ? " btn--primary" : "")} onClick={() => setSel(null)}>
          Cut a new skill gem
        </button>
      </nav>

      {!db ? (
        <p className="stage__loading">The gem list didn't load. Reload the page to try again.</p>
      ) : selected ? (
        <SocketBench
          key={sel}
          db={db}
          skill={selected}
          gem={resolve(selected.id)}
          usedElsewhere={usedElsewhere}
          onChange={(s) => setSkills(skills.map((x, i) => (i === sel ? s : x)))}
          onRemove={() => {
            setSkills(skills.filter((_, i) => i !== sel));
            setSel(skills.length > 1 ? 0 : null);
          }}
        />
      ) : (
        <GemBench db={db} onCut={cut} owned={owned} />
      )}
    </div>
  );
}

export default memo(SkillsStage);

import { memo, useMemo, useState } from "react";
import type { AttrPick } from "../../lib/shareLink";
import { computeStats, fmtR, levelForPoints, type R, type StatInput, type StatSettings, type StatSheet } from "../../lib/stats";
import { useGemDb, useItemDb } from "../../lib/gemDb";
import { matchQuery, parseQuery, QUERY_HELP } from "../../lib/query";

interface Props {
  sheet: StatSheet;
  settings: StatSettings;
  setSettings: (s: StatSettings) => void;
  pointsSpent: number;
  hasClass: boolean;
  attrPicks: Map<string, AttrPick>;
  setAttrPicks: (m: Map<string, AttrPick>) => void;
  weaponSets: readonly (1 | 2 | 3)[];
}

type OuterProps = Omit<StatInput, "itemDb" | "gemDb" | "settings"> & {
  settings: StatSettings;
  weaponSets: readonly (1 | 2 | 3)[];
  setSettings: (s: StatSettings) => void;
  setAttrPicks: (m: Map<string, AttrPick>) => void;
};

/** Loads the gem and item lists (once), sums the build, and shows the sheet. */
function StatsStageOuter(p: OuterProps) {
  const itemDb = useItemDb();
  const gemDb = useGemDb();
  const { tree, cls, overrides, alloc, ascAlloc, ascTags, granted, attrPicks, inventory, skills, pointsSpent } = p;
  // Set III only exists with Master at Arms' Manifold Master.
  const settings = p.weaponSets.includes(p.settings.weaponSet) ? p.settings : { ...p.settings, weaponSet: 1 as const };
  const sheet = useMemo(
    () => computeStats({ tree, cls, overrides, alloc, ascAlloc, ascTags, granted, attrPicks, inventory, skills, itemDb, gemDb, settings, pointsSpent }),
    [tree, cls, overrides, alloc, ascAlloc, ascTags, granted, attrPicks, inventory, skills, itemDb, gemDb, settings, pointsSpent]
  );
  return (
    <StatsStage
      sheet={sheet}
      settings={settings}
      setSettings={p.setSettings}
      pointsSpent={pointsSpent}
      hasClass={cls != null}
      attrPicks={attrPicks}
      setAttrPicks={p.setAttrPicks}
      weaponSets={p.weaponSets}
    />
  );
}

const ELEMENTS = [
  { k: "fire", label: "Fire" },
  { k: "cold", label: "Cold" },
  { k: "lightning", label: "Lightning" },
  { k: "chaos", label: "Chaos" },
] as const;

function Num({ v, suffix = "" }: { v: R; suffix?: string }) {
  return (
    <>
      {fmtR(v)}
      {suffix}
    </>
  );
}

function Pool({ label, v, tone }: { label: string; v: R; tone: string }) {
  return (
    <div className={`pool pool--${tone}`}>
      <span className="pool__v">
        <Num v={v} />
      </span>
      <span className="pool__l">{label}</span>
    </div>
  );
}

function ResBar({ label, k, v, max }: { label: string; k: string; v: R; max: R }) {
  const shown = Math.min(v[0], max[0]);
  const capped = v[0] >= max[0];
  const pct = (x: number) => `${Math.max(0, Math.min(100, x))}%`;
  return (
    <div className={`res res--${k}` + (capped ? " is-capped" : v[0] < 0 ? " is-neg" : "")}>
      <div className="res__row">
        <span className="res__label">{label}</span>
        <span className="res__val">
          {fmtR([shown, Math.min(v[1], max[1])])}%
          <span className="res__max"> / {fmtR(max)}%</span>
          {v[1] > max[0] && <span className="res__over"> ({fmtR(v)}% before cap)</span>}
        </span>
      </div>
      <div className="res__track" aria-hidden>
        <div className="res__fill" style={{ width: pct(shown) }} />
        {v[1] > v[0] && <div className="res__range" style={{ left: pct(shown), width: pct(Math.min(v[1], max[1]) - shown) }} />}
      </div>
    </div>
  );
}

function StatsStage({ sheet, settings: st, setSettings, pointsSpent, hasClass, attrPicks, setAttrPicks, weaponSets }: Props) {
  const [q, setQ] = useState("");
  const set = (p: Partial<StatSettings>) => setSettings({ ...st, ...p });

  const groups = useMemo(() => {
    const query = parseQuery(q);
    return sheet.groups
      .map((g) => ({ ...g, mods: g.mods.filter((m) => matchQuery(query, m.text.toLowerCase())) }))
      .filter((g) => g.mods.length);
  }, [sheet.groups, q]);
  const effects = useMemo(() => {
    const query = parseQuery(q);
    return sheet.effects.filter((m) => matchQuery(query, m.text.toLowerCase()));
  }, [sheet.effects, q]);

  const failing = sheet.checks.filter((c) => c.short.length);

  // Pick Str/Dex/Int for the still-unpicked "+5 to any Attribute" passives so
  // every gem and item requirement is met where possible. Picks made on the
  // tree are kept; leftovers stay unpicked.
  const autoAssign = () => {
    const each = sheet.anyAttr.each || 5;
    const have = [sheet.attrs.str[0], sheet.attrs.dex[0], sheet.attrs.int[0]];
    const need = [0, 1, 2].map((i) => Math.max(0, ...sheet.checks.map((c) => c.need[i])));
    const keys = [...sheet.anyAttr.unpicked];
    const next = new Map(attrPicks);
    for (const i of [0, 1, 2].sort((a, b) => need[b] - have[b] - (need[a] - have[a]))) {
      let n = Math.max(0, Math.ceil((need[i] - have[i]) / each));
      while (n-- > 0 && keys.length) next.set(keys.shift()!, i as AttrPick);
    }
    setAttrPicks(next);
  };
  const clearPicks = () => setAttrPicks(new Map());

  const { str, dex, int } = sheet.attrs;
  const empty = sheet.counts.passives + sheet.counts.asc + sheet.counts.items === 0;

  return (
    <div className="stage stage--stats">
      <section className="sheet" aria-label="Character sheet">
        <div className="sheet__controls">
          <label className="inline-field">
            <span>Level</span>
            <input
              inputMode="numeric"
              value={st.level ?? ""}
              placeholder={String(levelForPoints(pointsSpent))}
              onChange={(e) => {
                const n = parseInt(e.target.value, 10);
                set({ level: isNaN(n) ? null : Math.max(1, Math.min(100, n)) });
              }}
              aria-label="Character level"
            />
          </label>
          <div className="seg seg--tight" role="radiogroup" aria-label="Weapon set">
            {weaponSets.map((n) => (
              <button key={n} role="radio" aria-checked={st.weaponSet === n} className={"seg__opt seg__opt--" + n + (st.weaponSet === n ? " is-on" : "")} onClick={() => set({ weaponSet: n })}>
                Weapon set {["", "I", "II", "III"][n]}
              </button>
            ))}
          </div>
        </div>
        {st.level == null && <p className="pane__hint sheet__lvlhint">Level {sheet.level} is what {pointsSpent} passive points need. Type a level to plan for another.</p>}
        {!hasClass && <p className="pane__callout">Pick a class to get its starting attributes.</p>}
        {empty && hasClass && <p className="pane__hint">Allocate passives or pick gear and the totals fill in here.</p>}

        <div className="pools">
          <Pool label="Life" v={sheet.life} tone="life" />
          <Pool label="Energy shield" v={sheet.es} tone="es" />
          <Pool label="Mana" v={sheet.mana} tone="mana" />
          <Pool label="Spirit" v={sheet.spirit} tone="spirit" />
        </div>

        <h3 className="pane__heading">Attributes</h3>
        <div className="attrs">
          <div className="attr attr--str">
            <span className="attr__v"><Num v={str} /></span>
            <span className="attr__l">Strength</span>
          </div>
          <div className="attr attr--dex">
            <span className="attr__v"><Num v={dex} /></span>
            <span className="attr__l">Dexterity</span>
          </div>
          <div className="attr attr--int">
            <span className="attr__v"><Num v={int} /></span>
            <span className="attr__l">Intelligence</span>
          </div>
        </div>
        {sheet.anyAttr.nodes > 0 && (
          <div className="anyattr">
            <p className="pane__hint">
              {sheet.anyAttr.nodes} “+{sheet.anyAttr.each} to any Attribute” passive{sheet.anyAttr.nodes === 1 ? "" : "s"}:{" "}
              <span className="anyattr__n anyattr__n--str">{sheet.anyAttr.picked[0]} Str</span>,{" "}
              <span className="anyattr__n anyattr__n--dex">{sheet.anyAttr.picked[1]} Dex</span>,{" "}
              <span className="anyattr__n anyattr__n--int">{sheet.anyAttr.picked[2]} Int</span>
              {sheet.anyAttr.unpicked.length > 0 && <>, {sheet.anyAttr.unpicked.length} not picked</>}. On the passive tree, hold 1, 2 or 3 while clicking one to pick Str, Dex or Int.
            </p>
            <div className="anyattr__row">
              {sheet.checks.length > 0 && sheet.anyAttr.unpicked.length > 0 && (
                <button className="btn btn--quiet btn--small" onClick={autoAssign}>
                  Pick the rest to meet requirements
                </button>
              )}
              {attrPicks.size > 0 && (
                <button className="btn btn--quiet btn--small" onClick={clearPicks}>
                  Clear picks
                </button>
              )}
            </div>
          </div>
        )}

        <h3 className="pane__heading">Resistances</h3>
        <div className="resists">
          {ELEMENTS.map(({ k, label }) => (
            <ResBar key={k} k={k} label={label} v={sheet.res[k]} max={sheet.maxRes[k]} />
          ))}
        </div>
        <label className="inline-field">
          <span>Resistance penalty</span>
          <input inputMode="numeric" value={st.resPenalty} onChange={(e) => set({ resPenalty: Math.min(0, parseInt(e.target.value || "0", 10) || 0) })} aria-label="Resistance penalty" />
          <span className="pane__note">0 while levelling, lower it for later acts</span>
        </label>

        <h3 className="pane__heading">Defences and more</h3>
        <dl className="kv">
          <dt>Armour</dt>
          <dd><Num v={sheet.armour} /></dd>
          <dt>Evasion rating</dt>
          <dd><Num v={sheet.evasion} /></dd>
          <dt>Block chance</dt>
          <dd><Num v={sheet.block} suffix="%" /></dd>
          <dt>Accuracy</dt>
          <dd><Num v={sheet.accuracy} /></dd>
          <dt>Movement speed</dt>
          <dd>{sheet.moveSpeed[1] ? <><Num v={sheet.moveSpeed} suffix="%" /> increased</> : "base"}</dd>
        </dl>
        <label className="inline-field">
          <span>Spirit from quests</span>
          <input inputMode="numeric" value={st.questSpirit} onChange={(e) => set({ questSpirit: Math.max(0, parseInt(e.target.value || "0", 10) || 0) })} aria-label="Spirit from quests" />
        </label>
      </section>

      <section className="mods" aria-label="Requirements and modifiers">
        <h2 className="gem-detail__name">Requirements</h2>
        {sheet.checks.length === 0 ? (
          <p className="pane__hint">Add skills or gear to check their attribute requirements.</p>
        ) : (
          <>
            <p className={"pane__hint" + (failing.length ? " is-warn" : "")}>
              {failing.length
                ? `${failing.length} of ${sheet.checks.length} can't be used at level ${sheet.level} yet.`
                : `All ${sheet.checks.length} skills and items are usable at level ${sheet.level}.`}
            </p>
            <ul className="reqs">
              {sheet.checks.map((c, i) => (
                <li key={i} className={"req" + (c.short.length ? " is-short" : "")}>
                  <span className="req__name">
                    {c.label}
                    <span className="req__detail">{c.detail}</span>
                  </span>
                  <span className="req__need">
                    {c.need.map((n, j) =>
                      n > 0 ? (
                        <span key={j} className={`req__attr req__attr--${["str", "dex", "int"][j]}`}>
                          {n} {["Str", "Dex", "Int"][j]}
                        </span>
                      ) : null
                    )}
                    {c.level ? <span className="req__attr">Lv {c.level}</span> : null}
                    {c.need.every((n) => !n) && !c.level && <span className="req__attr">none</span>}
                  </span>
                  <span className="req__state">{c.short.length ? `Need ${c.short.join(", ")}` : "OK"}</span>
                </li>
              ))}
            </ul>
          </>
        )}

        <h2 className="gem-detail__name mods__title">All modifiers</h2>
        <p className="pane__hint">
          From {sheet.counts.passives} passives, {sheet.counts.asc} ascendancy nodes and {sheet.counts.items} items. Identical lines are added up; conditions such as “while on low life” are counted as always on.
        </p>
        <div className="find__field">
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter, e.g. fire || cold" aria-label="Filter modifiers" title={QUERY_HELP} spellCheck={false} />
        </div>
        {groups.map((g) => (
          <div key={g.title} className="modgroup">
            <h3 className="pane__heading">{g.title}</h3>
            <ul className="modlist">
              {g.mods.map((m) => (
                <li key={m.key} title={sourcesTitle(m.sources)}>
                  <span>{m.text}</span>
                  <span className="modlist__n">{m.sources.length > 1 ? `×${m.sources.length}` : ""}</span>
                </li>
              ))}
            </ul>
          </div>
        ))}
        {effects.length > 0 && (
          <div className="modgroup">
            <h3 className="pane__heading">Special effects</h3>
            <ul className="modlist modlist--effects">
              {effects.map((m) => (
                <li key={m.key} title={sourcesTitle(m.sources)}>
                  <span>{m.text}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
        {groups.length === 0 && effects.length === 0 && <p className="pane__hint">{q ? "No modifier matches." : "Nothing allocated yet."}</p>}
      </section>
    </div>
  );
}

function sourcesTitle(src: string[]): string {
  const counts = new Map<string, number>();
  for (const s of src) counts.set(s, (counts.get(s) ?? 0) + 1);
  return "From: " + [...counts].map(([s, n]) => (n > 1 ? `${s} ×${n}` : s)).join(", ");
}

export default memo(StatsStageOuter);

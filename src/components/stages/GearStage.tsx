import { memo, useMemo, useState } from "react";
import { levelParts, makeLevel, type BuildInventorySlot } from "../../lib/buildFile";
import { useItemDb, type UniqueItem } from "../../lib/gemDb";
import { SlotGlyph } from "../gems/GemArt";
import MarkupEditor from "../MarkupEditor";
import { matchQuery, parseQuery, QUERY_HELP } from "../../lib/query";

interface Props {
  inventory: BuildInventorySlot[];
  setInventory: (inv: BuildInventorySlot[]) => void;
  selectedAsc: string | null;
  weaponSets: readonly (1 | 2 | 3)[]; // a third set with Master at Arms
}

interface Slot {
  id: string; // .build inventory_id
  label: string;
  family: string; // which uniques fit
  area: string; // grid-area on the paper doll
}

// inventory_id values per the .build format (best-effort PoE2 slot ids).
// Weapon slots per set: Weapon1 (set I), Weapon1Swap (set II), Weapon1Swap2 (set III).
const SET_SUFFIX = ["", "", "Swap", "Swap2"];
const SET_NAME = ["", "I", "II", "III"];
const SLOTS = (set: 1 | 2 | 3, thirdRing: boolean): Slot[] => [
  { id: "Weapon1" + SET_SUFFIX[set], label: set === 1 ? "Weapon" : `Weapon, set ${SET_NAME[set]}`, family: "weapon", area: "wpn" },
  { id: "Weapon2" + SET_SUFFIX[set], label: set === 1 ? "Off-hand" : `Off-hand, set ${SET_NAME[set]}`, family: "offhand", area: "off" },
  { id: "Helmet", label: "Helmet", family: "helmet", area: "helm" },
  { id: "BodyArmour", label: "Body armour", family: "body", area: "body" },
  { id: "Gloves", label: "Gloves", family: "gloves", area: "glov" },
  { id: "Boots", label: "Boots", family: "boots", area: "boot" },
  { id: "Amulet", label: "Amulet", family: "amulet", area: "amu" },
  { id: "Ring1", label: "Left ring", family: "ring", area: "ring1" },
  { id: "Ring2", label: "Right ring", family: "ring", area: "ring2" },
  ...(thirdRing ? [{ id: "Ring3", label: "Third ring", family: "ring", area: "ring3" }] : []),
  { id: "Belt", label: "Belt", family: "belt", area: "belt" },
];

function ItemPlate({ item }: { item: UniqueItem }) {
  return (
    <div className="item-plate">
      <div className="item-plate__head">
        <span className="item-plate__name">{item.name}</span>
        <span className="item-plate__base">{item.base}</span>
      </div>
      {item.req && <div className="item-plate__req">{item.req}</div>}
      <ul className="item-plate__mods">
        {item.mods.map((m, i) => (
          <li key={i}>{m}</li>
        ))}
      </ul>
    </div>
  );
}

function GearStage({ inventory, setInventory, selectedAsc, weaponSets }: Props) {
  const db = useItemDb();
  const [setPick, setSet] = useState<1 | 2 | 3>(1);
  const set = weaponSets.includes(setPick) ? setPick : 1;
  const slots = SLOTS(set, selectedAsc === "Huntress3"); // Ritualist wears a third ring
  const [slotId, setSlotId] = useState<string>("Weapon1");
  const slot = slots.find((s) => s.id === slotId) ?? slots[0];
  const [q, setQ] = useState("");

  const byId: Record<string, BuildInventorySlot> = {};
  for (const s of inventory) byId[s.inventory_id] = s;
  const cur = byId[slot.id];
  const curItem = cur?.unique ? db?.byName.get(cur.unique.toLowerCase()) : undefined;

  const update = (id: string, p: Partial<BuildInventorySlot>) => {
    const merged: BuildInventorySlot = { ...(byId[id] ?? { inventory_id: id }), ...p };
    const next = inventory.filter((s) => s.inventory_id !== id);
    if (merged.unique?.trim() || merged.hint?.trim() || merged.level_interval != null) next.push(merged);
    setInventory(next);
  };

  const list = useMemo(() => {
    if (!db) return [];
    const query = parseQuery(q);
    // An off-hand can also hold a one-handed weapon, so list those after.
    const fits = (u: UniqueItem) => u.slot === slot.family || (slot.family === "offhand" && u.slot === "weapon");
    return db.uniques
      .filter((u) => fits(u) && matchQuery(query, `${u.name} ${u.base} ${u.mods.join(" ")}`.toLowerCase()))
      .sort((a, b) => Number(b.slot === slot.family) - Number(a.slot === slot.family));
  }, [db, slot.family, q]);

  const [a, b] = levelParts(cur?.level_interval);

  return (
    <div className="stage stage--gear">
      <section className="doll-wrap" aria-label="Equipment">
        <div className="doll__sets seg seg--tight" role="radiogroup" aria-label="Weapon set">
          {weaponSets.map((n) => (
            <button
              key={n}
              role="radio"
              aria-checked={set === n}
              className={"seg__opt seg__opt--" + n + (set === n ? " is-on" : "")}
              onClick={() => {
                setSet(n);
                if (slot.family === "weapon" || slot.family === "offhand") setSlotId(SLOTS(n, false)[slot.family === "weapon" ? 0 : 1].id);
              }}
            >
              Weapon set {SET_NAME[n]}
            </button>
          ))}
        </div>
        <div className="doll">
          {slots.map((s) => {
            const it = byId[s.id];
            const name = it?.unique?.trim();
            const planned = !name && it?.hint?.trim();
            return (
              <button
                key={s.id}
                className={"doll__slot" + (slotId === s.id ? " is-on" : "") + (name ? " is-unique" : planned ? " is-planned" : "")}
                style={{ gridArea: s.area }}
                onClick={() => {
                  setSlotId(s.id);
                  setQ("");
                }}
                aria-label={`${s.label}: ${name || (planned ? "planned item" : "empty")}`}
              >
                <SlotGlyph slot={s.family} size={s.family === "ring" || s.family === "amulet" ? 26 : 40} />
                <span className="doll__label">{name || (planned ? "Planned" : s.label)}</span>
              </button>
            );
          })}
        </div>
        <p className="pane__hint doll__hint">Pick a slot, then a unique, or describe the rare you're after.</p>
      </section>

      <section className="gear-pick" aria-label={slot.label}>
        <h2 className="gem-detail__name">{slot.label}</h2>
        {curItem ? (
          <ItemPlate item={curItem} />
        ) : cur?.unique ? (
          <p className="pane__hint">“{cur.unique}” isn't in the unique list, so it's kept as typed.</p>
        ) : null}
        {cur?.unique && (
          <button className="btn btn--quiet btn--small" onClick={() => update(slot.id, { unique: "" })}>
            Clear {cur.unique}
          </button>
        )}
        <label className="field">
          <span className="field__label">{cur?.unique ? "Note for this item" : "Planned rare or crafting target"}</span>
          <MarkupEditor
            value={cur?.hint ?? ""}
            onChange={(v) => update(slot.id, { hint: v })}
            placeholder={cur?.unique ? "Why this item, what to swap it for" : "For example: life, resistances, +2 to spell skills"}
            rows={2}
          />
        </label>
        <span className="lvl-range">
          <span>Wear from level</span>
          <input inputMode="numeric" value={a} placeholder="1" onChange={(e) => update(slot.id, { level_interval: makeLevel(e.target.value, b) })} aria-label="From level" />
          <span>to</span>
          <input inputMode="numeric" value={b} placeholder="end" onChange={(e) => update(slot.id, { level_interval: makeLevel(a, e.target.value) })} aria-label="To level" />
        </span>

        <h3 className="pane__heading">Uniques for this slot</h3>
        <div className="find__field">
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find by name, base or mod, e.g. life & !mana" aria-label="Find a unique" title={QUERY_HELP} spellCheck={false} />
        </div>
        <div className="uniq-list" role="listbox" aria-label="Unique items">
          {db === undefined && <p className="pane__hint">Loading uniques…</p>}
          {db === null && <p className="pane__hint">The unique list didn't load. You can still type a plan above.</p>}
          {list.map((u) => (
            <button
              key={u.name}
              role="option"
              aria-selected={cur?.unique === u.name}
              className={"uniq-row" + (cur?.unique === u.name ? " is-on" : "")}
              onClick={() => update(slot.id, { unique: u.name })}
            >
              <span className="uniq-row__head">
                <span className="uniq-row__name">{u.name}</span>
                <span className="uniq-row__base">{u.base}</span>
              </span>
              <span className="uniq-row__mods">{u.mods.slice(0, 3).join(". ")}</span>
            </button>
          ))}
          {db && list.length === 0 && <p className="pane__hint">No unique matches. Try a mod word like “life” or “cold”.</p>}
        </div>
      </section>
    </div>
  );
}

export default memo(GearStage);

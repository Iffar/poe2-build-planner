// Skill gems, supports and uniques for the Skills and Gear workshops.
// Built at dev/build time by scripts/prepare-gems.mjs from Path of Building
// (PoE2)'s data, served same-origin, and fetched once on first use.
import { useEffect, useState } from "react";

export type Attr = "str" | "dex" | "int" | "none";

export interface ActiveGem {
  name: string;
  attr: Attr;
  type: string; // Attack, Spell, Minion, Buff, Warcry…
  tags: string[];
  desc: string;
  kind: "skill" | "spirit"; // cut from an Uncut Skill Gem or an Uncut Spirit Gem
  spirit: number; // spirit reserved at gem level 1, 0 = none or unknown
  tier: number; // 0 = not listed
  weapon: string;
  tables: string[]; // gem cutting tables it is cut at (Bow, Mace, Elemental…); [] = not cut
  types: string[]; // PoB skill types, for support compatibility
  icon: number; // index into gem-icons.png, -1 = none
  reqW?: [number, number, number]; // str/dex/int requirement weights, 0-100
  levelReq?: number[]; // character level needed per gem level (index 0 = level 1)
}

export interface SupportGem {
  name: string;
  attr: Attr;
  tags: string[];
  desc: string;
  tables: string[];
  family: string; // one support per family per skill (e.g. "Ambrosia", "Ambrosia II")
  require: string[]; // RPN type expression (SkillType.AND/OR/NOT tokens)
  exclude: string[];
}

export interface UniqueItem {
  name: string;
  base: string;
  slot: string; // weapon, offhand, helmet, body, gloves, boots, belt, amulet, ring, flask, jewel
  kind: string; // finer family: sword, bow, shield, focus…
  mods: string[];
  req: string;
  // From the item's base type: defences before local mods, block, spirit,
  // and [level, str, dex, int] requirements.
  stats?: { ar?: number; ev?: number; es?: number; block?: number; spirit?: number; req?: [number, number, number, number] };
}

export interface GemDb {
  iconSize: number;
  iconCols: number;
  actives: ActiveGem[];
  supports: SupportGem[];
  activeByName: Map<string, ActiveGem>;
  supportByName: Map<string, SupportGem>;
}

export interface ItemDb {
  uniques: UniqueItem[];
  byName: Map<string, UniqueItem>;
}

const base = () => import.meta.env.BASE_URL;
const v = `?v=${__BUILD_ID__}`;
export const gemIconUrl = () => `${base()}assets/gem-icons.png${v}`;

// Fill fields older data files lack, so a stale cached gems.json can't
// empty the bench or crash it.
const fixActive = (g: Partial<ActiveGem> & { name: string }): ActiveGem => {
  const tags = g.tags ?? [];
  const tier = g.tier ?? 0;
  return {
    attr: "none",
    type: "",
    desc: "",
    weapon: "",
    types: [],
    icon: -1,
    spirit: 0,
    ...g,
    tags,
    tier,
    tables: g.tables ?? [],
    kind: g.kind ?? ((tier > 0 ? tier % 2 === 0 : tags.includes("Persistent")) ? "spirit" : "skill"),
  };
};
const fixSupport = (g: SupportGem): SupportGem => ({ ...g, tags: g.tags ?? [], tables: g.tables ?? [], require: g.require ?? [], exclude: g.exclude ?? [] });

let gemP: Promise<GemDb | null> | null = null;
let itemP: Promise<ItemDb | null> | null = null;

function loadGems(): Promise<GemDb | null> {
  gemP ??= fetch(`${base()}data/gems.json${v}`)
    .then((r) => (r.ok ? r.json() : null))
    .then((j): GemDb | null => {
      if (!j) return null;
      const actives: ActiveGem[] = j.actives.map(fixActive);
      const supports: SupportGem[] = j.supports.map(fixSupport);
      return {
        iconSize: j.iconSize,
        iconCols: j.iconCols,
        actives,
        supports,
        activeByName: new Map<string, ActiveGem>(actives.map((g) => [g.name.toLowerCase(), g])),
        supportByName: new Map<string, SupportGem>(supports.map((g) => [g.name.toLowerCase(), g])),
      };
    })
    .catch(() => null);
  return gemP!;
}

function loadItems(): Promise<ItemDb | null> {
  itemP ??= fetch(`${base()}data/uniques.json${v}`)
    .then((r) => (r.ok ? r.json() : null))
    .then((j): ItemDb | null =>
      j ? { uniques: j.uniques, byName: new Map<string, UniqueItem>(j.uniques.map((u: UniqueItem) => [u.name.toLowerCase(), u])) } : null
    )
    .catch(() => null);
  return itemP!;
}

/** undefined while loading, null if the data couldn't be loaded. */
export function useGemDb(): GemDb | null | undefined {
  const [db, setDb] = useState<GemDb | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    loadGems().then((d) => live && setDb(d));
    return () => {
      live = false;
    };
  }, []);
  return db;
}

export function useItemDb(): ItemDb | null | undefined {
  const [db, setDb] = useState<ItemDb | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    loadItems().then((d) => live && setDb(d));
    return () => {
      live = false;
    };
  }, []);
  return db;
}

// PoB's type expressions are RPN: types push "skill has it", AND/OR/NOT combine.
function typeExprMatches(expr: string[], types: Set<string>): boolean {
  const stack: boolean[] = [];
  for (const t of expr) {
    if (t === "OR" || t === "AND") {
      const b = stack.pop() ?? false;
      const a = stack.pop() ?? false;
      stack.push(t === "OR" ? a || b : a && b);
    } else if (t === "NOT") {
      stack.push(!(stack.pop() ?? false));
    } else stack.push(types.has(t));
  }
  return stack.some(Boolean);
}

/** Whether a support can go in a skill's sockets, by PoB's rules. */
export function canSupport(sup: SupportGem, skill: ActiveGem): boolean {
  const types = new Set(skill.types);
  if (sup.exclude.length && typeExprMatches(sup.exclude, types)) return false;
  return sup.require.length === 0 || typeExprMatches(sup.require, types);
}

export const ATTR_LABEL: Record<Attr, string> = {
  str: "Strength",
  dex: "Dexterity",
  int: "Intelligence",
  none: "No attribute",
};

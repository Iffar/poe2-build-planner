// Shapes mirrored from the exported data.json (only the fields we use).

export interface RawNode {
  id?: string;
  skill?: number;
  name?: string;
  icon?: string;
  isNotable?: boolean;
  isKeystone?: boolean;
  isMastery?: boolean;
  isJewelSocket?: boolean;
  isAscendancyStart?: boolean;
  isMultipleChoiceOption?: boolean;
  // 1.0: ascendancy passive that costs no point (Smith's Masterwork,
  // Sanguimancy, Sacred Unity, Master at Arms' Weapon Masteries)
  isFree?: boolean;
  // 1.0: Distilled Emotions that anoint this notable onto an amulet
  recipe?: string[];
  // 1.0: notable only obtainable through an item ("Allocates ..."), not on the tree
  isBlighted?: boolean;
  // 1.0: node only exists for an ascendancy after allocating one of `nodes`
  // (the Oracle's "The Unseen Path" reveals ~200 of these on the main tree)
  unlockConstraint?: { nodes?: number[]; ascendancy?: string };
  // 1.0: "N Passive Skill Points become Weapon Set Skill Points"
  weaponPassivePointsGranted?: number;
  passivePointsGranted?: number;
  multipleChoiceParent?: number | string;
  ascendancyId?: string;
  classStartIndex?: number[];
  stats?: string[];
  flavourText?: string[];
  group?: number | string;
  orbit?: number;
  orbitIndex?: number;
  x?: number;
  y?: number;
  in?: string[];
  out?: string[];
  edges?: number[];
  // 1.0+: arc geometry for curved outgoing links (straight links omit it)
  connections?: { to: number | string; orbit?: number; orbitX?: number; orbitY?: number }[];
  // 1.0+: ascendancy "choose one effect" notables
  isMultipleChoiceVariant?: boolean;
  variantEffects?: { effect: number; stats: string[] }[];
  grantedStrength?: number;
  grantedDexterity?: number;
  grantedIntelligence?: number;
  grantedPassivePoints?: number;
}

export interface RawGroup {
  x: number;
  y: number;
  orbits: number[];
  nodes: string[];
}

export interface RawEdge {
  from: number | string;
  to: number | string;
  orbit?: number;
  orbitX?: number;
  orbitY?: number;
}

export interface Ascendancy {
  id: string;
  name: string;
  image?: string;
  flavourText?: string;
}

export interface SkillOverride {
  id?: string;
  skill?: number;
  name: string;
  icon?: string;
  stats?: string[];
}

export interface ClassInfo {
  name: string;
  base_str: number;
  base_dex: number;
  base_int: number;
  image?: string;
  ascendancies: Ascendancy[];
  // Maps a shared start-area node id -> a skillOverrides id giving this class
  // its own variant of that node (e.g. Huntress turns a Projectile Damage
  // node into Attack Damage).
  overridePairs?: Record<string, number>;
}

export interface NodeOverride {
  name: string;
  stats: string[];
  icon?: string;
}

export interface RawData {
  tree: string;
  classes: ClassInfo[];
  groups: Record<string, RawGroup>;
  nodes: Record<string, RawNode>;
  edges?: RawEdge[]; // up to 0.5 only; 1.0 derives edges from node out/connections
  jewelSlots: (number | string)[];
  skillOverrides?: Record<string, SkillOverride | SkillOverride[]>;
  min_x: number;
  min_y: number;
  max_x: number;
  max_y: number;
}

export type NodeKind =
  | "keystone"
  | "notable"
  | "mastery"
  | "jewel"
  | "ascNotable"
  | "ascNormal"
  | "ascStart"
  | "small";

export interface TreeNode {
  key: string; // numeric skill id (dict key)
  id?: string;
  name: string;
  icon?: string;
  kind: NodeKind;
  ascendancyId?: string;
  classStartIndex?: number[];
  stats: string[];
  flavourText: string[];
  group?: number | string;
  orbit: number;
  x: number;
  y: number;
  grantedPassivePoints?: number;
  // ascendancy "pick one" sub-node: free (no point cost), mutually exclusive
  mcOption?: boolean;
  mcParent?: string;
  // 1.0+: "choose one effect" alternatives (each entry is one option's stats)
  variants?: string[][];
  // Revealed only for an ascendancy, after allocating all of `nodes` in it.
  unlock?: { ascendancy: string; nodes: string[]; label: string };
  // Main-tree capstone that can only be allocated once all of `nodes` are
  // (e.g. Master of the Arena needs both Champion notables).
  requires?: { nodes: string[]; label: string };
  // Ascendancy passive that costs no ascendancy point.
  free?: boolean;
  // Distilled Emotions that anoint this notable (amulet "Allocates ..."):
  // allocated for free, without a connection.
  recipe?: string[];
  // Only obtainable through an item, never by spending a point.
  itemOnly?: boolean;
  // Master at Arms' Weapon Mastery: free, one per weapon set, only active on it.
  weaponMastery?: boolean;
  // "N Passive Skill Points become Weapon Set Skill Points" (e.g. 6, 100):
  // raises how many passives each weapon set can hold.
  weaponPoints?: number;
  // "Gain an additional Weapon Set" (Master at Arms' Manifold Master)
  extraWeaponSet?: boolean;
}

export interface TreeEdge {
  fromKey: string;
  toKey: string;
  fx: number;
  fy: number;
  tx: number;
  ty: number;
  arc?: { cx: number; cy: number; r: number; a0: number; a1: number; ccw: boolean };
  hidden?: boolean; // spokes from an ascendancy start — not rendered
  asc?: string; // intra-ascendancy edge (for the centered-ascendancy offset)
}

// Themed art drawn behind an ascendancy's node cluster (one per ascendancy).
export interface AscBackground {
  ascId: string;
  cls: string; // lowercase class name → key into AtlasSet.backgrounds
  frame: string; // sprite-atlas frame key, e.g. "classWitch:Class0"
  cx: number; // cluster bounding-box centre (world units)
  cy: number;
}

export interface ParsedTree {
  version: string;
  nodes: Map<string, TreeNode>;
  nodeList: TreeNode[];
  edges: TreeEdge[];
  classes: ClassInfo[];
  bounds: { minX: number; minY: number; maxX: number; maxY: number };
  // per-ascendancy background art (positioned over the node cluster)
  ascBackgrounds: AscBackground[];
  // skillId of the start node for each class index
  classStart: Map<number, TreeNode>;
  // first start node per ascendancyId
  ascStart: Map<string, TreeNode>;
  // per class index: node key -> class-specific override of that node
  classOverrides: Map<number, Map<string, NodeOverride>>;
  // undirected connectivity for pathfinding (node key -> neighbour keys)
  adjacency: Map<string, string[]>;
}

export type DiffStatus = "added" | "removed" | "stats" | "renamed" | "moved";

export interface DiffEntry {
  status: DiffStatus;
  oldName?: string;
  newName?: string;
  oldStats?: string[];
  newStats?: string[];
  // present for removed nodes (taken from the previous version so we can ghost-render them)
  ghost?: { x: number; y: number; name: string; kind: NodeKind };
}

// A node present in both versions whose position changed (0.5 → 1.0).
export interface MovedEntry {
  key: string;
  name: string;
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
}

export interface VersionDiff {
  byKey: Map<string, DiffEntry>;
  removed: DiffEntry[];
  moved: MovedEntry[];
  counts: { added: number; removed: number; stats: number; renamed: number; moved: number };
}

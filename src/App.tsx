import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import { Camera } from "./lib/camera";
import { loadAtlases, type AtlasSet } from "./lib/atlas";
import { loadTree } from "./lib/treeData";
import { computeDiff, ALL_DIFF_KINDS, type DiffKind } from "./lib/diff";
import {
  buildReducer,
  initialBuild,
  ASC_BUDGET,
  SWAP_MAX,
  mainTreeRules,
  isUnlocked,
  weaponSetRules,
  mainCost,
  setCountsOf,
  ascPoints,
  previewAllocation,
  previewRemoval,
  type Tag,
} from "./lib/buildState";
import { planRoute, sequentialCost, edgeId } from "./lib/routePlan";
import type { CostInfo, HoverInfo } from "./lib/pathCost";
import RoutePlanner, { type RouteSummary } from "./components/RoutePlanner";
import type { ParsedTree, TreeNode, VersionDiff } from "./types";
import TreeCanvas, { type FocusTarget } from "./components/TreeCanvas";
import SearchPanel from "./components/SearchPanel";
import AnointPicker from "./components/AnointPicker";
import VersionPanel from "./components/VersionPanel";
import Controls from "./components/Controls";
import HoverLayer, { type HoverHandle } from "./components/HoverLayer";
import TopBar, { type StepId } from "./components/TopBar";
import Dock, { Meter } from "./components/Dock";
import SkillsStage from "./components/stages/SkillsStage";
import GearStage from "./components/stages/GearStage";
import StatsStage from "./components/stages/StatsStage";
import { defaultStatSettings, isAnyAttrNode, type StatSettings } from "./lib/stats";
import AttrChooser from "./components/AttrChooser";
import PassivesPane from "./components/PassivesPane";
import NotesPanel from "./components/NotesPanel";
import DetailsStep from "./components/steps/DetailsStep";
import {
  exportBuild,
  parseBuildFile,
  downloadBuild,
  emptyDoc,
  type PlannerDoc,
  type BuildInventorySlot,
  type BuildSkill,
} from "./lib/buildFile";
import { importPobString } from "./lib/pobImport";
import { isPobExport } from "./lib/pobDecode";
import PobImportModal from "./components/PobImportModal";
import { sanitizeSelection, clampBudget, MAX_IMPORT_BYTES } from "./lib/sanitize";
import { readBuildFromHash, writeBuildToHash, isEmptyBuild, type AttrPick, type SharedBuild } from "./lib/shareLink";

type Version = "1.0" | "0.5";
// Keep in sync with --codex-w and the sheet media query in index.css.
const CODEX_WIDTH = 384;
const SHEET_BREAKPOINT = 900;
const TOPBAR_H = 64; // --topbar-h

export default function App() {
  const cameraRef = useRef(new Camera());
  const hoverRef = useRef<HoverHandle>(null);
  const trees = useRef<Record<Version, ParsedTree> | null>(null);
  const prog = useRef<Record<string, { l: number; t: number }>>({});
  const nonce = useRef(0);
  const hashRestored = useRef(false);

  // load-time state (set once)
  const [ready, setReady] = useState(false);
  const [atlases, setAtlases] = useState<AtlasSet | null>(null);
  const [diff, setDiff] = useState<VersionDiff | null>(null);
  const [newAscIds, setNewAscIds] = useState<Set<string>>(new Set());
  const [progress, setProgress] = useState(0);

  // view state
  const [version, setVersionState] = useState<Version>("1.0");
  const [diffOn, setDiffOn] = useState(false);
  // change categories shown by the overlay (legend rows toggle them)
  const [diffKinds, setDiffKinds] = useState<ReadonlySet<DiffKind>>(ALL_DIFF_KINDS);
  const [query, setQuery] = useState("");
  const [focusKey, setFocusKey] = useState<string | null>(null);
  const [focusTarget, setFocusTarget] = useState<FocusTarget | null>(null);
  // Workflow step that has the stage, and whether the tree dock is expanded
  // as a sheet on narrow screens (desktop always shows it).
  const [step, setTab] = useState<StepId>("class");
  const [sheetOpen, setSheetOpen] = useState(false);

  // PoB import modal
  const [pobModalOpen, setPobModalOpen] = useState(false);

  // build document: name, notes, skills, gear (exported in .build files)
  const [doc, setDoc] = useState<PlannerDoc>(emptyDoc());
  // Stats step inputs (level, weapon set, "+5 to any Attribute" split…).
  const [statSettings, setStatSettings] = useState<StatSettings>(defaultStatSettings);
  // Str/Dex/Int picked on "+5 to any Attribute" passives (node key → pick).
  // Picks on nodes that are no longer allocated are ignored, so they come
  // back if the node is re-allocated.
  const [attrPicksRaw, setAttrPicks] = useState<Map<string, AttrPick>>(() => new Map());
  const [chooser, setChooser] = useState<{ key: string; x: number; y: number } | null>(null);
  const hoveredRef = useRef<TreeNode | null>(null);

  // all selection + build-planner state in one reducer
  const [build, dispatch] = useReducer(buildReducer, initialBuild);
  const { selectedClass, selectedAsc, mode, alloc, ascAlloc, ascTags, granted, baseBudget } = build;
  const attrPicks = useMemo(() => {
    const m = new Map<string, AttrPick>();
    for (const [k, a] of attrPicksRaw) if (alloc.has(k)) m.set(k, a);
    return m;
  }, [attrPicksRaw, alloc]);

  // Passives revealed by an ascendancy (Oracle's Unseen Path) go when it does.
  useEffect(() => {
    const t = trees.current?.[version];
    if (t) dispatch({ type: "pruneLocked", tree: t });
  }, [version, selectedAsc, ascAlloc, alloc]);

  // Route planner: target passives to reach as cheaply as possible (not saved
  // in the build). While `planning`, clicks add/remove targets.
  const [planning, setPlanning] = useState(false);
  const [planTargets, setPlanTargets] = useState<string[]>([]);
  useEffect(() => {
    setPlanTargets([]);
    setPlanning(false);
  }, [selectedClass, version]);

  // ---- share link: keep #b=… in the address bar in sync with the build ----
  const currentShare = useCallback(
    (): SharedBuild => ({ version, selectedClass, selectedAsc, baseBudget, alloc, ascAlloc, attrPicks, ascTags, granted }),
    [version, selectedClass, selectedAsc, baseBudget, alloc, ascAlloc, attrPicks, ascTags, granted]
  );
  useEffect(() => {
    if (!hashRestored.current) return;
    const b = currentShare();
    writeBuildToHash(isEmptyBuild(b) ? null : b);
  }, [currentShare]);
  const copyShareLink = useCallback(async () => {
    writeBuildToHash(currentShare());
    try {
      await navigator.clipboard.writeText(window.location.href);
      return true;
    } catch {
      return false;
    }
  }, [currentShare]);

  // ---- initial load ----
  useEffect(() => {
    const report = (k: string) => (l: number, t: number) => {
      prog.current[k] = { l, t };
      const vals = Object.values(prog.current);
      const tot = vals.reduce((s, v) => s + v.t, 0);
      const ld = vals.reduce((s, v) => s + v.l, 0);
      if (tot > 0) setProgress(Math.min(0.99, ld / tot));
    };
    (async () => {
      const [atl, t04, t05] = await Promise.all([
        loadAtlases(),
        loadTree("0.5", report("d04")),
        loadTree("1.0", report("d05")),
      ]);
      setProgress(1);
      trees.current = { "0.5": t04, "1.0": t05 };
      setAtlases(atl);
      setDiff(computeDiff(t04, t05));
      const ns = new Set<string>();
      t05.classes.forEach((c, i) => {
        c.ascendancies.forEach((a) => {
          if (!a || !a.name) return;
          const oc = t04.classes[i]?.ascendancies.find((x) => x && x.id === a.id);
          if (!oc || !oc.name || oc.name.startsWith("[DNT")) ns.add(a.id);
        });
      });
      setNewAscIds(ns);
      const fromHash = readBuildFromHash();
      // Share links are untrusted: drop any class/ascendancy/node the tree doesn't have.
      const shared = fromHash
        ? sanitizeSelection(fromHash.version === "1.0" ? t05 : t04, {
            ...fromHash,
            baseBudget: clampBudget(fromHash.baseBudget, initialBuild.baseBudget),
          })
        : null;
      if (shared) {
        setVersionState(shared.version);
        dispatch({ type: "setBudget", n: shared.baseBudget });
        dispatch({
          type: "load",
          selectedClass: shared.selectedClass,
          selectedAsc: shared.selectedAsc,
          alloc: shared.alloc,
          ascAlloc: shared.ascAlloc,
          ascTags: shared.ascTags,
          granted: shared.granted,
        });
        const picks = new Map<string, AttrPick>();
        const pt = shared.version === "1.0" ? t05 : t04;
        for (const [k, a] of fromHash?.attrPicks ?? []) {
          const n = pt.nodes.get(k);
          if (n && shared.alloc.has(k) && isAnyAttrNode(n) && a >= 0 && a <= 2) picks.set(k, a);
        }
        setAttrPicks(picks);
        if (shared.selectedClass != null) setTab("passives");
        const t = shared.version === "1.0" ? t05 : t04;
        const start = shared.selectedClass != null ? t.classStart.get(shared.selectedClass) : null;
        if (start) {
          nonce.current++;
          const covered = window.innerWidth > SHEET_BREAKPOINT ? CODEX_WIDTH : 0;
          setFocusTarget({ x: start.x - covered / 2 / 0.3, y: start.y, zoom: 0.3, nonce: nonce.current });
        }
      }
      hashRestored.current = true;
      setReady(true);
    })();
  }, []);

  const tree = trees.current ? trees.current[version] : null;

  // ---- search ----
  const { results, hits } = useMemo(() => {
    if (!tree || query.trim().length < 1)
      return { results: [] as TreeNode[], hits: new Set<string>() };
    const q = query.toLowerCase();
    // With a class selected, match the class-specific override (the name/stats
    // actually shown on the tree) so search stays consistent with the display.
    const ov = selectedClass != null ? tree.classOverrides.get(selectedClass) ?? null : null;
    const out: TreeNode[] = [];
    for (const n of tree.nodeList) {
      if (n.kind === "mastery") continue; // masteries aren't rendered → don't match/highlight
      const o = ov?.get(n.key);
      const name = o?.name ?? n.name;
      const stats = o?.stats ?? n.stats;
      if (!name || name.startsWith("[DNT")) continue;
      if (name.toLowerCase().includes(q) || stats.some((s) => s.toLowerCase().includes(q))) {
        out.push(n);
      }
    }
    out.sort((a, b) => rank(b.kind) - rank(a.kind));
    return { results: out, hits: new Set(out.map((n) => n.key)) };
  }, [tree, query, selectedClass]);

  // ---- navigation ----
  // The canvas spans the whole window but the docked sidebar covers its left
  // edge on desktop, so aim at the centre of the part you can actually see.
  const goTo = useCallback((x: number, y: number, zoom?: number) => {
    nonce.current++;
    const covered = window.innerWidth > SHEET_BREAKPOINT ? CODEX_WIDTH : 0;
    const z = zoom ?? cameraRef.current.zoom;
    setFocusTarget({ x: x - covered / 2 / z, y: y - TOPBAR_H / 2 / z, zoom, nonce: nonce.current });
  }, []);

  const resetView = useCallback(() => {
    const cam = cameraRef.current;
    const b = trees.current?.[version]?.bounds;
    if (!b) return;
    const visW = cam.vw - (window.innerWidth > SHEET_BREAKPOINT ? CODEX_WIDTH : 0);
    const fit = Math.min(visW / (b.maxX - b.minX), (cam.vh - TOPBAR_H) / (b.maxY - b.minY)) * 0.92;
    goTo((b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2, fit);
  }, [version, goTo]);

  const selectClass = useCallback(
    (idx: number | null) => {
      dispatch({ type: "selectClass", idx });
      const t = trees.current?.[version];
      const start = idx != null && t ? t.classStart.get(idx) : null;
      if (start) goTo(start.x, start.y, 0.13);
      else resetView();
    },
    [version, goTo, resetView]
  );

  const selectAsc = useCallback(
    (id: string | null) => {
      dispatch({ type: "selectAsc", id });
      const t = trees.current?.[version];
      if (id && t) {
        // Frame the whole wheel (its background art), not just the start node.
        // It is drawn in the tree's centre (see ascOffset).
        const c = treeCentre(t);
        goTo(c.x, c.y, 0.26);
      }
    },
    [version, goTo]
  );

  const pickSearch = useCallback(
    (n: TreeNode) => {
      setFocusKey(n.key);
      const t = trees.current?.[version];
      const off = t && n.ascendancyId && n.ascendancyId === selectedAsc ? ascCentreOffset(t, n.ascendancyId) : null;
      goTo(n.x + (off?.dx ?? 0), n.y + (off?.dy ?? 0), 0.6);
    },
    [goTo, version, selectedAsc]
  );

  const setVersion = useCallback((v: Version) => setVersionState(v), []);
  const toggleDiff = useCallback((b: boolean) => {
    setDiffOn(b);
    if (b) setVersionState("1.0"); // diff is expressed relative to 0.5 → view 1.0
  }, []);

  // click a node: allocate, or switch ascendancy / focus when not allocatable
  const handleNodeClick = useCallback(
    (node: TreeNode | null, touch?: boolean) => {
      if (!node) {
        setFocusKey(null);
        return;
      }
      const t = trees.current?.[version];
      if (!t) return;
      if (node.ascendancyId && selectedAsc !== node.ascendancyId) {
        selectAsc(node.ascendancyId);
        return;
      }
      if (!node.ascendancyId && selectedClass == null) {
        setFocusKey(node.key);
        return;
      }
      if (planning && canPlan(t, node)) {
        togglePlanTarget(node.key);
        return;
      }
      if (isAnyAttrNode(node)) {
        const held = heldAttr.current;
        if (held != null) {
          // Holding 1/2/3: pick (allocating first if needed); never unallocates.
          if (!alloc.has(node.key)) dispatch({ type: "clickNode", node, tree: t });
          setAttrPicks((m) => new Map(m).set(node.key, held));
          return;
        }
        if (touch && alloc.has(node.key)) {
          // No keyboard on touch: tapping an allocated one opens a small menu.
          const cam = cameraRef.current;
          setChooser({ key: node.key, x: cam.worldToScreenX(node.x), y: cam.worldToScreenY(node.y) });
          return;
        }
      }
      dispatch({ type: "clickNode", node, tree: t });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [version, selectedClass, selectedAsc, selectAsc, planning, alloc, ascAlloc]
  );

  // A route target must be an unallocated main-tree passive (not a class start).
  const canPlan = (t: ParsedTree, node: TreeNode) =>
    selectedClass != null &&
    isUnlocked(node, { selectedAsc, ascAlloc, alloc, mode }) &&
    !node.ascendancyId &&
    node.kind !== "mastery" &&
    !alloc.has(node.key) &&
    t.classStart.get(selectedClass)?.key !== node.key &&
    ![...t.classStart.values()].some((c) => c.key === node.key);

  const togglePlanTarget = useCallback((key: string) => {
    setPlanTargets((ts) => (ts.includes(key) ? ts.filter((k) => k !== key) : [...ts, key]));
  }, []);

  const onPlanToggle = useCallback(
    (node: TreeNode) => {
      const t = trees.current?.[version];
      if (t && canPlan(t, node)) togglePlanTarget(node.key);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [version, selectedClass, selectedAsc, alloc, ascAlloc, mode, togglePlanTarget]
  );

  const setMode = useCallback((m: Tag) => dispatch({ type: "setMode", mode: m }), []);
  const setBaseBudget = useCallback((n: number) => dispatch({ type: "setBudget", n }), []);
  const clearBuild = useCallback(() => dispatch({ type: "clear" }), []);

  // hover routes straight to HoverLayer — no App re-render per mousemove
  const onHover = useCallback((node: TreeNode | null, x: number, y: number, cost: CostInfo | null) => {
    hoveredRef.current = node;
    hoverRef.current?.setHover(node, x, y, cost);
  }, []);

  // PoB-style picks: hold 1/2/3 while clicking a "+5 to any Attribute"
  // passive to give it Str/Dex/Int. A plain click allocates it unpicked.
  const heldAttr = useRef<AttrPick | null>(null);
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable)) return;
      const a = ["1", "2", "3"].indexOf(e.key);
      if (a >= 0) heldAttr.current = a as AttrPick;
    };
    const up = (e: KeyboardEvent) => {
      if (["1", "2", "3"].indexOf(e.key) === heldAttr.current) heldAttr.current = null;
    };
    const blur = () => (heldAttr.current = null);
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", blur);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", blur);
    };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Escape clears search and focus only; it never touches the build.
      if (e.key === "Escape") {
        setQuery("");
        setFocusKey(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // ---- build actions ----
  const startOver = useCallback(() => {
    dispatch({ type: "load", selectedClass: null, selectedAsc: null, alloc: new Map(), ascAlloc: new Set() });
    setDoc(emptyDoc());
    setStatSettings(defaultStatSettings());
    setAttrPicks(new Map());
    setTab("class");
    resetView();
  }, [resetView]);

  const triggerImport = useCallback(() => setPobModalOpen(true), []);
  const closeChooser = useCallback(() => setChooser(null), []);

  // Moving to the passives step brings the class start into view.
  const goToStep = useCallback(
    (s: StepId) => {
      setTab(s);
      // Steps without the tree cover it: drop any tree tooltip left behind.
      if (s !== "passives" && s !== "class") {
        hoveredRef.current = null;
        hoverRef.current?.setHover(null, 0, 0, null);
      }
      if (s === "passives") {
        const t = trees.current?.[version];
        const start = selectedClass != null && t ? t.classStart.get(selectedClass) : null;
        if (start && cameraRef.current.zoom < 0.2) goTo(start.x, start.y, 0.3);
      }
    },
    [version, selectedClass, goTo]
  );

  const setDocField = useCallback((field: "name" | "author" | "description", value: string) => {
    setDoc((d) => ({ ...d, [field]: value }));
  }, []);
  const setInventory = useCallback((inv: BuildInventorySlot[]) => setDoc((d) => ({ ...d, inventory: inv })), []);
  const setSkills = useCallback((sk: BuildSkill[]) => setDoc((d) => ({ ...d, skills: sk })), []);
  const setNote = useCallback(
    (key: string, text: string) => setDoc((d) => ({ ...d, notes: { ...d.notes, [key]: text } })),
    []
  );

  const onExport = useCallback(() => {
    const t = trees.current?.[version];
    if (!t) return;
    downloadBuild(exportBuild(t, alloc, ascAlloc, selectedAsc, doc, ascTags, granted));
  }, [version, alloc, ascAlloc, ascTags, granted, selectedAsc, doc]);

  const applyParsedBuild = useCallback(
    (parsed: { selectedClass: number | null; selectedAsc: string | null; alloc: Map<string, import("./lib/buildState").Tag>; ascAlloc: Set<string>; ascTags?: Map<string, import("./lib/buildState").SetTag>; granted?: Set<string>; doc: PlannerDoc }, t: import("./types").ParsedTree) => {
      dispatch({
        type: "load",
        selectedClass: parsed.selectedClass,
        selectedAsc: parsed.selectedAsc,
        alloc: parsed.alloc,
        ascAlloc: parsed.ascAlloc,
        ascTags: parsed.ascTags,
        granted: parsed.granted,
      });
      setDoc(parsed.doc);
      setAttrPicks(new Map());
      setTab(parsed.selectedClass != null ? "passives" : "class");
      const start = parsed.selectedClass != null ? t.classStart.get(parsed.selectedClass) : null;
      if (start) goTo(start.x, start.y, 0.3);
      else resetView();
    },
    [goTo, resetView]
  );

  const onImport = useCallback(
    async (file: File) => {
      const t = trees.current?.[version];
      if (!t) return;
      if (file.size > MAX_IMPORT_BYTES) {
        alert("That file is too large to be a build.");
        return;
      }
      const text = await file.text();
      try {
        // Auto-detect: try PoB string first, fall back to .build JSON
        if (isPobExport(text.trim())) {
          const result = await importPobString(text.trim(), t);
          applyParsedBuild(result, t);
          if (result.warnings.length > 0) {
            console.warn("[PoB import]", result.warnings.join("\n"));
          }
        } else {
          const parsed = parseBuildFile(text, t);
          applyParsedBuild(parsed, t);
        }
      } catch (e) {
        alert("Could not read that file: " + (e as Error).message);
      }
    },
    [version, applyParsedBuild]
  );

  const onPobString = useCallback(
    async (s: string) => {
      const t = trees.current?.[version];
      if (!t) throw new Error("Tree not loaded yet");
      const result = await importPobString(s, t);
      applyParsedBuild(result, t);
      setPobModalOpen(false);
      // Surface warnings non-blocking after modal closes
      if (result.warnings.length > 0) {
        setTimeout(() => {
          console.warn("[PoB import warnings]\n" + result.warnings.join("\n"));
        }, 0);
      }
    },
    [version, applyParsedBuild]
  );

  // ---- derived ----
  const startKey =
    selectedClass != null && tree ? tree.classStart.get(selectedClass)?.key ?? null : null;

  const allocated = useMemo(() => {
    const s = new Set<string>();
    if (!tree) return s;
    alloc.forEach((_t, k) => s.add(k));
    ascAlloc.forEach((k) => s.add(k));
    granted.forEach((k) => s.add(k)); // anointed / item-granted passives
    if (startKey) s.add(startKey);
    if (selectedAsc) {
      const a = tree.ascStart.get(selectedAsc);
      if (a) s.add(a.key);
    }
    return s;
  }, [tree, alloc, ascAlloc, granted, startKey, selectedAsc]);

  const weaponTag = useMemo(() => {
    const m = new Map<string, 1 | 2 | 3>();
    alloc.forEach((t, k) => t !== 0 && m.set(k, t));
    ascTags.forEach((t, k) => m.set(k, t)); // Master at Arms Weapon Masteries
    return m;
  }, [alloc, ascTags]);

  // The selected ascendancy is drawn in the empty centre of the tree, as in game.
  const ascOffset = useMemo(() => (tree && selectedAsc ? ascCentreOffset(tree, selectedAsc) : null), [tree, selectedAsc]);

  const bonus = useMemo(() => {
    if (!tree) return 0;
    let b = 0;
    const add = (k: string) => {
      const gp = tree.nodes.get(k)?.grantedPassivePoints;
      if (gp) b += gp;
    };
    alloc.forEach((_t, k) => add(k));
    ascAlloc.forEach(add);
    return b;
  }, [tree, alloc, ascAlloc]);

  // A weapon set point holds a different passive in each set, so the main
  // budget pays for shared passives plus the fullest set only.
  const setCounts = useMemo(() => setCountsOf(alloc) as readonly number[], [alloc]);
  const mainUsed = useMemo(() => mainCost(alloc), [alloc]);
  const fullestSet = Math.max(...setCounts);
  // How many passives each set can hold (raised by Witchhunter's Weapon
  // Master and Master at Arms' Manifold Master) and a third set from the latter.
  const wsRules = useMemo(() => (tree ? weaponSetRules(tree, { ascAlloc }) : { cap: SWAP_MAX, converted: 0, sets: [1, 2] as const }), [tree, ascAlloc]);
  const mainMax = Math.max(0, baseBudget + bonus);
  // Main-budget cost of adding n passives with the current brush.
  const mainDelta = (n: number) => (mode === 0 ? n : Math.max(0, setCounts[mode - 1] + n - fullestSet));

  // multiple-choice options and free passives cost no ascendancy point
  const ascUsed = useMemo(() => (tree ? ascPoints(ascAlloc, tree) : 0), [tree, ascAlloc]);

  // allocated notables / keystones that can carry a note (asc flag for tabs)
  const notesNodes = useMemo(() => {
    if (!tree) return [] as { key: string; name: string; asc: boolean }[];
    const out: { key: string; name: string; asc: boolean }[] = [];
    const add = (k: string) => {
      const n = tree.nodes.get(k);
      if (n && n.name && (n.kind === "notable" || n.kind === "keystone" || n.kind === "ascNotable"))
        out.push({ key: k, name: n.name, asc: n.kind === "ascNotable" });
    };
    alloc.forEach((_t, k) => add(k));
    ascAlloc.forEach(add);
    return out;
  }, [tree, alloc, ascAlloc]);

  // node keys with a non-empty note → show a badge in the tree. Shown in both
  // planner and explorer (e.g. after importing a build that carries notes);
  // doc.notes is empty while plainly browsing, so this is a no-op then.
  const notedKeys = useMemo(() => {
    const s = new Set<string>();
    for (const [k, v] of Object.entries(doc.notes)) if (v.trim()) s.add(k);
    return s;
  }, [doc.notes]);

  // ---- route planner ----
  const route = useMemo(() => {
    if (!tree) return null;
    const rules = mainTreeRules(tree, { selectedClass, selectedAsc, mode, alloc, ascAlloc });
    if (!rules) return null;
    const live = planTargets.filter((k) => tree.nodes.has(k));
    const plan = (ts: string[]) => planRoute(tree.adjacency, rules.sources, ts, rules.canTraverse);
    const main = plan(live);
    const edges = new Set<string>();
    main.parent.forEach((p, k) => edges.add(edgeId(k, p)));
    const unreachable = new Set(main.unreachable);
    const pending = live.filter((k) => !alloc.has(k) && !unreachable.has(k));
    // What each target adds: the route's cost with it minus without it.
    const perTarget = new Map<string, number>();
    if (pending.length > 1 && pending.length <= 30)
      for (const k of pending) perTarget.set(k, main.cost - plan(live.filter((x) => x !== k)).cost);
    else if (pending.length === 1) perTarget.set(pending[0], main.cost);
    return {
      rules,
      plan,
      main,
      live,
      keys: new Set(main.keys),
      edges,
      targets: new Set(pending),
      unreachable,
      perTarget,
      sequential: sequentialCost(tree.adjacency, rules.sources, pending, rules.canTraverse),
    };
  }, [tree, selectedClass, selectedAsc, mode, alloc, ascAlloc, planTargets]);

  const budgetLeft = mainMax - mainUsed;

  const routeSummary = useMemo((): RouteSummary | null => {
    if (!route) return null;
    const cost = route.main.cost;
    let blockedBySet: string | null = null;
    if (mode !== 0) {
      const room = wsRules.cap - setCounts[mode - 1];
      if (cost > room)
        blockedBySet = `Weapon set ${ROMAN[mode]} only has room for ${room} more passives (${wsRules.cap} max).`;
    }
    return {
      cost,
      left: budgetLeft - mainDelta(cost),
      sequential: route.sequential,
      perTarget: route.perTarget,
      unreachable: route.unreachable,
      blockedBySet,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [route, budgetLeft, mode, setCounts, wsRules]);

  const allocateRoute = useCallback(() => {
    if (!route || !route.main.keys.length) return;
    const t = trees.current?.[version];
    if (!t) return;
    dispatch({ type: "allocateKeys", keys: route.main.keys, tree: t });
    setPlanTargets([]);
    setPlanning(false);
  }, [route, version]);

  // Path to preview and point cost for the hovered node.
  const describeHover = useCallback(
    (node: TreeNode): HoverInfo | null => {
      if (!tree) return null;
      const st = { selectedClass, selectedAsc, mode, alloc, ascAlloc, ascTags };
      // With route targets set, any free passive shows the route to all of
      // them forced through it, compared with the cheapest route.
      const hasTargets = !!route && route.targets.size > 0;
      if (route && canPlan(tree, node) && (planning || hasTargets)) {
        if (planTargets.includes(node.key)) {
          const without = route.plan(route.live.filter((k) => k !== node.key));
          return {
            keys: [],
            tag: 0,
            cost: { kind: "planRemove", points: route.main.cost - without.cost, total: without.cost },
          };
        }
        const via = route.plan([...route.live, node.key]);
        if (via.unreachable.includes(node.key)) return { keys: [], tag: 0, cost: { kind: "unreachable" } };
        const direct = previewAllocation(tree, st, node);
        const edges: string[] = [];
        via.parent.forEach((p, k) => edges.push(edgeId(k, p)));
        return {
          keys: via.keys,
          edges,
          tag: "via",
          cost: {
            kind: "via",
            total: via.cost,
            best: route.main.cost,
            onBest: route.keys.has(node.key),
            direct: direct ? direct.keys.length : null,
          },
        };
      }
      const rm = previewRemoval(tree, st, node);
      if (rm) return { keys: rm.keys, tag: "remove", cost: { kind: "remove", points: rm.points, asc: !!node.ascendancyId } };
      const add = previewAllocation(tree, st, node);
      if (!add) return null;
      if (node.ascendancyId) {
        const points = ascPoints(add.keys, tree);
        return { keys: add.keys, tag: add.tag, cost: { kind: "add", points, left: ASC_BUDGET - ascUsed - points, asc: true } };
      }
      // On a weapon set, a passive is limited by the set's size and costs a
      // regular point only once the set is the fullest one.
      const points = mainDelta(add.keys.length);
      const mainLeft = budgetLeft - points;
      const setLeft = mode === 0 ? Infinity : wsRules.cap - setCounts[mode - 1] - add.keys.length;
      const bySet = setLeft < mainLeft;
      return {
        keys: add.keys,
        tag: add.tag,
        cost: { kind: "add", points, left: bySet ? setLeft : mainLeft, asc: false, set: bySet ? mode || undefined : undefined, passives: add.keys.length },
      };
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [tree, selectedClass, selectedAsc, mode, alloc, ascAlloc, ascTags, planning, planTargets, route, budgetLeft, ascUsed, wsRules, setCounts]
  );

  // Notables an item can allocate (anointable or item-only), and those it does.
  const anointable = useMemo(
    () => (tree ? tree.nodeList.filter((n) => !n.ascendancyId && (n.recipe || n.itemOnly) && n.name && !/Socket/.test(n.name)) : []),
    [tree]
  );
  const grantedNodes = useMemo(
    () => (tree ? [...granted].map((k) => tree.nodes.get(k)).filter((n): n is TreeNode => !!n) : []),
    [tree, granted]
  );
  const toggleGranted = useCallback((key: string) => dispatch({ type: "toggleGranted", key }), []);

  const planTargetNodes = useMemo(
    () => (tree ? planTargets.map((k) => tree.nodes.get(k)).filter((n): n is TreeNode => !!n) : []),
    [tree, planTargets]
  );

  const ascPrefixForClass =
    selectedClass != null && tree ? tree.classes[selectedClass].name : null;
  const activeOverrides =
    selectedClass != null && tree ? tree.classOverrides.get(selectedClass) ?? null : null;
  const className = selectedClass != null && tree ? tree.classes[selectedClass].name : undefined;

  if (!ready || !tree || !atlases) {
    return (
      <div className="app">
        <div className="loader">
          <div className="loader__ring" />
          <div className="loader__brand">Build Planner</div>
          <div className="loader__label">
            {progress >= 1 ? "Placing passives…" : "Loading the passive tree"}
          </div>
          <div className="loader__bar">
            <div className="loader__fill" style={{ width: `${Math.round(progress * 100)}%` }} />
          </div>
          <div className="loader__pct">{Math.round(progress * 100)}%</div>
        </div>
      </div>
    );
  }

  const ascName =
    selectedAsc && selectedClass != null && tree
      ? tree.classes[selectedClass].ascendancies.find((a) => a && a.id === selectedAsc)?.name
      : undefined;

  const treeStep = step === "class" || step === "passives";
  const supports = doc.skills.reduce((n, sk) => n + (sk.supports?.length ?? 0), 0);
  const gearCount = doc.inventory.filter((x) => x.unique?.trim() || x.hint?.trim()).length;
  const noteCount = Object.values(doc.notes).filter((v) => v.trim()).length;
  const done: Record<StepId, string> = {
    class: className ? (ascName ?? className) : "",
    skills: doc.skills.length ? `${plural(doc.skills.length, "gem")}, ${plural(supports, "support")}` : "",
    passives: alloc.size ? `${mainUsed} points, ${ascUsed} ascendancy` : "",
    gear: gearCount ? `${plural(gearCount, "slot")} planned` : "",
    stats: "",
    notes: noteCount ? plural(noteCount, "note") : "",
  };

  return (
    <div className={"app app--" + step}>
      <TreeCanvas
        tree={tree}
        atlases={atlases}
        camera={cameraRef.current}
        diff={diff}
        diffOn={diffOn}
        diffKinds={diffKinds}
        searchHits={hits}
        focusKey={focusKey}
        selectedClass={selectedClass}
        selectedAsc={selectedAsc}
        ascPrefixForClass={ascPrefixForClass}
        overrides={activeOverrides}
        allocated={allocated}
        weaponTag={weaponTag}
        granted={granted}
        ascOffset={ascOffset}
        notedKeys={notedKeys}
        attrPicks={attrPicks}
        planKeys={route?.keys ?? EMPTY_SET}
        planEdges={route?.edges ?? EMPTY_SET}
        planTargets={route?.targets ?? EMPTY_SET}
        focusTarget={focusTarget}
        describeHover={describeHover}
        onHover={onHover}
        onPick={handleNodeClick}
        onPlanToggle={onPlanToggle}
      />

      <TopBar
        name={doc.name}
        setName={(v) => setDocField("name", v)}
        lineage={{ cls: className, asc: ascName }}
        step={step}
        setStep={goToStep}
        done={done}
        mainUsed={mainUsed}
        budget={mainMax}
        onShare={copyShareLink}
        onExport={onExport}
        onImport={triggerImport}
        onStartOver={startOver}
        canExport={selectedClass != null}
      />

      {step === "class" && (
        <Dock open={sheetOpen} setOpen={setSheetOpen} label="Class and ascendancy">
          <DetailsStep
            author={doc.author}
            description={doc.description}
            setField={setDocField}
            classes={tree.classes}
            selectedClass={selectedClass}
            selectedAsc={selectedAsc}
            newAscIds={newAscIds}
            onSelectClass={selectClass}
            onSelectAsc={selectAsc}
            hasAllocations={alloc.size > 0}
          />
          {selectedClass != null && (
            <button className="btn btn--primary dock__next" onClick={() => goToStep("skills")}>
              Next: choose your skills
            </button>
          )}
        </Dock>
      )}

      {step === "passives" && (
        <Dock open={sheetOpen} setOpen={setSheetOpen} label="Passive tree">
          <div className="dock__meters">
            <Meter label="Passive points" used={mainUsed} max={mainMax} />
            <Meter label="Ascendancy" used={ascUsed} max={ASC_BUDGET} tone="asc" />
            {(setCounts.some((n) => n > 0) || wsRules.converted > 0 || wsRules.sets.length === 3) && (
              <div className={"codex__sets" + (wsRules.sets.length === 3 ? " codex__sets--3" : "")}>
                {wsRules.sets.map((n) => (
                  <Meter
                    key={n}
                    label={wsRules.sets.length === 3 ? `Set ${ROMAN[n]}` : `Weapon set ${ROMAN[n]}`}
                    used={setCounts[n - 1]}
                    max={wsRules.cap}
                    tone={`set${n}`}
                    note={setCounts[n - 1] < fullestSet ? `${fullestSet - setCounts[n - 1]} at no point cost` : undefined}
                  />
                ))}
              </div>
            )}
          </div>
          <PassivesPane
            sets={wsRules.sets}
            hasClass={selectedClass != null}
            mode={mode}
            setMode={setMode}
            baseBudget={baseBudget}
            bonus={bonus}
            setBaseBudget={setBaseBudget}
            onClearPassives={clearBuild}
            canClear={alloc.size > 0 || ascAlloc.size > 0 || granted.size > 0}
            onChooseClass={() => goToStep("class")}
            anoint={
              <AnointPicker
                anointable={anointable}
                granted={grantedNodes}
                onToggle={toggleGranted}
                onFocus={pickSearch}
              />
            }
            route={
              <RoutePlanner
                planning={planning}
                setPlanning={setPlanning}
                targets={planTargetNodes}
                allocated={allocated}
                summary={routeSummary}
                onRemove={togglePlanTarget}
                onFocus={pickSearch}
                onClear={() => setPlanTargets([])}
                onAllocate={allocateRoute}
                nameOf={(n) => activeOverrides?.get(n.key)?.name || n.name || "Unnamed"}
              />
            }
            search={
              <SearchPanel
                query={query}
                setQuery={setQuery}
                results={results}
                total={results.length}
                diff={diff}
                diffOn={diffOn}
                onPick={pickSearch}
                overrides={activeOverrides}
              />
            }
          />
        </Dock>
      )}

      {step === "skills" && <SkillsStage skills={doc.skills} setSkills={setSkills} />}
      {step === "gear" && (
        <GearStage inventory={doc.inventory} setInventory={setInventory} selectedAsc={selectedAsc} weaponSets={wsRules.sets} />
      )}
      {step === "stats" && (
        <StatsStage
          tree={tree}
          cls={selectedClass != null ? tree.classes[selectedClass] : null}
          overrides={activeOverrides}
          alloc={alloc}
          ascAlloc={ascAlloc}
          ascTags={ascTags}
          granted={granted}
          attrPicks={attrPicks}
          setAttrPicks={setAttrPicks}
          inventory={doc.inventory}
          skills={doc.skills}
          pointsSpent={Math.max(0, mainUsed - bonus)}
          settings={statSettings}
          setSettings={setStatSettings}
          weaponSets={wsRules.sets}
        />
      )}
      {step === "notes" && (
        <div className="stage stage--notes">
          <div className="notes-stage">
            <h2 className="gem-detail__name">Notes on your passives</h2>
            <p className="pane__hint">These show in game next to each allocated notable and keystone.</p>
            <NotesPanel nodes={notesNodes} notes={doc.notes} setNote={setNote} />
          </div>
        </div>
      )}

      {treeStep && (
        <VersionPanel version={version} setVersion={setVersion} diffOn={diffOn} setDiffOn={toggleDiff} diff={diff} kinds={diffKinds} setKinds={setDiffKinds} />
      )}
      {treeStep && <Controls camera={cameraRef.current} onReset={resetView} />}

      <PobImportModal
        open={pobModalOpen}
        onClose={() => setPobModalOpen(false)}
        onPobString={onPobString}
        onFile={onImport}
      />

      <HoverLayer
        ref={hoverRef}
        diff={diff}
        diffOn={diffOn}
        overrides={activeOverrides}
        className={className}
        notes={doc.notes}
        attrPicks={attrPicks}
        isAttrNode={isAnyAttrNode}
      />
      {chooser && step === "passives" && (
        <AttrChooser
          x={chooser.x}
          y={chooser.y}
          pick={attrPicks.get(chooser.key) ?? null}
          onPick={(a) => {
            setAttrPicks((m) => {
              const n = new Map(m);
              if (a == null) n.delete(chooser.key);
              else n.set(chooser.key, a);
              return n;
            });
            setChooser(null);
          }}
          onUnallocate={() => {
            const n = tree.nodes.get(chooser.key);
            if (n) dispatch({ type: "clickNode", node: n, tree });
            setChooser(null);
          }}
          onClose={closeChooser}
        />
      )}
    </div>
  );
}

const EMPTY_SET: Set<string> = new Set();
const ROMAN = ["", "I", "II", "III"];

/** The empty middle of the tree: the centroid of the class start nodes. */
function treeCentre(t: ParsedTree): { x: number; y: number } {
  let x = 0;
  let y = 0;
  let n = 0;
  t.classStart.forEach((s) => {
    x += s.x;
    y += s.y;
    n++;
  });
  return n ? { x: x / n, y: y / n } : { x: 0, y: 0 };
}

/** Shift that moves an ascendancy's wheel (its art, else its start node) to the tree centre. */
function ascCentreOffset(t: ParsedTree, ascId: string): { dx: number; dy: number } | null {
  const bg = t.ascBackgrounds.find((b) => b.ascId === ascId);
  const anchor = bg ? { x: bg.cx, y: bg.cy } : t.ascStart.get(ascId);
  if (!anchor) return null;
  const c = treeCentre(t);
  return { dx: c.x - anchor.x, dy: c.y - anchor.y };
}
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

function rank(kind: string): number {
  if (kind === "keystone") return 4;
  if (kind.includes("otable")) return 3;
  if (kind === "mastery") return 2;
  if (kind === "jewel") return 1;
  return 0;
}

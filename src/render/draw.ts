import type { Camera } from "../lib/camera";
import type { AtlasSet } from "../lib/atlas";
import type { ParsedTree, TreeNode, NodeKind, VersionDiff, NodeOverride } from "../types";
import { DIFF_COLORS, type DiffKind } from "../lib/diff";
import { edgeId } from "../lib/routePlan";

const FRAME: Record<NodeKind, string | null> = {
  keystone: "frame:KeystoneFrameUnallocated",
  notable: "frame:NotableFrameUnallocated",
  ascNotable: "frame:AscendancyFrameNotableUnallocated",
  ascStart: "frame:AscendancyStartNode",
  jewel: "frame:JewelFrameUnallocated",
  ascNormal: "frame:AscendancyFrameNormalUnallocated",
  small: "frame:PSSkillFrame",
  mastery: null,
};

const FRAME_ALLOCATED: Record<NodeKind, string | null> = {
  keystone: "frame:KeystoneFrameAllocated",
  notable: "frame:NotableFrameAllocated",
  ascNotable: "frame:AscendancyFrameNotableAllocated",
  ascStart: "frame:AscendancyStartNode",
  jewel: "frame:JewelFrameAllocated",
  ascNormal: "frame:AscendancyFrameNormalAllocated",
  small: "frame:PSSkillFrameActive",
  mastery: null,
};

const ALLOC_EDGE = "#f1d6a0";
const ALLOC_DOT = "#f4dca6";
// weapon-set colours: Set I (red), Set II (green)
const SET_COLOR: Record<1 | 2 | 3, string> = { 1: "#ec5a52", 2: "#54c46a", 3: "#4f8fe6" };
// Planned route (not yet allocated) and "would be unallocated" preview.
export const PLAN_COLOR = "#7cc4ef";
const REMOVE_COLOR = "#b9ad98";
// Passives revealed by an ascendancy (Oracle's The Unseen Path).
export const UNSEEN_COLOR = "#b58cf0";
// Passives allocated by an item (amulet anoint).
export const GRANTED_COLOR = "#4fd1c5";

// Zoomed-out dots for unallocated passives: muted stone tones, as in-game,
// so allocated (bright) paths read clearly against the rest.
const DOT: Record<NodeKind, { color: string; r: number }> = {
  keystone: { color: "#b07a44", r: 60 },
  notable: { color: "#a8946a", r: 44 },
  ascNotable: { color: "#9b86b3", r: 44 },
  ascStart: { color: "#a08b62", r: 40 },
  jewel: { color: "#5fa8a2", r: 38 },
  ascNormal: { color: "#6e6a80", r: 26 },
  small: { color: "#6f6a5c", r: 24 },
  mastery: { color: "#c8a35a", r: 34 },
};

const ICON_PREFIX: Record<NodeKind, string[]> = {
  keystone: ["keystoneActive", "notableActive", "normalActive"],
  ascNotable: ["notableActive", "keystoneActive", "normalActive"],
  notable: ["notableActive", "normalActive", "keystoneActive"],
  jewel: ["normalActive", "notableActive"],
  ascNormal: ["normalActive", "notableActive"],
  ascStart: ["normalActive", "notableActive"],
  small: ["normalActive", "notableActive"],
  mastery: [],
};

// Resolved icon-atlas keys are stable per node; cache them across frames.
const iconCache = new WeakMap<TreeNode, string | null>();
function resolveIconKey(set: AtlasSet, n: TreeNode): string | null {
  const hit = iconCache.get(n);
  if (hit !== undefined) return hit;
  let key: string | null = null;
  if (n.icon) {
    for (const p of ICON_PREFIX[n.kind]) {
      const k = `${p}:${n.icon}`;
      if (set.skills.has(k)) {
        key = k;
        break;
      }
    }
  }
  iconCache.set(n, key);
  return key;
}

export interface RenderOpts {
  dpr: number;
  diff: VersionDiff | null;
  diffOn: boolean;
  diffKinds: ReadonlySet<DiffKind>; // which change categories the overlay shows
  searchHits: Set<string>;
  focusKey: string | null;
  hoverKey: string | null;
  selectedClass: number | null;
  selectedAsc: string | null;
  ascPrefixForClass: string | null;
  overrides: Map<string, NodeOverride> | null;
  allocated: Set<string>;
  weaponTag: Map<string, 1 | 2 | 3>;
  granted?: Set<string>; // anointed / item-granted passives (free, unconnected)
  ascOffset: { dx: number; dy: number } | null; // shifts the selected ascendancy to centre
  previewKeys: Set<string>; // path a hovered node would allocate
  previewEdges: Set<string> | null; // exact edges of that path, when known
  previewTag: PreviewTag;
  planKeys: Set<string>; // planned route nodes, not yet allocated
  planEdges: Set<string>; // edgeId()s along the planned route
  planTargets: Set<string>; // nodes the route was asked to reach
  notedKeys: Set<string>; // nodes that have a planner note → show a badge
  attrPicks: Map<string, number>; // "+5 to any Attribute" picks → coloured letter badge
  time: number;
}

/** 0/1/2/3 = allocation path for that weapon-set layer; "remove" = removal
 *  preview; "via" = alternative planned route through the hovered node. */
export type PreviewTag = 0 | 1 | 2 | 3 | "remove" | "via";
const TAG_COLOR = (t: PreviewTag) =>
  t === "remove" ? REMOVE_COLOR : t === "via" ? PLAN_COLOR : t === 0 ? ALLOC_EDGE : SET_COLOR[t];

export function nodeWorldRadius(n: TreeNode): number {
  return DOT[n.kind].r * 1.4;
}

// Per-edge world bounding boxes [minX, minY, maxX, maxY, ...], built once per tree.
const edgeBoxCache = new WeakMap<ParsedTree, Float64Array>();
function edgeBoxes(tree: ParsedTree): Float64Array {
  let b = edgeBoxCache.get(tree);
  if (b) return b;
  b = new Float64Array(tree.edges.length * 4);
  tree.edges.forEach((e, i) => {
    let x0 = Math.min(e.fx, e.tx);
    let y0 = Math.min(e.fy, e.ty);
    let x1 = Math.max(e.fx, e.tx);
    let y1 = Math.max(e.fy, e.ty);
    if (e.arc) {
      // Conservative: the arc lies within its circle's box.
      x0 = Math.min(x0, e.arc.cx - e.arc.r);
      y0 = Math.min(y0, e.arc.cy - e.arc.r);
      x1 = Math.max(x1, e.arc.cx + e.arc.r);
      y1 = Math.max(y1, e.arc.cy + e.arc.r);
    }
    b![i * 4] = x0;
    b![i * 4 + 1] = y0;
    b![i * 4 + 2] = x1;
    b![i * 4 + 3] = y1;
  });
  edgeBoxCache.set(tree, b);
  return b;
}

export function renderTree(
  ctx: CanvasRenderingContext2D,
  cam: Camera,
  tree: ParsedTree,
  set: AtlasSet,
  opts: RenderOpts
) {
  const { dpr } = opts;
  const W = cam.vw;
  const H = cam.vh;
  const z = cam.zoom;

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, W, H);
  ctx.setTransform(dpr * z, 0, 0, dpr * z, dpr * (W / 2 - cam.x * z), dpr * (H / 2 - cam.y * z));

  const cssPx = (px: number) => px / z;
  const devScale = dpr * z; // device px per world unit

  // visible world rect (with margin) for culling
  const margin = 220 / z;
  const vx0 = cam.x - W / 2 / z - margin;
  const vx1 = cam.x + W / 2 / z + margin;
  const vy0 = cam.y - H / 2 / z - margin;
  const vy1 = cam.y + H / 2 / z + margin;
  const inView = (x: number, y: number) => x > vx0 && x < vx1 && y > vy0 && y < vy1;

  const dimAsc = !!opts.selectedAsc;
  const ascPrefix = opts.ascPrefixForClass;
  // Passives an ascendancy reveals (Oracle's Unseen Path): faded until unlocked.
  const unlockOpen = (n: TreeNode) =>
    !!n.unlock &&
    opts.selectedAsc === n.unlock.ascendancy &&
    n.unlock.nodes.every((k) => opts.allocated.has(k));
  const alphaFor = (n: TreeNode): number => {
    if (n.unlock && !unlockOpen(n)) return 0.4;
    if (dimAsc) {
      // The chosen ascendancy sits in the tree's centre; the others are hidden.
      if (!n.ascendancyId || n.ascendancyId === opts.selectedAsc) return 1;
      return 0;
    }
    if (ascPrefix && n.ascendancyId && !n.ascendancyId.startsWith(ascPrefix)) return 0.12;
    return 1;
  };

  // The selected ascendancy is drawn shifted into the empty centre of the tree.
  const selAsc = opts.selectedAsc;
  const off = opts.ascOffset;
  const ax = (n: TreeNode) => (off && n.ascendancyId === selAsc ? n.x + off.dx : n.x);
  const ay = (n: TreeNode) => (off && n.ascendancyId === selAsc ? n.y + off.dy : n.y);

  // ---- ascendancy backgrounds (themed art behind each wheel) -----------
  // Drawn first so edges/nodes sit on top. Dimmed when not the focus so the
  // shared tree stays readable; brighter for the selected class/ascendancy.
  {
    const bgHalf = 1600; // half the natural art size, for view culling
    const bgAlpha = (ascId: string): number => {
      if (selAsc) return ascId === selAsc ? 0.65 : 0;
      if (ascPrefix) return ascId.startsWith(ascPrefix) ? 0.5 : 0.14;
      return 0.3;
    };
    for (const bg of tree.ascBackgrounds) {
      const a = bgAlpha(bg.ascId);
      if (a < 0.02) continue;
      const cx = off && bg.ascId === selAsc ? bg.cx + off.dx : bg.cx;
      const cy = off && bg.ascId === selAsc ? bg.cy + off.dy : bg.cy;
      if (cx < vx0 - bgHalf || cx > vx1 + bgHalf || cy < vy0 - bgHalf || cy > vy1 + bgHalf) continue;
      set.backgrounds[bg.cls]?.drawCentered(ctx, bg.frame, cx, cy, undefined, a, devScale);
    }
  }

  // ---- connections: one Path2D per alpha bucket, stroked once ----------
  const hasAlloc = opts.allocated.size > 0;
  const hasPreview = opts.previewKeys.size > 0;
  const removing = hasPreview && opts.previewTag === "remove";
  // An alternative route preview replaces the planned route while hovering.
  const via = hasPreview && opts.previewTag === "via";
  const hasPlan = !via && opts.planEdges.size > 0;
  const hasTargets = opts.planTargets.size > 0;
  const planPath = new Path2D();
  const planNodePath = new Path2D();
  const planTargetPath = new Path2D();
  const edgeBuckets = new Map<number, Path2D>();
  const allocPaths: [Path2D, Path2D, Path2D, Path2D] = [new Path2D(), new Path2D(), new Path2D(), new Path2D()];
  const previewPath = new Path2D();
  const previewNodePath = new Path2D();
  const addSeg = (
    p: Path2D,
    fx: number,
    fy: number,
    tx: number,
    ty: number,
    arc: (typeof tree.edges)[number]["arc"],
    odx: number,
    ody: number
  ) => {
    if (arc) {
      const cx = arc.cx + odx;
      const cy = arc.cy + ody;
      p.moveTo(cx + arc.r * Math.cos(arc.a0), cy + arc.r * Math.sin(arc.a0));
      p.arc(cx, cy, arc.r, arc.a0, arc.a1, arc.ccw);
    } else {
      p.moveTo(fx, fy);
      p.lineTo(tx, ty);
    }
  };
  const boxes = edgeBoxes(tree);
  for (let i = 0; i < tree.edges.length; i++) {
    const e = tree.edges[i];
    if (e.hidden) continue; // ascendancy-start spokes
    const offEdge = off && e.asc === selAsc;
    const odx = offEdge ? off!.dx : 0;
    const ody = offEdge ? off!.dy : 0;
    // Cull by the edge's bounding box, not its endpoints: a long edge can cross
    // the view (or a cached tile) with both ends outside it.
    const bi = i * 4;
    if (
      boxes[bi] + odx > vx1 ||
      boxes[bi + 2] + odx < vx0 ||
      boxes[bi + 1] + ody > vy1 ||
      boxes[bi + 3] + ody < vy0
    )
      continue;
    const fx = e.fx + odx;
    const fy = e.fy + ody;
    const tx = e.tx + odx;
    const ty = e.ty + ody;
    if (
      removing &&
      (opts.previewKeys.has(e.fromKey) || opts.previewKeys.has(e.toKey)) &&
      opts.allocated.has(e.fromKey) &&
      opts.allocated.has(e.toKey)
    ) {
      // Allocated connection that unallocating the hovered node would drop.
      addSeg(previewPath, fx, fy, tx, ty, e.arc, odx, ody);
      continue;
    }
    if (hasAlloc && opts.allocated.has(e.fromKey) && opts.allocated.has(e.toKey)) {
      const ta = opts.weaponTag.get(e.fromKey);
      const tb = opts.weaponTag.get(e.toKey);
      // Two different weapon sets never connect through each other.
      if (!(ta && tb && ta !== tb)) {
        addSeg(allocPaths[tb ?? ta ?? 0], fx, fy, tx, ty, e.arc, odx, ody);
        continue;
      }
    }
    if (hasPlan && opts.planEdges.has(edgeId(e.fromKey, e.toKey))) {
      addSeg(planPath, fx, fy, tx, ty, e.arc, odx, ody);
      continue;
    }
    if (hasPreview && opts.previewEdges) {
      if (opts.previewEdges.has(edgeId(e.fromKey, e.toKey))) {
        addSeg(previewPath, fx, fy, tx, ty, e.arc, odx, ody);
        continue;
      }
    } else if (hasPreview) {
      const fp = opts.previewKeys.has(e.fromKey);
      const tp = opts.previewKeys.has(e.toKey);
      if ((fp || tp) && (fp || opts.allocated.has(e.fromKey)) && (tp || opts.allocated.has(e.toKey))) {
        addSeg(previewPath, fx, fy, tx, ty, e.arc, odx, ody);
        continue;
      }
    }
    const a = tree.nodes.get(e.fromKey)!;
    const b = tree.nodes.get(e.toKey)!;
    const al = Math.min(alphaFor(a), alphaFor(b));
    if (al < 0.02) continue;
    const bk = Math.round(al * 20) / 20;
    let p = edgeBuckets.get(bk);
    if (!p) edgeBuckets.set(bk, (p = new Path2D()));
    addSeg(p, fx, fy, tx, ty, e.arc, odx, ody);
  }
  ctx.lineCap = "round";
  // Unallocated connectors: dull iron, like the in-game tree's unlit paths.
  ctx.strokeStyle = "rgb(112,98,76)";
  ctx.lineWidth = cssPx(1.75);
  for (const [al, path] of edgeBuckets) {
    ctx.globalAlpha = al * 0.7;
    ctx.stroke(path);
  }
  ctx.globalAlpha = 1;
  if (hasAlloc) {
    ctx.lineWidth = cssPx(3.5);
    ctx.strokeStyle = ALLOC_EDGE;
    ctx.stroke(allocPaths[0]);
    ctx.strokeStyle = SET_COLOR[1];
    ctx.stroke(allocPaths[1]);
    ctx.strokeStyle = SET_COLOR[2];
    ctx.stroke(allocPaths[2]);
    ctx.strokeStyle = SET_COLOR[3];
    ctx.stroke(allocPaths[3]);
  }
  if (hasPlan) {
    // Planned route: a soft wide glow under a bright dashed line.
    ctx.save();
    ctx.strokeStyle = PLAN_COLOR;
    ctx.globalAlpha = 0.18;
    ctx.lineWidth = cssPx(8);
    ctx.stroke(planPath);
    ctx.globalAlpha = 0.95;
    ctx.lineWidth = cssPx(3);
    ctx.setLineDash([cssPx(10), cssPx(6)]);
    ctx.stroke(planPath);
    ctx.restore();
  }
  if (via) {
    // Alternative route: same look as the planned route it stands in for.
    ctx.save();
    ctx.strokeStyle = PLAN_COLOR;
    ctx.globalAlpha = 0.18;
    ctx.lineWidth = cssPx(8);
    ctx.stroke(previewPath);
    ctx.globalAlpha = 0.95;
    ctx.lineWidth = cssPx(3);
    ctx.setLineDash([cssPx(10), cssPx(6)]);
    ctx.stroke(previewPath);
    ctx.restore();
  } else if (hasPreview) {
    ctx.save();
    ctx.strokeStyle = TAG_COLOR(opts.previewTag);
    ctx.globalAlpha = removing ? 0.9 : 0.6;
    ctx.lineWidth = cssPx(2.5);
    ctx.setLineDash([cssPx(7), cssPx(6)]);
    ctx.stroke(previewPath);
    ctx.restore();
  }

  // ---- removed ghosts (diff overlay) — single batched path -------------
  const showKind = (k: string) => opts.diffKinds.has(k as DiffKind);
  if (opts.diffOn && opts.diff && opts.diff.removed.length && showKind("removed")) {
    const p = new Path2D();
    for (const r of opts.diff.removed) {
      const g = r.ghost!;
      if (!inView(g.x, g.y)) continue;
      const rad = DOT[g.kind].r;
      p.moveTo(g.x + rad, g.y);
      p.arc(g.x, g.y, rad, 0, Math.PI * 2);
      p.moveTo(g.x - rad * 0.6, g.y - rad * 0.6);
      p.lineTo(g.x + rad * 0.6, g.y + rad * 0.6);
    }
    ctx.strokeStyle = DIFF_COLORS.removed;
    ctx.lineWidth = cssPx(2);
    ctx.globalAlpha = 0.85;
    ctx.stroke(p);
    ctx.globalAlpha = 1;
  }

  // nodes relocated between versions → ringed at their current position below
  const movedKeys =
    opts.diffOn && opts.diff && showKind("moved") ? new Set<string>(opts.diff.moved.map((m) => m.key)) : null;

  // ---- nodes -----------------------------------------------------------
  const lodCutoff = 7; // css px
  const dotBuckets = new Map<string, { color: string; alpha: number; path: Path2D }>();
  const ringBuckets = new Map<string, Path2D>(); // diff/search rings by color
  type Single = { x: number; y: number; r: number };
  let focusRing: Single | null = null;
  let hoverRing: Single | null = null;
  const hasNotes = opts.notedKeys.size > 0;
  const noteBadges: { x: number; y: number; nr: number }[] = [];
  const hasPicks = opts.attrPicks.size > 0;
  const pickBadges: { x: number; y: number; nr: number; a: number }[] = [];

  const frameW = (key: string) => (set.frame.frames[key]?.w ?? 100) / set.frame.scale;

  for (const n of tree.nodeList) {
    if (n.kind === "mastery") continue; // masteries hidden per request
    const px = ax(n);
    const py = ay(n);
    if (!inView(px, py)) continue;
    const allocated = hasAlloc && opts.allocated.has(n.key);
    const al = allocated ? 1 : alphaFor(n);
    if (al < 0.02) continue;

    const frameKey = FRAME[n.kind];
    const natural = frameKey ? frameW(frameKey) : 80;
    const screenSize = natural * z;

    if (screenSize < lodCutoff) {
      const d = DOT[n.kind];
      if (allocated) {
        const wt = opts.weaponTag.get(n.key);
        const color = wt ? SET_COLOR[wt] : opts.granted?.has(n.key) ? GRANTED_COLOR : ALLOC_DOT;
        const bk = `alloc-${color}`;
        let b = dotBuckets.get(bk);
        if (!b) dotBuckets.set(bk, (b = { color, alpha: 1, path: new Path2D() }));
        const r = d.r * 1.25;
        b.path.moveTo(px + r, py);
        b.path.arc(px, py, r, 0, Math.PI * 2);
      } else {
        // Sub-pixel minor passives are visual noise when zoomed out — skip them.
        const dotPx = d.r * 2 * z;
        const minor = n.kind === "small" || n.kind === "ascNormal";
        if (!(minor && dotPx < 2)) {
          const bk = `${d.color}|${al}`;
          let b = dotBuckets.get(bk);
          if (!b) dotBuckets.set(bk, (b = { color: d.color, alpha: al, path: new Path2D() }));
          b.path.moveTo(px + d.r, py);
          b.path.arc(px, py, d.r, 0, Math.PI * 2);
        }
      }
    } else {
      ctx.globalAlpha = al;
      const ov = opts.overrides?.get(n.key);
      const ik =
        ov?.icon && set.skills.has(`normalActive:${ov.icon}`)
          ? `normalActive:${ov.icon}`
          : resolveIconKey(set, n);
      if (ik) {
        // Unallocated passives use the game's desaturated "inactive" icon art.
        const dim = allocated ? null : ik.replace("Active:", "Inactive:");
        if (dim && set.skillsDisabled.has(dim))
          set.skillsDisabled.drawCentered(ctx, dim, px, py, undefined, 1, devScale);
        else set.skills.drawCentered(ctx, ik, px, py, undefined, 1, devScale);
      }
      const fk = allocated ? FRAME_ALLOCATED[n.kind] ?? frameKey : frameKey;
      if (fk) set.frame.drawCentered(ctx, fk, px, py, undefined, 1, devScale);
      ctx.globalAlpha = 1;
    }

    // collect highlight rings (cheap; drawn batched below)
    const ringR = DOT[n.kind].r * 1.55;
    const de = opts.diffOn && opts.diff ? opts.diff.byKey.get(n.key) : undefined;
    if (de && de.status !== "removed" && showKind(de.status)) {
      const c = DIFF_COLORS[de.status];
      let p = ringBuckets.get(c);
      if (!p) ringBuckets.set(c, (p = new Path2D()));
      p.moveTo(px + ringR, py);
      p.arc(px, py, ringR, 0, Math.PI * 2);
    }
    if (movedKeys && movedKeys.has(n.key)) {
      const c = DIFF_COLORS.moved;
      let p = ringBuckets.get(c);
      if (!p) ringBuckets.set(c, (p = new Path2D()));
      const r = ringR * 1.28; // sits just outside a content-diff ring if both apply
      p.moveTo(px + r, py);
      p.arc(px, py, r, 0, Math.PI * 2);
    }
    if (opts.searchHits.has(n.key)) {
      const c = "#5fd6cd";
      let p = ringBuckets.get(c);
      if (!p) ringBuckets.set(c, (p = new Path2D()));
      const r = ringR * 1.12;
      p.moveTo(px + r, py);
      p.arc(px, py, r, 0, Math.PI * 2);
    }
    if (n.unlock && !allocated) {
      const c = UNSEEN_COLOR;
      let p = ringBuckets.get(c);
      if (!p) ringBuckets.set(c, (p = new Path2D()));
      p.moveTo(px + ringR, py);
      p.arc(px, py, ringR, 0, Math.PI * 2);
    }
    if (opts.granted?.has(n.key)) {
      let p = ringBuckets.get(GRANTED_COLOR);
      if (!p) ringBuckets.set(GRANTED_COLOR, (p = new Path2D()));
      const r = DOT[n.kind].r * 1.45;
      p.moveTo(px + r, py);
      p.arc(px, py, r, 0, Math.PI * 2);
    }
    const wt = opts.weaponTag.get(n.key);
    if (wt) {
      const c = SET_COLOR[wt];
      let p = ringBuckets.get(c);
      if (!p) ringBuckets.set(c, (p = new Path2D()));
      const r = DOT[n.kind].r * 1.45;
      p.moveTo(px + r, py);
      p.arc(px, py, r, 0, Math.PI * 2);
    }
    if (hasTargets && opts.planTargets.has(n.key)) {
      const r = ringR * 1.2;
      planTargetPath.moveTo(px + r, py);
      planTargetPath.arc(px, py, r, 0, Math.PI * 2);
    } else if (hasPlan && opts.planKeys.has(n.key)) {
      planNodePath.moveTo(px + ringR, py);
      planNodePath.arc(px, py, ringR, 0, Math.PI * 2);
    }
    if (hasPreview && opts.previewKeys.has(n.key)) {
      previewNodePath.moveTo(px + ringR, py);
      previewNodePath.arc(px, py, ringR, 0, Math.PI * 2);
    }
    if (opts.focusKey === n.key) focusRing = { x: px, y: py, r: ringR * 1.3 };
    else if (opts.hoverKey === n.key) hoverRing = { x: px, y: py, r: ringR * 1.1 };
    if (hasNotes && opts.notedKeys.has(n.key)) noteBadges.push({ x: px, y: py, nr: natural * 0.5 });
    if (hasPicks && allocated) {
      const a = opts.attrPicks.get(n.key);
      if (a != null) pickBadges.push({ x: px, y: py, nr: natural * 0.5, a });
    }
  }

  // draw dot buckets
  for (const b of dotBuckets.values()) {
    ctx.globalAlpha = b.alpha;
    ctx.fillStyle = b.color;
    ctx.fill(b.path);
  }
  ctx.globalAlpha = 1;

  // draw highlight rings: 2-pass (wide faint + thin bright), no shadowBlur
  for (const [color, path] of ringBuckets) {
    ctx.strokeStyle = color;
    ctx.lineWidth = cssPx(6);
    ctx.globalAlpha = 0.16;
    ctx.stroke(path);
    ctx.lineWidth = cssPx(2);
    ctx.globalAlpha = 0.95;
    ctx.stroke(path);
  }
  ctx.globalAlpha = 1;

  if (hasPlan || hasTargets) {
    ctx.save();
    ctx.strokeStyle = PLAN_COLOR;
    ctx.globalAlpha = 0.85;
    ctx.lineWidth = cssPx(2);
    ctx.setLineDash([cssPx(6), cssPx(5)]);
    ctx.stroke(planNodePath);
    ctx.setLineDash([]);
    ctx.lineWidth = cssPx(7);
    ctx.globalAlpha = 0.2;
    ctx.stroke(planTargetPath);
    ctx.lineWidth = cssPx(2.5);
    ctx.globalAlpha = 1;
    ctx.stroke(planTargetPath);
    ctx.restore();
  }
  if (hasPreview) {
    ctx.save();
    ctx.strokeStyle = TAG_COLOR(opts.previewTag);
    ctx.globalAlpha = removing ? 0.95 : 0.7;
    ctx.lineWidth = cssPx(2);
    ctx.setLineDash([cssPx(6), cssPx(5)]);
    ctx.stroke(previewNodePath);
    ctx.restore();
  }

  if (hoverRing) {
    ctx.strokeStyle = "#ece5d6";
    ctx.lineWidth = cssPx(2);
    ctx.beginPath();
    ctx.arc(hoverRing.x, hoverRing.y, hoverRing.r, 0, Math.PI * 2);
    ctx.stroke();
  }
  if (focusRing) {
    ctx.save();
    ctx.strokeStyle = "#f1d6a0";
    ctx.lineWidth = cssPx(3.5);
    ctx.shadowColor = "#f1d6a0";
    ctx.shadowBlur = 20 * dpr; // shadowBlur ignores the transform: device px
    ctx.beginPath();
    ctx.arc(focusRing.x, focusRing.y, focusRing.r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // note badges (constant screen size, parked at each noted node's upper-right)
  if (noteBadges.length) {
    const r = cssPx(7);
    const lw = cssPx(1.3);
    for (const b of noteBadges) {
      const ox = b.x + b.nr * 0.7;
      const oy = b.y - b.nr * 0.7;
      ctx.fillStyle = "#f1d6a0";
      ctx.beginPath();
      ctx.arc(ox, oy, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#1a140a";
      ctx.lineWidth = lw;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(ox - r * 0.42, oy - r * 0.3);
      ctx.lineTo(ox + r * 0.42, oy - r * 0.3);
      ctx.moveTo(ox - r * 0.42, oy + r * 0.04);
      ctx.lineTo(ox + r * 0.42, oy + r * 0.04);
      ctx.moveTo(ox - r * 0.42, oy + r * 0.38);
      ctx.lineTo(ox + r * 0.1, oy + r * 0.38);
      ctx.stroke();
    }
  }

  if (pickBadges.length) {
    // Str/Dex/Int picked on "+5 to any Attribute": a gem-coloured disc with its letter.
    const r = cssPx(7.5);
    ctx.save();
    ctx.font = `700 ${cssPx(10)}px system-ui, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (const b of pickBadges) {
      const ox = b.x - b.nr * 0.7;
      const oy = b.y - b.nr * 0.7;
      ctx.fillStyle = PICK_COLOR[b.a];
      ctx.beginPath();
      ctx.arc(ox, oy, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#0d0b09";
      ctx.lineWidth = cssPx(1.2);
      ctx.stroke();
      ctx.fillStyle = "#fff";
      ctx.fillText(PICK_LETTER[b.a], ox, oy + cssPx(0.5));
    }
    ctx.restore();
  }

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

const PICK_COLOR = ["#b5493c", "#4c9a57", "#5470c4"];
const PICK_LETTER = ["S", "D", "I"];

/** Hover + focus rings, drawn live over the cached tree layer. Expects the
 *  context in CSS pixels (transform = dpr scale only). */
export function renderOverlay(
  ctx: CanvasRenderingContext2D,
  cam: Camera,
  tree: ParsedTree,
  opts: Pick<RenderOpts, "dpr" | "hoverKey" | "focusKey" | "selectedAsc" | "ascOffset">
) {
  const { dpr } = opts;
  const z = cam.zoom;
  const ring = (key: string | null, scale: number) => {
    const n = key ? tree.nodes.get(key) : undefined;
    if (!n || n.kind === "mastery") return null;
    const shifted = opts.ascOffset && n.ascendancyId === opts.selectedAsc;
    const x = n.x + (shifted ? opts.ascOffset!.dx : 0);
    const y = n.y + (shifted ? opts.ascOffset!.dy : 0);
    return { x, y, r: DOT[n.kind].r * 1.55 * scale };
  };
  const focus = ring(opts.focusKey, 1.3);
  const hover = opts.hoverKey !== opts.focusKey ? ring(opts.hoverKey, 1.1) : null;
  if (!focus && !hover) return;
  ctx.setTransform(dpr * z, 0, 0, dpr * z, dpr * (cam.vw / 2 - cam.x * z), dpr * (cam.vh / 2 - cam.y * z));
  if (hover) {
    ctx.strokeStyle = "#ece5d6";
    ctx.lineWidth = 2 / z;
    ctx.beginPath();
    ctx.arc(hover.x, hover.y, hover.r, 0, Math.PI * 2);
    ctx.stroke();
  }
  if (focus) {
    ctx.save();
    ctx.strokeStyle = "#f1d6a0";
    ctx.lineWidth = 3.5 / z;
    ctx.shadowColor = "#f1d6a0";
    ctx.shadowBlur = 20 * dpr; // shadowBlur ignores the transform: device px
    ctx.beginPath();
    ctx.arc(focus.x, focus.y, focus.r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

/** Nearest node to a world point within its footprint (used for hover/pick). */
export function pickNode(
  tree: ParsedTree,
  wx: number,
  wy: number,
  selAsc: string | null,
  off: { dx: number; dy: number } | null
): TreeNode | null {
  let best: TreeNode | null = null;
  let bestD = Infinity;
  for (const n of tree.nodeList) {
    if (n.kind === "mastery") continue;
    if (selAsc && n.ascendancyId && n.ascendancyId !== selAsc) continue; // hidden
    const nx = off && n.ascendancyId === selAsc ? n.x + off.dx : n.x;
    const ny = off && n.ascendancyId === selAsc ? n.y + off.dy : n.y;
    const rr = nodeWorldRadius(n);
    const d = (nx - wx) ** 2 + (ny - wy) ** 2;
    if (d < rr * rr && d < bestD) {
      bestD = d;
      best = n;
    }
  }
  return best;
}

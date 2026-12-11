import { Camera } from "../lib/camera";

/**
 * Caches the rendered tree in screen-sized tiles so panning and zooming blit a
 * handful of bitmaps instead of re-issuing thousands of draw calls per frame.
 *
 * Tiles belong to a "level": the exact zoom they were rendered at. While the
 * camera pans at a fixed zoom, tiles are reused as-is (pixel-exact). While the
 * zoom is changing, the current level's tiles are drawn scaled, and only tiles
 * that scroll into view are rendered. Once the zoom settles (or drifts too far
 * from the level), a new level is started at the exact zoom and rendered within
 * a per-frame time budget, with the older tiles drawn underneath as a
 * placeholder until it is complete.
 */

export const TILE_CSS = 256; // tile edge in CSS px at its level's zoom
const SETTLE_MS = 140; // zoom idle time before re-rendering crisp tiles
const MAX_RATIO = 1.6; // re-level when the live zoom is this far off the tile zoom
const FRAME_BUDGET_MS = 6; // time per frame for rendering new tiles

interface Tile {
  canvas: HTMLCanvasElement;
  level: number; // zoom the tile was rendered at
  dpr: number;
  tx: number;
  ty: number;
  used: number; // frame counter, for LRU eviction
}

export type TileRenderer = (ctx: CanvasRenderingContext2D, cam: Camera, dpr: number) => void;

export class TileCache {
  private tiles = new Map<string, Tile>();
  private free: HTMLCanvasElement[] = [];
  private level = 0; // zoom of the level being displayed (0 = none yet)
  private levelDpr = 1;
  private lastZoom = 0;
  private lastZoomChange = 0;
  private frame = 0;
  private tileCam = new Camera();

  /** Drop every tile (tree content changed). */
  invalidate() {
    for (const t of this.tiles.values()) this.free.push(t.canvas);
    this.tiles.clear();
    this.level = 0;
  }

  /**
   * Draw the viewport from tiles, rendering missing ones within budget.
   * Returns true while more frames are needed (tiles pending or zoom settling).
   */
  draw(
    ctx: CanvasRenderingContext2D,
    cam: Camera,
    dpr: number,
    now: number,
    render: TileRenderer
  ): boolean {
    this.frame++;
    const z = cam.zoom;
    if (z !== this.lastZoom) {
      this.lastZoom = z;
      this.lastZoomChange = now;
    }
    const settling = now - this.lastZoomChange < SETTLE_MS;
    const ratio = this.level ? z / this.level : 0;
    const needLevel =
      !this.level ||
      dpr !== this.levelDpr ||
      ratio > MAX_RATIO ||
      ratio < 1 / MAX_RATIO ||
      (!settling && z !== this.level);
    if (needLevel) {
      this.level = z;
      this.levelDpr = dpr;
    }
    const lv = this.level;

    // Visible tile range at the display level.
    const tw = TILE_CSS / lv; // tile size in world units
    const wx0 = cam.screenToWorldX(0);
    const wy0 = cam.screenToWorldY(0);
    const wx1 = cam.screenToWorldX(cam.vw);
    const wy1 = cam.screenToWorldY(cam.vh);
    const tx0 = Math.floor(wx0 / tw);
    const ty0 = Math.floor(wy0 / tw);
    const tx1 = Math.floor(wx1 / tw);
    const ty1 = Math.floor(wy1 / tw);

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);

    // Render what's missing, nearest the centre first, within the budget.
    const missing: [number, number][] = [];
    for (let ty = ty0; ty <= ty1; ty++)
      for (let tx = tx0; tx <= tx1; tx++)
        if (!this.tiles.has(key(lv, tx, ty))) missing.push([tx, ty]);
    if (missing.length) {
      const cx = (tx0 + tx1) / 2;
      const cy = (ty0 + ty1) / 2;
      missing.sort((a, b) => (a[0] - cx) ** 2 + (a[1] - cy) ** 2 - ((b[0] - cx) ** 2 + (b[1] - cy) ** 2));
      const t0 = performance.now();
      let done = 0;
      for (const [tx, ty] of missing) {
        // Always make some progress, even on a slow device.
        if (done >= 1 && performance.now() - t0 > FRAME_BUDGET_MS) break;
        this.renderTile(lv, dpr, tx, ty, render);
        done++;
      }
      if (done < missing.length) {
        // Incomplete level: fill the still-missing tiles' area with older tiles
        // (any zoom) as a stand-in. Clipped, so content is never drawn twice.
        ctx.save();
        ctx.beginPath();
        for (const [tx, ty] of missing.slice(done)) {
          const r = this.screenRect(cam, dpr, lv, tx, ty);
          ctx.rect(r[0], r[1], r[2] - r[0], r[3] - r[1]);
        }
        ctx.clip();
        this.drawFallback(ctx, cam, dpr, lv, wx0, wy0, wx1, wy1);
        ctx.restore();
      }
    }

    let pending = false;
    for (let ty = ty0; ty <= ty1; ty++)
      for (let tx = tx0; tx <= tx1; tx++) {
        const t = this.tiles.get(key(lv, tx, ty));
        if (t) this.blit(ctx, cam, dpr, t);
        else pending = true;
      }

    this.evict((tx1 - tx0 + 1) * (ty1 - ty0 + 1));
    return pending || settling || z !== this.level;
  }

  private renderTile(lv: number, dpr: number, tx: number, ty: number, render: TileRenderer) {
    const px = Math.ceil(TILE_CSS * dpr);
    const canvas = this.free.pop() ?? document.createElement("canvas");
    if (canvas.width !== px || canvas.height !== px) {
      canvas.width = px;
      canvas.height = px;
    }
    const tctx = canvas.getContext("2d")!;
    const tw = TILE_CSS / lv;
    const cam = this.tileCam;
    cam.vw = TILE_CSS;
    cam.vh = TILE_CSS;
    cam.zoom = lv;
    cam.x = (tx + 0.5) * tw;
    cam.y = (ty + 0.5) * tw;
    render(tctx, cam, px / TILE_CSS);
    this.tiles.set(key(lv, tx, ty), { canvas, level: lv, dpr, tx, ty, used: this.frame });
  }

  /** Draw a tile into its screen rect. Edges are snapped to whole device
   *  pixels so neighbouring tiles meet without seams. */
  private screenRect(cam: Camera, dpr: number, lv: number, tx: number, ty: number) {
    const tw = TILE_CSS / lv;
    return [
      Math.round(cam.worldToScreenX(tx * tw) * dpr),
      Math.round(cam.worldToScreenY(ty * tw) * dpr),
      Math.round(cam.worldToScreenX((tx + 1) * tw) * dpr),
      Math.round(cam.worldToScreenY((ty + 1) * tw) * dpr),
    ];
  }

  private blit(ctx: CanvasRenderingContext2D, cam: Camera, dpr: number, t: Tile) {
    t.used = this.frame;
    const [x0, y0, x1, y1] = this.screenRect(cam, dpr, t.level, t.tx, t.ty);
    if (x1 <= x0 || y1 <= y0) return;
    ctx.drawImage(t.canvas, x0, y0, x1 - x0, y1 - y0);
  }

  private drawFallback(
    ctx: CanvasRenderingContext2D,
    cam: Camera,
    dpr: number,
    lv: number,
    wx0: number,
    wy0: number,
    wx1: number,
    wy1: number
  ) {
    // Use the one older level closest to the live zoom: stacking every cached
    // level would cost more than it hides.
    let best = 0;
    for (const t of this.tiles.values())
      if (t.level !== lv && (!best || Math.abs(Math.log(t.level / lv)) < Math.abs(Math.log(best / lv))))
        best = t.level;
    if (!best) return;
    for (const t of this.tiles.values()) {
      if (t.level !== best) continue;
      const tw = TILE_CSS / t.level;
      if (t.tx * tw > wx1 || (t.tx + 1) * tw < wx0 || t.ty * tw > wy1 || (t.ty + 1) * tw < wy0) continue;
      this.blit(ctx, cam, dpr, t);
    }
  }

  /** Keep roughly two viewports' worth of tiles; drop least recently used. */
  private evict(visible: number) {
    const cap = Math.max(32, visible * 2);
    if (this.tiles.size <= cap) return;
    const byAge = [...this.tiles.entries()].sort((a, b) => a[1].used - b[1].used);
    for (let i = 0; i < byAge.length - cap; i++) {
      const [k, t] = byAge[i];
      if (t.used === this.frame) break; // never drop what's on screen
      this.tiles.delete(k);
      this.free.push(t.canvas);
    }
    if (this.free.length > 16) this.free.length = 16;
  }
}

function key(lv: number, tx: number, ty: number) {
  return `${lv}|${tx}|${ty}`;
}

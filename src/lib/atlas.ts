// Sprite-atlas loader. Each atlas is a .webp packed image + .json frame map
// of the form { frames: { "<state>:<path>": { frame:{x,y,w,h} } }, meta:{scale} }.

interface Frame {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface AtlasJson {
  frames: Record<string, { frame: Frame }>;
  meta: { image: string; scale: string; size: { w: number; h: number } };
}

export class Atlas {
  img!: HTMLImageElement;
  frames: Record<string, Frame> = {};
  scale = 0.5; // packed-image scale; display size = frame / scale

  async load(name: string): Promise<this> {
    const base = import.meta.env.BASE_URL; // "/" in dev, "/<repo>/" on GitHub Pages
    const json: AtlasJson = await fetch(`${base}assets/${name}.json`).then((r) => r.json());
    this.scale = parseFloat(json.meta.scale) || 0.5;
    for (const [k, v] of Object.entries(json.frames)) this.frames[k] = v.frame;
    this.img = await loadImage(`${base}assets/${json.meta.image}`);
    this.buildMips();
    return this;
  }

  has(key: string): boolean {
    return key in this.frames;
  }

  // Halved copies of the atlas image (mips[k] is 1/2^k size), built in the
  // background after load. Drawing a big sprite tiny straight from the full
  // image makes the browser filter far more source pixels than it outputs; a
  // near-sized mip is much cheaper. Until a mip is ready the next larger one
  // (or the full image) is used.
  private mips: (CanvasImageSource | undefined)[] = [];

  private buildMips() {
    const img = this.img;
    const step = async (k: number) => {
      if (k > MAX_MIP) return;
      const w = Math.max(1, Math.round(img.naturalWidth / (1 << k)));
      const h = Math.max(1, Math.round(img.naturalHeight / (1 << k)));
      let m: CanvasImageSource;
      try {
        const bmp = await createImageBitmap(img, { resizeWidth: w, resizeHeight: h, resizeQuality: "high" });
        if (bmp.width !== w || bmp.height !== h) throw new Error("resize unsupported");
        m = bmp;
      } catch {
        const c = document.createElement("canvas");
        c.width = w;
        c.height = h;
        const cx = c.getContext("2d")!;
        cx.imageSmoothingQuality = "high";
        cx.drawImage(img, 0, 0, w, h);
        m = c;
      }
      this.mips[k] = m;
      await step(k + 1);
    };
    void step(1);
  }

  /** Draw a frame centered at world (cx,cy), sized in world units. `size`
   *  overrides the natural size (frame / scale) when provided. `devScale` is
   *  device pixels per world unit; when given, a downscaled mip of the atlas is
   *  used if the frame is drawn much smaller than its packed size. */
  drawCentered(
    ctx: CanvasRenderingContext2D,
    key: string,
    cx: number,
    cy: number,
    size?: number,
    alpha = 1,
    devScale = 0
  ): number {
    const f = this.frames[key];
    if (!f) return 0;
    const natW = f.w / this.scale;
    const natH = f.h / this.scale;
    const ratio = size ? size / Math.max(natW, natH) : 1;
    const w = natW * ratio;
    const h = natH * ratio;
    // Largest k with source/2^k still >= the on-screen size (max 2x downscale).
    let k = 0;
    if (devScale > 0) {
      const shrink = f.w / Math.max(1, w * devScale);
      k = Math.min(MAX_MIP, Math.max(0, Math.floor(Math.log2(shrink))));
    }
    if (alpha !== 1) ctx.globalAlpha = alpha;
    while (k > 0 && !this.mips[k]) k--;
    if (k === 0) {
      ctx.drawImage(this.img, f.x, f.y, f.w, f.h, cx - w / 2, cy - h / 2, w, h);
    } else {
      const d = 1 << k;
      ctx.drawImage(this.mips[k]!, f.x / d, f.y / d, f.w / d, f.h / d, cx - w / 2, cy - h / 2, w, h);
    }
    if (alpha !== 1) ctx.globalAlpha = 1;
    return Math.max(w, h);
  }
}

const MAX_MIP = 5;

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

export interface AtlasSet {
  skills: Atlas;
  skillsDisabled: Atlas;
  frame: Atlas;
  mastery: Atlas;
  // ascendancy background art, keyed by lowercase class name
  backgrounds: Record<string, Atlas>;
}

// Classes that have ascendancies (each ships a background-<name> atlas whose
// class<Name>:Class<i> frames are the per-ascendancy background art).
const BG_CLASSES = [
  "witch",
  "duelist",
  "shadow",
  "ranger",
  "warrior",
  "sorceress",
  "huntress",
  "mercenary",
  "monk",
  "druid",
];

export async function loadAtlases(): Promise<AtlasSet> {
  const [skills, skillsDisabled, frame, mastery, ...bgs] = await Promise.all([
    new Atlas().load("skills"),
    new Atlas().load("skills-disabled"),
    new Atlas().load("frame"),
    new Atlas().load("mastery-effect-active"),
    ...BG_CLASSES.map((c) => new Atlas().load(`background-${c}`)),
  ]);
  const backgrounds: Record<string, Atlas> = {};
  BG_CLASSES.forEach((c, i) => (backgrounds[c] = bgs[i]));
  return { skills, skillsDisabled, frame, mastery, backgrounds };
}

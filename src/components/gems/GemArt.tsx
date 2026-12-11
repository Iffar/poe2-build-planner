import { memo } from "react";
import { gemIconUrl, type Attr, type GemDb } from "../../lib/gemDb";

/** A skill gem's own icon, cut from the shared sheet, in an attribute-tinted bezel. */
export const GemIcon = memo(function GemIcon({
  db,
  icon,
  attr,
  size = 48,
}: {
  db: GemDb;
  icon: number;
  attr: Attr;
  size?: number;
}) {
  const S = db.iconSize;
  const cols = db.iconCols;
  const k = size / S;
  const style =
    icon >= 0
      ? {
          width: size,
          height: size,
          backgroundImage: `url(${gemIconUrl()})`,
          backgroundSize: `${cols * S * k}px auto`,
          backgroundPosition: `${-(icon % cols) * S * k}px ${-Math.floor(icon / cols) * S * k}px`,
        }
      : { width: size, height: size };
  return <span className={`gem-icon gem-icon--${attr}`} style={style} aria-hidden />;
});

const FILL: Record<Attr, [string, string, string]> = {
  str: ["#ff8a7a", "#c23a2c", "#5a140e"],
  dex: ["#9ff0a0", "#3fa64c", "#123f19"],
  int: ["#a9c4ff", "#3e64d6", "#121f5a"],
  none: ["#e8e2d4", "#8d877a", "#34312b"],
};

/** A support gem, drawn as a faceted stone in its attribute colour. */
export const SupportStone = memo(function SupportStone({ attr, size = 28 }: { attr: Attr; size?: number }) {
  const [hi, mid, lo] = FILL[attr];
  const id = `sg-${attr}`;
  return (
    <svg className="support-stone" width={size} height={size} viewBox="0 0 32 32" aria-hidden>
      <defs>
        <radialGradient id={id} cx="38%" cy="30%" r="75%">
          <stop offset="0" stopColor={hi} />
          <stop offset="0.55" stopColor={mid} />
          <stop offset="1" stopColor={lo} />
        </radialGradient>
      </defs>
      <path d="M16 2 28 10v12L16 30 4 22V10Z" fill={`url(#${id})`} stroke="rgba(0,0,0,.6)" strokeWidth="1.2" />
      <path d="M16 2v9l12-1M16 11 4 10M16 11l-6 13M16 11l6 13M10 24h12" fill="none" stroke="rgba(255,255,255,.28)" strokeWidth=".8" />
      <path d="M9 8.5 16 4.5" stroke="rgba(255,255,255,.7)" strokeWidth="1.2" strokeLinecap="round" />
    </svg>
  );
});

/** Line-art silhouettes for empty gear slots (original drawings). */
export const SlotGlyph = memo(function SlotGlyph({ slot, size = 40 }: { slot: string; size?: number }) {
  const p: Record<string, JSX.Element> = {
    weapon: <path d="M24 4 28 8 12 24l-3 1 1-3ZM10 22l-4 4M7 19l6 6" />,
    offhand: <path d="M16 4c4 3 8 3 11 3 0 10-4 17-11 21C9 24 5 17 5 7c3 0 7 0 11-3Z" />,
    helmet: <path d="M6 20c0-8 4-14 10-14s10 6 10 14v4h-6v-6h-8v6H6Zm10-14v8" />,
    body: <path d="M11 5h10l5 4-2 6-3-1v13H11V14l-3 1-2-6Z" />,
    gloves: <path d="M11 27V14l-3-4 2-2 3 3V5h2v7-8h2v8-7h2v8-6h2v12l-2 8Z" />,
    boots: <path d="M10 5h7v15l8 3v4H8V20Z" />,
    belt: <path d="M4 13h24v6H4Zm10-1h5v8h-5Z" />,
    amulet: <path d="M8 4c0 6 3 12 8 14 5-2 8-8 8-14M16 18l-4 5 4 5 4-5Z" />,
    ring: <><circle cx="16" cy="18" r="8" /><path d="m13 8 3-4 3 4-3 3Z" /></>,
    flask: <path d="M13 4h6v6l5 8v6a4 4 0 0 1-4 4h-8a4 4 0 0 1-4-4v-6l5-8Zm-4 16h14" />,
    charm: <><circle cx="16" cy="17" r="7" /><path d="M16 4v6M12 6l4 4 4-4" /></>,
  };
  return (
    <svg className="slot-glyph" width={size} height={size} viewBox="0 0 32 32" aria-hidden>
      <g fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" strokeLinecap="round">
        {p[slot] ?? p.charm}
      </g>
    </svg>
  );
});

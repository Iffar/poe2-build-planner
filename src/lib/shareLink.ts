// Compact, URL-safe encoding of a passive build, kept in the page's #hash so
// the address bar is always a shareable link.
//
// Binary layout (v1), all integers big-endian:
//   u8  format version (1)
//   u8  tree version index (see TREE_VERSIONS)
//   u8  class index + 1 (0 = no class)
//   u8  ascendancy id length, then that many ASCII bytes
//   u16 base passive budget
//   u16 main-tree node count, then per node: u16 skill id, u8 weapon-set tag
//   u16 ascendancy node count, then per node: u16 skill id
//   optional: u16 attribute pick count, then per node: u16 skill id, u8 0/1/2
//     (Str/Dex/Int for "+5 to any Attribute" passives). Older links end
//     before it; older decoders ignore it.
//   optional: u16 Weapon Mastery count, then per node: u16 skill id, u8 weapon
//     set 1/2/3 (Master at Arms). Written after the attribute section, which
//     is then always present (count 0 if empty).
//   optional: u16 item-granted passive count (anoints), then u16 skill ids.
//     Written after the Weapon Mastery section, which is then always present.
// The whole thing is base64url-encoded.
import type { SetTag, Tag } from "./buildState";

const FORMAT = 1;
export const TREE_VERSIONS = ["1.0", "0.5"] as const;
export type TreeVersion = (typeof TREE_VERSIONS)[number];

export interface SharedBuild {
  version: TreeVersion;
  selectedClass: number | null;
  selectedAsc: string | null;
  baseBudget: number;
  alloc: Map<string, Tag>;
  ascAlloc: Set<string>;
  attrPicks?: Map<string, AttrPick>;
  ascTags?: Map<string, SetTag>;
  granted?: Set<string>;
}

/** Str / Dex / Int chosen on a "+5 to any Attribute" passive. */
export type AttrPick = 0 | 1 | 2;

const HASH_KEY = "b";

function toB64Url(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromB64Url(s: string): Uint8Array {
  const b64 = s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4);
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function encodeBuild(b: SharedBuild): string {
  const asc = b.selectedAsc ?? "";
  const main = [...b.alloc].filter(([k]) => /^\d+$/.test(k));
  const ascNodes = [...b.ascAlloc].filter((k) => /^\d+$/.test(k));
  const picks = [...(b.attrPicks ?? [])].filter(([k]) => /^\d+$/.test(k) && b.alloc.has(k));
  const tags = [...(b.ascTags ?? [])].filter(([k]) => /^\d+$/.test(k) && b.ascAlloc.has(k));
  const granted = [...(b.granted ?? [])].filter((k) => /^\d+$/.test(k));
  const grantBytes = granted.length ? 2 + granted.length * 2 : 0;
  const tagBytes = tags.length || grantBytes ? 2 + tags.length * 3 : 0;
  const pickBytes = picks.length || tagBytes ? 2 + picks.length * 3 : 0;
  const buf = new Uint8Array(4 + asc.length + 2 + 2 + main.length * 3 + 2 + ascNodes.length * 2 + pickBytes + tagBytes + grantBytes);
  const dv = new DataView(buf.buffer);
  let o = 0;
  dv.setUint8(o++, FORMAT);
  dv.setUint8(o++, Math.max(0, TREE_VERSIONS.indexOf(b.version)));
  dv.setUint8(o++, b.selectedClass == null ? 0 : b.selectedClass + 1);
  dv.setUint8(o++, asc.length);
  for (let i = 0; i < asc.length; i++) dv.setUint8(o++, asc.charCodeAt(i) & 0x7f);
  dv.setUint16(o, b.baseBudget); o += 2;
  dv.setUint16(o, main.length); o += 2;
  for (const [k, tag] of main) {
    dv.setUint16(o, parseInt(k, 10)); o += 2;
    dv.setUint8(o++, tag);
  }
  dv.setUint16(o, ascNodes.length); o += 2;
  for (const k of ascNodes) {
    dv.setUint16(o, parseInt(k, 10)); o += 2;
  }
  if (pickBytes) {
    dv.setUint16(o, picks.length); o += 2;
    for (const [k, a] of picks) {
      dv.setUint16(o, parseInt(k, 10)); o += 2;
      dv.setUint8(o++, a);
    }
  }
  if (tagBytes) {
    dv.setUint16(o, tags.length); o += 2;
    for (const [k, t] of tags) {
      dv.setUint16(o, parseInt(k, 10)); o += 2;
      dv.setUint8(o++, t);
    }
  }
  if (grantBytes) {
    dv.setUint16(o, granted.length); o += 2;
    for (const k of granted) {
      dv.setUint16(o, parseInt(k, 10)); o += 2;
    }
  }
  return toB64Url(buf);
}

/** Returns null for anything that isn't a well-formed v1 code. */
export function decodeBuild(code: string): SharedBuild | null {
  try {
    const buf = fromB64Url(code);
    const dv = new DataView(buf.buffer);
    let o = 0;
    if (dv.getUint8(o++) !== FORMAT) return null;
    const version = TREE_VERSIONS[dv.getUint8(o++)];
    if (!version) return null;
    const cls = dv.getUint8(o++);
    const ascLen = dv.getUint8(o++);
    let asc = "";
    for (let i = 0; i < ascLen; i++) asc += String.fromCharCode(dv.getUint8(o++));
    const baseBudget = dv.getUint16(o); o += 2;
    const alloc = new Map<string, Tag>();
    const n = dv.getUint16(o); o += 2;
    for (let i = 0; i < n; i++) {
      const id = dv.getUint16(o); o += 2;
      const tag = dv.getUint8(o++);
      alloc.set(String(id), (tag <= 3 ? tag : 0) as Tag);
    }
    const ascAlloc = new Set<string>();
    const m = dv.getUint16(o); o += 2;
    for (let i = 0; i < m; i++) {
      ascAlloc.add(String(dv.getUint16(o))); o += 2;
    }
    const attrPicks = new Map<string, AttrPick>();
    if (o + 2 <= buf.length) {
      const c = dv.getUint16(o); o += 2;
      for (let i = 0; i < c; i++) {
        const id = String(dv.getUint16(o)); o += 2;
        const a = dv.getUint8(o++);
        if (a <= 2 && alloc.has(id)) attrPicks.set(id, a as AttrPick);
      }
    }
    const ascTags = new Map<string, SetTag>();
    if (o + 2 <= buf.length) {
      const c = dv.getUint16(o); o += 2;
      for (let i = 0; i < c; i++) {
        const id = String(dv.getUint16(o)); o += 2;
        const t = dv.getUint8(o++);
        if (t >= 1 && t <= 3 && ascAlloc.has(id)) ascTags.set(id, t as SetTag);
      }
    }
    const granted = new Set<string>();
    if (o + 2 <= buf.length) {
      const c = dv.getUint16(o); o += 2;
      for (let i = 0; i < c; i++) {
        granted.add(String(dv.getUint16(o))); o += 2;
      }
    }
    return {
      version,
      selectedClass: cls === 0 ? null : cls - 1,
      selectedAsc: asc || null,
      baseBudget,
      alloc,
      ascAlloc,
      attrPicks,
      ascTags,
      granted,
    };
  } catch {
    return null;
  }
}

export function readBuildFromHash(hash = window.location.hash): SharedBuild | null {
  const params = new URLSearchParams(hash.replace(/^#/, ""));
  const code = params.get(HASH_KEY);
  return code ? decodeBuild(code) : null;
}

/** Keep the address bar in sync without adding history entries. */
export function writeBuildToHash(b: SharedBuild | null): void {
  const url = new URL(window.location.href);
  url.hash = b ? `${HASH_KEY}=${encodeBuild(b)}` : "";
  try {
    window.history.replaceState(null, "", url.toString());
  } catch {
    // Some embedded/sandboxed frames refuse history writes; the build still
    // works, it just can't be mirrored into the address bar there.
  }
}

export function isEmptyBuild(b: SharedBuild): boolean {
  return b.selectedClass == null && b.alloc.size === 0 && b.ascAlloc.size === 0;
}

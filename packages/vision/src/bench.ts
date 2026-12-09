// The item bench (S21): the column of ten slots at the left edge of the game.
// Each slot's icon is compared with the icons Tencent serves for the season's
// items; two or more of one item show as one icon with a count in a yellow badge.
// Measured on 3840x2160: the column keeps to the left edge and scales with the
// height of the client area.

import { decodePng } from "./png.ts";
import { crop, type Pixels } from "./pixels.ts";
import type { Rect, Size } from "./hud.ts";
import type { Reader } from "./reader.ts";

export type BenchSlot = { kind: "item"; itemId: string; count: number } | { kind: "empty" } | { kind: "other" };

/** The season's item icons, ready to compare with. */
export interface Icons {
  ids: string[];
  features: Float32Array[];
}

const SLOTS = 10;
const LEFT = 26;
const TOP = 528;
const SIZE = 78;
const PITCH = 108;

/** The part of the client area to look at: the ten slots, and nothing around them. */
export function benchArea(client: Size): Rect {
  const k = client.height / 2160;
  const left = Math.trunc(LEFT * k);
  const top = Math.trunc(TOP * k);
  return {
    left,
    top,
    width: Math.ceil((LEFT + SIZE) * k) - left,
    height: Math.ceil((TOP + PITCH * (SLOTS - 1) + SIZE) * k) - top,
  };
}

const GRID = 16;
/** The count badge sits in the top-left corner: leave that part out of the comparison. */
const BADGE_CELLS = 6;
/** The slot's frame shows at its edges. */
const INSET = 0.04;

/**
 * An icon as a small grid of colors, its mean and spread taken out so that a
 * dimmed bench still compares. The badge corner is left out.
 */
function feature(p: Pixels, inset: number): Float32Array {
  const sums = new Float64Array(GRID * GRID * 3);
  const counts = new Uint32Array(GRID * GRID);
  const x0 = Math.round(p.width * inset);
  const y0 = Math.round(p.height * inset);
  const w = p.width - 2 * x0;
  const h = p.height - 2 * y0;
  for (let y = 0; y < h; y++) {
    const gy = Math.floor((y * GRID) / h);
    for (let x = 0; x < w; x++) {
      const cell = gy * GRID + Math.floor((x * GRID) / w);
      const i = ((y0 + y) * p.width + x0 + x) * 4;
      for (let c = 0; c < 3; c++) sums[cell * 3 + c]! += p.data[i + c]!;
      counts[cell]!++;
    }
  }
  const values: number[] = [];
  for (let gy = 0; gy < GRID; gy++) {
    for (let gx = 0; gx < GRID; gx++) {
      if (gx < BADGE_CELLS && gy < BADGE_CELLS) continue;
      const cell = gy * GRID + gx;
      for (let c = 0; c < 3; c++) values.push(sums[cell * 3 + c]! / Math.max(1, counts[cell]!));
    }
  }
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  const spread = Math.sqrt(values.reduce((a, b) => a + (b - mean) ** 2, 0) / values.length) || 1;
  return Float32Array.from(values, (v) => (v - mean) / spread);
}

/** Icons as Tencent serves them: PNG, drawn over the black of an empty slot. Ones that do not decode are left out. */
export function iconSet(icons: Iterable<readonly [id: string, png: Uint8Array]>): Icons {
  const set: Icons = { ids: [], features: [] };
  for (const [id, png] of icons) {
    let p: Pixels;
    try {
      p = decodePng(png);
    } catch {
      continue;
    }
    const data = new Uint8Array(p.data.length);
    for (let i = 0; i < data.length; i += 4) {
      const alpha = p.data[i + 3]! / 255;
      for (let c = 0; c < 3; c++) data[i + c] = Math.round(p.data[i + c]! * alpha);
      data[i + 3] = 255;
    }
    set.ids.push(id);
    set.features.push(feature({ ...p, data }, 0));
  }
  return set;
}

/** Same icon: well under this. Scenery where the bench should be: about 1 and more. */
const MAX_DISTANCE = 0.4;

function closest(f: Float32Array, icons: Icons): { id: string; distance: number } | null {
  let best: { id: string; distance: number } | null = null;
  icons.features.forEach((g, n) => {
    let sum = 0;
    for (let i = 0; i < f.length; i++) sum += (f[i]! - g[i]!) ** 2;
    const distance = sum / f.length;
    if (!best || distance < best.distance) best = { id: icons.ids[n]!, distance };
  });
  return best;
}

/** An empty slot is black. */
function isEmpty(p: Pixels): boolean {
  let sum = 0;
  let squares = 0;
  const n = p.width * p.height * 3;
  for (let i = 0; i < p.data.length; i += 4) {
    for (let c = 0; c < 3; c++) {
      sum += p.data[i + c]!;
      squares += p.data[i + c]! ** 2;
    }
  }
  const mean = sum / n;
  return mean < 14 && Math.sqrt(squares / n - mean ** 2) < 10;
}

const isYellow = (p: Pixels, i: number) => p.data[i + 2]! > 190 && p.data[i + 1]! > 150 && p.data[i]! < 90;

/** The yellow badge with the count, cropped to it; null if the slot has none. */
function badge(p: Pixels): Pixels | null {
  const w = Math.round(p.width * 0.5);
  const h = Math.round(p.height * 0.42);
  let yellow = 0;
  let right = 0;
  let bottom = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!isYellow(p, (y * p.width + x) * 4)) continue;
      yellow++;
      right = Math.max(right, x);
      bottom = Math.max(bottom, y);
    }
  }
  return yellow > w * h * 0.3 ? crop(p, 0, 0, right + 1, bottom + 1) : null;
}

/** Slots that must be either empty or a known icon for the bench to be taken as there. */
const MIN_KNOWN = 7;

/**
 * Reads the item bench from the captured column. Null when it is not there
 * (carousel, a scene in front, loading): the items are then unknown, not none.
 */
export async function readBench(client: Size, pixels: Pixels, icons: Icons, reader: Reader): Promise<BenchSlot[] | null> {
  const area = benchArea(client);
  const k = client.height / 2160;
  const slots = Array.from({ length: SLOTS }, (_, i) => {
    const left = Math.round(LEFT * k) - area.left;
    const top = Math.round((TOP + PITCH * i) * k) - area.top;
    const size = Math.round(SIZE * k);
    return crop(pixels, left, top, size, size);
  });
  const read = slots.map((p): BenchSlot | { kind: "item"; itemId: string; badge: Pixels | null } => {
    if (p.width === 0 || p.height === 0) return { kind: "other" };
    if (isEmpty(p)) return { kind: "empty" };
    const best = closest(feature(p, INSET), icons);
    return best && best.distance < MAX_DISTANCE ? { kind: "item", itemId: best.id, badge: badge(p) } : { kind: "other" };
  });
  if (read.filter((s) => s.kind !== "other").length < MIN_KNOWN) return null;
  const badges = read.flatMap((s) => ("badge" in s && s.badge ? [s.badge] : []));
  const counts = badges.length ? await reader.read(badges) : [];
  let next = 0;
  return read.map((s) => {
    if (!("badge" in s)) return s;
    // A badge is only shown for two or more.
    const count = s.badge ? Math.max(2, Number(/^\d{1,2}$/.exec(counts[next++]!.text.trim())?.[0] ?? 2)) : 1;
    return { kind: "item", itemId: s.itemId, count };
  });
}

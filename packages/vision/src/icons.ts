// Finding item icons anywhere in a picture (S36): a guide's picture puts small
// item icons next to the units, at a size and place of its own. Every square
// window of a range of sizes is compared with the season's icons, first as a
// coarse grid of colors (cheap, from sums over the picture), then the closest
// ones again as the finer grid the item bench uses (bench.ts), nudged a little
// to sit on the icon. A window is an icon when it is close to one item and
// clearly closer to it than to any other.

import { decodePng } from "./png.ts";
import type { Box } from "./detect.ts";
import { enlarge, type Pixels } from "./pixels.ts";

export interface IconLibrary {
  ids: string[];
  coarse: Float32Array[];
  fine: Float32Array[];
}

export interface IconMatch {
  id: string;
  box: Box;
  /** Mean squared difference of the normalized grids: 0 is the same picture. */
  distance: number;
  /** How much closer than the next item. */
  margin: number;
}

const COARSE = 6;
const FINE = 16;
/** Icons are drawn with a frame or rounded corners: the edge is left out. */
const INSET = 0.08;

/** Sums of each channel over the picture, to take any rectangle's mean at once. */
interface Sums {
  width: number;
  height: number;
  channels: Uint32Array[];
}

function sums(p: Pixels): Sums {
  const w = p.width + 1;
  const channels = [0, 1, 2].map(() => new Uint32Array(w * (p.height + 1)));
  for (let y = 0; y < p.height; y++) {
    const row = [0, 0, 0];
    for (let x = 0; x < p.width; x++) {
      const i = (y * p.width + x) * 4;
      for (let c = 0; c < 3; c++) {
        row[c]! += p.data[i + c]!;
        channels[c]![(y + 1) * w + x + 1] = channels[c]![y * w + x + 1]! + row[c]!;
      }
    }
  }
  return { width: p.width, height: p.height, channels };
}

/** The window's grid of mean colors, its mean and spread taken out; null for a flat window. */
function grid(s: Sums, left: number, top: number, size: number, cells: number): Float32Array | null {
  const w = s.width + 1;
  const inset = size * INSET;
  const x0 = left + inset;
  const y0 = top + inset;
  const step = (size - 2 * inset) / cells;
  const values = new Float32Array(cells * cells * 3);
  let total = 0;
  for (let gy = 0; gy < cells; gy++) {
    const ya = Math.round(y0 + gy * step);
    const yb = Math.max(ya + 1, Math.round(y0 + (gy + 1) * step));
    for (let gx = 0; gx < cells; gx++) {
      const xa = Math.round(x0 + gx * step);
      const xb = Math.max(xa + 1, Math.round(x0 + (gx + 1) * step));
      const area = (xb - xa) * (yb - ya);
      for (let c = 0; c < 3; c++) {
        const t = s.channels[c]!;
        // The sums of a large picture wrap around; what they differ by does not.
        const v = ((t[yb * w + xb]! - t[ya * w + xb]! - t[yb * w + xa]! + t[ya * w + xa]!) >>> 0) / area;
        values[(gy * cells + gx) * 3 + c] = v;
        total += v;
      }
    }
  }
  const mean = total / values.length;
  let spread = 0;
  for (const v of values) spread += (v - mean) ** 2;
  spread = Math.sqrt(spread / values.length);
  if (spread < 12) return null;
  for (let i = 0; i < values.length; i++) values[i] = (values[i]! - mean) / spread;
  return values;
}

/** The season's item icons as Tencent serves them (PNG), over black. Ones that do not decode are left out. */
export function iconLibrary(icons: Iterable<readonly [id: string, png: Uint8Array]>): IconLibrary {
  const lib: IconLibrary = { ids: [], coarse: [], fine: [] };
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
    const s = sums({ ...p, data });
    const size = Math.min(p.width, p.height);
    const coarse = grid(s, 0, 0, size, COARSE);
    const fine = grid(s, 0, 0, size, FINE);
    if (!coarse || !fine) continue;
    lib.ids.push(id);
    lib.coarse.push(coarse);
    lib.fine.push(fine);
  }
  return lib;
}

function distance(a: Float32Array, b: Float32Array): number {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += (a[i]! - b[i]!) ** 2;
  return sum / a.length;
}

/** The closest and the next closest item that is not the same picture. */
function closest(f: Float32Array, features: Float32Array[], ids: string[]): { id: string; distance: number; next: number } {
  let best = -1;
  let bestD = Infinity;
  let nextD = Infinity;
  for (let n = 0; n < features.length; n++) {
    const d = distance(f, features[n]!);
    if (d < bestD) {
      nextD = bestD;
      bestD = d;
      best = n;
    } else if (d < nextD) nextD = d;
  }
  return { id: ids[best] ?? "", distance: bestD, next: nextD };
}

export interface FindOptions {
  /** Smallest and largest icon side to look for, in pixels of the picture. */
  minSize?: number;
  maxSize?: number;
}

const COARSE_MAX = 0.55;
const FINE_MAX = 0.12;
/** In line with icons already found, at their size, a blurrier one counts too, if nothing else comes near. */
const LINE_MAX = 0.3;
const LINE_MARGIN = 0.8;
const MIN_MARGIN = 0.04;
/** Along a row or column of found icons, a window this close is worth a closer look. */
const NEAR_LINE = 0.9;

/** Below this an icon has too few pixels to lay the fine grid on: the picture is looked at enlarged. */
const CLEAR_SIZE = 32;

/** Item icons in the picture, best first; overlapping finds keep the closer. */
export function findIcons(picture: Pixels, lib: IconLibrary, opts: FindOptions = {}): IconMatch[] {
  if (!lib.ids.length) return [];
  const times = (opts.minSize ?? 24) < CLEAR_SIZE ? 2 : 1;
  if (times === 1) return search(picture, lib, opts);
  const down = (n: number) => Math.round(n / times);
  return search(enlarge(picture, times), lib, { minSize: (opts.minSize ?? 24) * times, maxSize: (opts.maxSize ?? 160) * times })
    .map((m) => ({ ...m, box: { left: down(m.box.left), top: down(m.box.top), width: down(m.box.width), height: down(m.box.height) } }));
}

function search(image: Pixels, lib: IconLibrary, opts: FindOptions): IconMatch[] {
  const s = sums(image);
  const minSize = opts.minSize ?? 24;
  const maxSize = Math.min(opts.maxSize ?? 160, image.width, image.height);
  const candidates: { left: number; top: number; size: number; distance: number }[] = [];
  for (let size = minSize; size <= maxSize; size = Math.round(size * 1.15)) {
    const stride = Math.max(2, Math.round(size / 5));
    for (let top = 0; top + size <= image.height; top += stride) {
      for (let left = 0; left + size <= image.width; left += stride) {
        const distance = coarse(s, lib, left, top, size);
        if (distance < COARSE_MAX) candidates.push({ left, top, size, distance });
      }
    }
  }
  candidates.sort((a, b) => a.distance - b.distance);
  const kept: typeof candidates = [];
  for (const c of candidates) {
    // Only a window of about the same size, on about the same spot, is the same find.
    if (kept.some((k) => Math.abs(k.size - c.size) < 0.2 * c.size && overlap(k, c) > 0.5)) continue;
    kept.push(c);
    if (kept.length >= 600) break;
  }
  const found: IconMatch[] = [];
  const take = (c: { left: number; top: number; size: number }, inLine = false) => {
    const settled = settle(s, image, lib, c);
    if (!settled) return;
    const sits = inLine && Math.abs(settled.box.width - c.size) <= Math.max(2, 0.15 * c.size);
    if (!(settled.distance < FINE_MAX && settled.margin > MIN_MARGIN) && !(sits && settled.distance < LINE_MAX && settled.margin > LINE_MARGIN * settled.distance)) return;
    if (found.some((f) => f.id === settled.id && overlap(square(f.box), square(settled.box)) > 0.5)) return;
    found.push(settled);
  };
  for (const c of kept) take(c);
  // Icons come in rows and columns of one size: look along those of each find for the ones the coarse pass missed.
  const lines = new Set<string>();
  for (let i = 0; i < found.length; i++) {
    const { left, top, width: size } = found[i]!.box;
    const step = Math.max(2, Math.round(size / 8));
    const row = `r${Math.round(top / (size / 3))}:${size}`;
    const column = `c${Math.round(left / (size / 3))}:${size}`;
    if (!lines.has(row)) {
      lines.add(row);
      for (let x = left % step; x + size <= image.width; x += step) {
        if (!found.some((f) => overlap(square(f.box), { left: x, top, size }) > 0.3) && coarse(s, lib, x, top, size, NEAR_LINE) < NEAR_LINE) take({ left: x, top, size }, true);
      }
    }
    if (!lines.has(column)) {
      lines.add(column);
      for (let y = top % step; y + size <= image.height; y += step) {
        if (!found.some((f) => overlap(square(f.box), { left, top: y, size }) > 0.3) && coarse(s, lib, left, y, size, NEAR_LINE) < NEAR_LINE) take({ left, top: y, size }, true);
      }
    }
  }
  found.sort((a, b) => a.distance - b.distance);
  const out: IconMatch[] = [];
  for (const f of found) {
    if (out.some((o) => overlap(square(o.box), square(f.box)) > 0.2)) continue;
    out.push(f);
  }
  return out;
}

/** How close the window is to the closest icon, coarsely; Infinity when past the limit. */
function coarse(s: Sums, lib: IconLibrary, left: number, top: number, size: number, limit = COARSE_MAX): number {
  const f = grid(s, left, top, size, COARSE);
  if (!f) return Infinity;
  // Most windows are far from every icon: stop adding up once past the limit.
  let best = limit * f.length;
  for (const g of lib.coarse) {
    let sum = 0;
    for (let i = 0; i < f.length && sum < best; i++) sum += (f[i]! - g[i]!) ** 2;
    if (sum < best) best = sum;
  }
  return best < limit * f.length ? best / f.length : Infinity;
}

const square = (b: Box) => ({ left: b.left, top: b.top, size: b.width });

/** The window moved and resized, a step at a time, onto the item it looks most like. */
function settle(s: Sums, image: Pixels, lib: IconLibrary, c: { left: number; top: number; size: number }): IconMatch | null {
  const start = grid(s, c.left, c.top, c.size, FINE);
  if (!start) return null;
  // The few items it could be, as it stands.
  const near = lib.fine.map((g, n) => [n, distance(start, g)] as const).sort((a, b) => a[1] - b[1]).slice(0, 3).map(([n]) => n);
  const score = (left: number, top: number, size: number) => {
    if (left < 0 || top < 0 || left + size > image.width || top + size > image.height) return Infinity;
    const f = grid(s, left, top, size, FINE);
    return f ? Math.min(...near.map((n) => distance(f, lib.fine[n]!))) : Infinity;
  };
  let at = { left: c.left, top: c.top, size: c.size, d: score(c.left, c.top, c.size) };
  for (let step = Math.max(1, Math.round(c.size / 8)); step >= 1; step = step === 1 ? 0 : Math.max(1, Math.floor(step / 2))) {
    for (let moved = true, rounds = 0; moved && rounds < 6; rounds++) {
      moved = false;
      for (const [dx, dy, ds] of [[-step, 0, 0], [step, 0, 0], [0, -step, 0], [0, step, 0], [0, 0, -step], [0, 0, step], [-step, -step, 2 * step], [0, 0, 2 * step]] as const) {
        const size = at.size + ds;
        if (size < 8) continue;
        const left = at.left + dx - (ds > 0 && dx === 0 && dy === 0 ? Math.round(ds / 2) : 0);
        const top = at.top + dy - (ds > 0 && dx === 0 && dy === 0 ? Math.round(ds / 2) : 0);
        const d = score(left, top, size);
        if (d < at.d) {
          at = { left, top, size, d };
          moved = true;
        }
      }
    }
  }
  const f = grid(s, at.left, at.top, at.size, FINE);
  if (!f) return null;
  const m = closest(f, lib.fine, lib.ids);
  return { id: m.id, box: { left: at.left, top: at.top, width: at.size, height: at.size }, distance: m.distance, margin: m.next - m.distance };
}

/** Shared area over the smaller square's area. */
function overlap(a: { left: number; top: number; size: number }, b: { left: number; top: number; size: number }): number {
  const w = Math.min(a.left + a.size, b.left + b.size) - Math.max(a.left, b.left);
  const h = Math.min(a.top + a.size, b.top + b.size) - Math.max(a.top, b.top);
  return w > 0 && h > 0 ? (w * h) / Math.min(a.size, b.size) ** 2 : 0;
}

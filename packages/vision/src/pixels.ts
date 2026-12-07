/** 8-bit BGRA rows from the top, as Windows hands out screen pixels. */
export interface Pixels {
  width: number;
  height: number;
  data: Uint8Array;
}

/** Part of an image; what lies outside it is cut off. */
export function crop(p: Pixels, left: number, top: number, width: number, height: number): Pixels {
  const x0 = Math.max(0, left);
  const y0 = Math.max(0, top);
  const w = Math.max(0, Math.min(p.width, left + width) - x0);
  const h = Math.max(0, Math.min(p.height, top + height) - y0);
  const data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    const from = ((y0 + y) * p.width + x0) * 4;
    data.set(p.data.subarray(from, from + w * 4), y * w * 4);
  }
  return { width: w, height: h, data };
}

export function isBright(p: Pixels, x: number, y: number): boolean {
  const i = (y * p.width + x) * 4;
  return p.data[i]! + p.data[i + 1]! + p.data[i + 2]! > 450;
}

/** Same size and same pixels. */
export function samePixels(a: Pixels, b: Pixels): boolean {
  return a.width === b.width && a.height === b.height && Buffer.compare(a.data, b.data) === 0;
}

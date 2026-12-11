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

/** Scaled down, averaging the pixels each new one covers, so that the longer side is at most `limit`; as it is if already smaller. */
export function shrink(p: Pixels, limit: number): Pixels {
  const k = limit / Math.max(p.width, p.height);
  if (k >= 1) return p;
  const width = Math.max(1, Math.round(p.width * k));
  const height = Math.max(1, Math.round(p.height * k));
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    const y0 = Math.floor((y * p.height) / height);
    const y1 = Math.max(y0 + 1, Math.floor(((y + 1) * p.height) / height));
    for (let x = 0; x < width; x++) {
      const x0 = Math.floor((x * p.width) / width);
      const x1 = Math.max(x0 + 1, Math.floor(((x + 1) * p.width) / width));
      const sum = [0, 0, 0, 0];
      for (let sy = y0; sy < y1; sy++) {
        for (let sx = x0; sx < x1; sx++) {
          const i = (sy * p.width + sx) * 4;
          for (let c = 0; c < 4; c++) sum[c]! += p.data[i + c]!;
        }
      }
      const n = (y1 - y0) * (x1 - x0);
      for (let c = 0; c < 4; c++) data[(y * width + x) * 4 + c] = Math.round(sum[c]! / n);
    }
  }
  return { width, height, data };
}

/** Scaled up by a whole number, the colors in between blended. */
export function enlarge(p: Pixels, times: number): Pixels {
  if (times <= 1) return p;
  const width = p.width * times;
  const height = p.height * times;
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    const sy = Math.min(p.height - 1, Math.max(0, (y + 0.5) / times - 0.5));
    const y0 = Math.floor(sy);
    const y1 = Math.min(p.height - 1, y0 + 1);
    for (let x = 0; x < width; x++) {
      const sx = Math.min(p.width - 1, Math.max(0, (x + 0.5) / times - 0.5));
      const x0 = Math.floor(sx);
      const x1 = Math.min(p.width - 1, x0 + 1);
      const [fx, fy] = [sx - x0, sy - y0];
      const [a, b, c, d] = [(y0 * p.width + x0) * 4, (y0 * p.width + x1) * 4, (y1 * p.width + x0) * 4, (y1 * p.width + x1) * 4];
      const o = (y * width + x) * 4;
      for (let k = 0; k < 4; k++) {
        data[o + k] = Math.round((p.data[a + k]! * (1 - fx) + p.data[b + k]! * fx) * (1 - fy) + (p.data[c + k]! * (1 - fx) + p.data[d + k]! * fx) * fy);
      }
    }
  }
  return { width, height, data };
}

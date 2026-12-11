// Just enough PNG for the item icons Tencent serves and the pictures a guide is
// imported from (S36): 8-bit, not interlaced; and writing one, to hand a picture
// to the multimodal model. The screen process has no image library and needs
// none for more.

import { crc32, deflateSync, inflateSync } from "node:zlib";
import type { Pixels } from "./pixels.ts";

const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** The image as BGRA, like screen pixels. Throws on what it cannot read. */
export function decodePng(file: Uint8Array): Pixels {
  if (!SIGNATURE.every((b, i) => file[i] === b)) throw new Error("not a PNG");
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength);
  let width = 0;
  let height = 0;
  let channels = 0;
  let color = 0;
  let palette: Uint8Array | null = null;
  let alphas: Uint8Array | null = null;
  const parts: Uint8Array[] = [];
  for (let at = 8; at + 8 <= file.length;) {
    const length = view.getUint32(at);
    const type = String.fromCharCode(...file.subarray(at + 4, at + 8));
    const body = file.subarray(at + 8, at + 8 + length);
    if (type === "IHDR") {
      width = view.getUint32(at + 8);
      height = view.getUint32(at + 12);
      const [depth, kind, , , interlace] = body.subarray(8, 13);
      color = kind!;
      channels = ({ 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 } as Record<number, number>)[color] ?? 0;
      if (depth !== 8 || !channels || interlace !== 0) throw new Error(`PNG of depth ${depth}, color ${color}, interlace ${interlace}`);
    } else if (type === "PLTE") palette = body;
    else if (type === "tRNS") alphas = body;
    else if (type === "IDAT") parts.push(body);
    else if (type === "IEND") break;
    at += 12 + length;
  }
  if (!channels) throw new Error("PNG without a header");
  const raw = inflateSync(Buffer.concat(parts));
  const stride = width * channels;
  const rows = new Uint8Array(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)]!;
    const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    const out = rows.subarray(y * stride, (y + 1) * stride);
    const prior = y > 0 ? rows.subarray((y - 1) * stride, y * stride) : null;
    for (let x = 0; x < stride; x++) {
      const a = x >= channels ? out[x - channels]! : 0;
      const b = prior ? prior[x]! : 0;
      const c = prior && x >= channels ? prior[x - channels]! : 0;
      out[x] = (line[x]! + unfilter(filter, a, b, c)) & 0xff;
    }
  }
  const data = new Uint8Array(width * height * 4);
  if (color === 3 && !palette) throw new Error("PNG without a palette");
  for (let i = 0, j = 0; i < data.length; i += 4, j += channels) {
    let [r, g, b, a] = [rows[j]!, rows[j + 1]!, rows[j + 2]!, 255];
    if (color === 6) a = rows[j + 3]!;
    else if (color === 0 || color === 4) [g, b, a] = [r, r, color === 4 ? rows[j + 1]! : 255];
    else if (color === 3) [r, g, b, a] = [palette![r * 3]!, palette![r * 3 + 1]!, palette![r * 3 + 2]!, alphas?.[r] ?? 255];
    data[i] = b;
    data[i + 1] = g;
    data[i + 2] = r;
    data[i + 3] = a;
  }
  return { width, height, data };
}

/** The image as an RGB PNG, alpha dropped. */
export function encodePng(p: Pixels): Uint8Array {
  const stride = p.width * 3 + 1;
  const raw = new Uint8Array(stride * p.height);
  for (let y = 0; y < p.height; y++) {
    for (let x = 0; x < p.width; x++) {
      const i = (y * p.width + x) * 4;
      const o = y * stride + 1 + x * 3;
      raw[o] = p.data[i + 2]!;
      raw[o + 1] = p.data[i + 1]!;
      raw[o + 2] = p.data[i]!;
    }
  }
  const header = new Uint8Array(13);
  const view = new DataView(header.buffer);
  view.setUint32(0, p.width);
  view.setUint32(4, p.height);
  header.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from(SIGNATURE), chunk("IHDR", header), chunk("IDAT", deflateSync(raw)), chunk("IEND", new Uint8Array(0))]);
}

function chunk(type: string, body: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + body.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, body.length);
  out.set(Buffer.from(type, "latin1"), 4);
  out.set(body, 8);
  view.setUint32(8 + body.length, crc32(out.subarray(4, 8 + body.length)));
  return out;
}

function unfilter(filter: number, a: number, b: number, c: number): number {
  switch (filter) {
    case 0:
      return 0;
    case 1:
      return a;
    case 2:
      return b;
    case 3:
      return (a + b) >> 1;
    case 4: {
      const p = a + b - c;
      const [pa, pb, pc] = [Math.abs(p - a), Math.abs(p - b), Math.abs(p - c)];
      return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
    }
    default:
      throw new Error(`PNG filter ${filter}`);
  }
}

// Text detection with PP-OCRv5 mobile (Apache-2.0; S36): where the lines of
// text are in a picture, so that each can be read by the recognizer. The model
// gives the chance that a pixel is text; joined pixels above a threshold make a
// line, grown a little to take in the edges of the characters (as PaddleOCR's
// "DB" post-processing does). Lines are taken as level boxes: guides are drawn
// level, and a level box is what the recognizer reads.

import type { InferenceSession } from "onnxruntime-web";
import { crop, type Pixels } from "./pixels.ts";
import type { Reader, Text, WasmPaths } from "./reader.ts";

export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface Line extends Text {
  box: Box;
}

export interface Detector {
  /** Lines of text, top to bottom, then left to right. */
  detect(image: Pixels): Promise<Box[]>;
}

/** The model sees the picture at most this many pixels on its longer side: small labels need it. */
const LIMIT = 1920;
const THRESHOLD = 0.3;
const BOX_THRESHOLD = 0.5;
const UNCLIP = 1.6;
const MIN_SIDE = 3;

export async function createDetector(model: Uint8Array, wasmPaths?: WasmPaths): Promise<Detector> {
  const ort = await import("onnxruntime-web");
  ort.env.wasm.numThreads = 1;
  if (wasmPaths) ort.env.wasm.wasmPaths = wasmPaths;
  const session = await ort.InferenceSession.create(model, { executionProviders: ["wasm"] });
  return {
    async detect(image) {
      const scale = Math.min(2, LIMIT / Math.max(image.width, image.height));
      const width = Math.max(32, Math.round((image.width * scale) / 32) * 32);
      const height = Math.max(32, Math.round((image.height * scale) / 32) * 32);
      const feeds: InferenceSession.FeedsType = {
        [session.inputNames[0]!]: new ort.Tensor("float32", input(image, width, height), [1, 3, height, width]),
      };
      const output = (await session.run(feeds))[session.outputNames[0]!]!;
      return boxes(output.data as Float32Array, width, height).map((b) => {
        const kx = image.width / width;
        const ky = image.height / height;
        const left = Math.max(0, Math.floor(b.left * kx));
        const top = Math.max(0, Math.floor(b.top * ky));
        return {
          left,
          top,
          width: Math.min(image.width, Math.ceil((b.left + b.width) * kx)) - left,
          height: Math.min(image.height, Math.ceil((b.top + b.height) * ky)) - top,
        };
      });
    },
  };
}

/** Resized to the model's size, RGB planes scaled to -1..1. */
function input(p: Pixels, width: number, height: number): Float32Array {
  const data = new Float32Array(3 * width * height);
  const plane = width * height;
  for (let y = 0; y < height; y++) {
    const sy = Math.min(p.height - 1, Math.floor(((y + 0.5) * p.height) / height));
    for (let x = 0; x < width; x++) {
      const sx = Math.min(p.width - 1, Math.floor(((x + 0.5) * p.width) / width));
      const i = (sy * p.width + sx) * 4;
      const o = y * width + x;
      // BGRA in, BGR out, as PaddleOCR feeds OpenCV's pixels.
      data[o] = p.data[i]! / 127.5 - 1;
      data[plane + o] = p.data[i + 1]! / 127.5 - 1;
      data[2 * plane + o] = p.data[i + 2]! / 127.5 - 1;
    }
  }
  return data;
}

/** Joined pixels above the threshold, each grown by its area over its perimeter. */
export function boxes(map: Float32Array, width: number, height: number): Box[] {
  const label = new Int32Array(width * height).fill(-1);
  const found: Box[] = [];
  const stack: number[] = [];
  for (let start = 0; start < map.length; start++) {
    if (map[start]! <= THRESHOLD || label[start] !== -1) continue;
    let [x0, y0, x1, y1, sum, count] = [width, height, 0, 0, 0, 0];
    label[start] = found.length;
    stack.push(start);
    while (stack.length) {
      const at = stack.pop()!;
      const x = at % width;
      const y = (at - x) / width;
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y);
      sum += map[at]!;
      count++;
      for (const next of [x > 0 ? at - 1 : -1, x < width - 1 ? at + 1 : -1, y > 0 ? at - width : -1, y < height - 1 ? at + width : -1]) {
        if (next >= 0 && label[next] === -1 && map[next]! > THRESHOLD) {
          label[next] = found.length;
          stack.push(next);
        }
      }
    }
    const w = x1 - x0 + 1;
    const h = y1 - y0 + 1;
    if (Math.min(w, h) < MIN_SIDE || sum / count < BOX_THRESHOLD) {
      found.push({ left: 0, top: 0, width: 0, height: 0 });
      continue;
    }
    const grow = (w * h * UNCLIP) / (2 * (w + h));
    found.push({ left: x0 - grow, top: y0 - grow, width: w + 2 * grow, height: h + 2 * grow });
  }
  return found
    .filter((b) => b.width > 0)
    .sort((a, b) => a.top + a.height / 2 - (b.top + b.height / 2) || a.left - b.left);
}

/** How many lines go to the recognizer at once: it pads them all to the widest. */
const BATCH = 8;
/** From this height over width on, a box may be a name written downwards. */
const TALL = 1.35;

/** Characters written downwards, cut apart and laid side by side: the recognizer reads only level lines. */
export function laidLevel(p: Pixels, count: number): Pixels {
  const height = Math.floor(p.height / count);
  const data = new Uint8Array(p.width * count * height * 4);
  for (let n = 0; n < count; n++) {
    for (let y = 0; y < height; y++) {
      const from = (Math.round((n * p.height) / count) + y) * p.width * 4;
      data.set(p.data.subarray(from, from + p.width * 4), (y * p.width * count + n * p.width) * 4);
    }
  }
  return { width: p.width * count, height, data };
}

/** The ways a box may be read: as it is, or downwards with about as many characters as it is tall. */
function readings(image: Pixels, b: Box): Pixels[] {
  const p = crop(image, b.left, b.top, b.width, b.height);
  const ratio = p.height / p.width;
  if (ratio < TALL || p.width < 8) return [p];
  const counts = new Set([Math.floor(ratio), Math.ceil(ratio), Math.ceil(ratio) + 1].filter((n) => n >= 2 && n <= 8));
  return [p, ...[...counts].map((n) => laidLevel(p, n))];
}

/** Every line of text in the picture, read. */
export async function readText(image: Pixels, detector: Detector, reader: Reader): Promise<Line[]> {
  const found = await detector.detect(image);
  const todo = found.flatMap((b, i) => readings(image, b).map((p) => ({ i, p }))).sort((a, b) => a.p.width / a.p.height - b.p.width / b.p.height);
  const texts: Text[] = [];
  for (let at = 0; at < todo.length; at += BATCH) {
    const part = todo.slice(at, at + BATCH);
    const read = await reader.read(part.map(({ p }) => p));
    part.forEach(({ i }, k) => {
      if (read[k]!.score > (texts[i]?.score ?? -1)) texts[i] = read[k]!;
    });
  }
  return found.map((box, i) => ({ ...texts[i]!, box })).filter((l) => l.text.trim());
}

/** One place in the picture, read level or downwards, whichever reads better. */
export async function readBox(image: Pixels, box: Box, reader: Reader): Promise<Text> {
  return (await reader.read(readings(image, box))).reduce((a, b) => (b.score > a.score ? b : a));
}

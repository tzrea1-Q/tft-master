// Text recognition with PP-OCRv5 mobile (Apache-2.0), run by onnxruntime's
// WebAssembly build: slower than the native one, but there is no native module
// to package, and only fields that changed are read again.

import type { InferenceSession } from "onnxruntime-web";
import { samePixels, type Pixels } from "./pixels.ts";

export interface Text {
  text: string;
  /** Mean confidence of the characters, 0 to 1. */
  score: number;
}

export interface Reader {
  /** One line of text per image; null images are blank. */
  read(images: readonly (Pixels | null)[]): Promise<Text[]>;
}

const BLANK: Text = { text: "", score: 1 };
const HEIGHT = 48;
/** A lone digit needs blank space after it to be read. */
const MIN_WIDTH = 128;
/** Recently read images: the HUD's fields rarely change from one look to the next. */
const KEEP = 32;

/** Where onnxruntime's WebAssembly is, when its JavaScript has been bundled away from it; file URLs. */
export interface WasmPaths {
  mjs: string;
  wasm: string;
}

export async function createReader(model: Uint8Array, wasmPaths?: WasmPaths): Promise<Reader> {
  const ort = await import("onnxruntime-web");
  ort.env.wasm.numThreads = 1;
  if (wasmPaths) ort.env.wasm.wasmPaths = wasmPaths;
  const session = await ort.InferenceSession.create(model, { executionProviders: ["wasm"] });
  const characters = ["", ...charactersOf(model), " "];
  const seen: { image: Pixels; text: Text }[] = [];

  async function recognize(images: Pixels[]): Promise<Text[]> {
    const inputs = images.map(normalize);
    const width = Math.max(MIN_WIDTH, ...inputs.map((i) => i.width));
    const batch = new Float32Array(images.length * 3 * HEIGHT * width);
    inputs.forEach((input, n) => {
      for (let row = 0; row < 3 * HEIGHT; row++) {
        batch.set(input.data.subarray(row * input.width, (row + 1) * input.width), (n * 3 * HEIGHT + row) * width);
      }
    });
    const feeds: InferenceSession.FeedsType = { [session.inputNames[0]!]: new ort.Tensor("float32", batch, [images.length, 3, HEIGHT, width]) };
    const output = (await session.run(feeds))[session.outputNames[0]!]!;
    const [, steps, classes] = output.dims as [number, number, number];
    const scores = output.data as Float32Array;
    return images.map((_, n) => decode(scores.subarray(n * steps * classes, (n + 1) * steps * classes), classes, characters));
  }

  return {
    async read(images) {
      const known = images.map((image) => (image ? seen.find((s) => samePixels(s.image, image))?.text : BLANK));
      const fresh = images.filter((image, i): image is Pixels => known[i] === undefined);
      const texts = fresh.length ? await recognize(fresh) : [];
      fresh.forEach((image, i) => seen.unshift({ image, text: texts[i]! }));
      seen.length = Math.min(seen.length, KEEP);
      return known.map((text) => text ?? texts.shift()!);
    },
  };
}

/** Scaled to the model's height, RGB planes from -1 to 1. */
function normalize(p: Pixels): { width: number; data: Float32Array } {
  const width = Math.max(8, Math.ceil((HEIGHT * p.width) / p.height));
  const data = new Float32Array(3 * HEIGHT * width);
  const at = (x: number, y: number, channel: number) => p.data[(y * p.width + x) * 4 + channel]!;
  for (let y = 0; y < HEIGHT; y++) {
    const sy = Math.min(p.height - 1, Math.max(0, ((y + 0.5) * p.height) / HEIGHT - 0.5));
    const y0 = Math.floor(sy);
    const y1 = Math.min(p.height - 1, y0 + 1);
    for (let x = 0; x < width; x++) {
      const sx = Math.min(p.width - 1, Math.max(0, ((x + 0.5) * p.width) / width - 0.5));
      const x0 = Math.floor(sx);
      const x1 = Math.min(p.width - 1, x0 + 1);
      for (let channel = 0; channel < 3; channel++) {
        const upper = at(x0, y0, channel) * (1 - (sx - x0)) + at(x1, y0, channel) * (sx - x0);
        const lower = at(x0, y1, channel) * (1 - (sx - x0)) + at(x1, y1, channel) * (sx - x0);
        // BGRA in, RGB out.
        data[(2 - channel) * HEIGHT * width + y * width + x] = (upper * (1 - (sy - y0)) + lower * (sy - y0)) / 127.5 - 1;
      }
    }
  }
  return { width, data };
}

/** CTC: the likeliest character at each step, repeats and blanks dropped. */
export function decode(scores: Float32Array, classes: number, characters: readonly string[]): Text {
  let text = "";
  let total = 0;
  let count = 0;
  let previous = 0;
  for (let step = 0; step < scores.length; step += classes) {
    let best = 0;
    for (let c = 1; c < classes; c++) if (scores[step + c]! > scores[step + best]!) best = c;
    if (best !== 0 && best !== previous) {
      text += characters[best] ?? "";
      total += scores[step + best]!;
      count++;
    }
    previous = best;
  }
  return count ? { text, score: total / count } : BLANK;
}

/** The model's characters, one per line in its `character` metadata, which onnxruntime's JS API does not expose. */
export function charactersOf(model: Uint8Array): string[] {
  for (const [field, value] of fields(model)) {
    if (field !== METADATA_PROPS || !(value instanceof Uint8Array)) continue;
    const entry = new Map(fields(value));
    const text = (n: number) => new TextDecoder().decode(entry.get(n) as Uint8Array);
    if (text(1) === "character") return text(2).split(/\r?\n/);
  }
  throw new Error("OCR model has no character list");
}

/** ModelProto.metadata_props in the ONNX file format. */
const METADATA_PROPS = 14;

/** The top-level fields of a protobuf message: bytes, or a number. */
function* fields(message: Uint8Array): Generator<[number, Uint8Array | number]> {
  let at = 0;
  const varint = () => {
    let value = 0;
    for (let scale = 1; ; scale *= 128) {
      const byte = message[at++]!;
      value += (byte & 127) * scale;
      if (byte < 128) return value;
    }
  };
  while (at < message.length) {
    const tag = varint();
    const [field, type] = [Math.floor(tag / 8), tag % 8];
    if (type === 0) yield [field, varint()];
    else if (type === 2) {
      const length = varint();
      yield [field, message.subarray(at, at + length)];
      at += length;
    } else if (type === 1 || type === 5) at += type === 1 ? 8 : 4;
    else throw new Error(`Unexpected protobuf wire type ${type}`);
  }
}

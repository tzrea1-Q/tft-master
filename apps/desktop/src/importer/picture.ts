// One picture of a guide, read (S36): what the worker thread does in the app and
// the evaluation script does by itself. The picture also goes to the model, as a
// JPEG no larger than the model takes in anyway.

import type { GameDatabase, TeamCodeTable } from "@tft-master/data";
import { pictureFacts, type PictureFacts, type PictureTools } from "@tft-master/importer";
import { createDetector, createReader, decodePng, iconLibrary, shrink, type Pixels, type WasmPaths } from "@tft-master/vision";
import jpeg from "jpeg-js";

export interface ReadPicture {
  facts: PictureFacts;
  /** data URL */
  image: string;
}

/** deepseek-flash scales pictures down to about 1300 by 1300 pixels (research/29 §2.3). */
const MODEL_PIXELS = 1300 * 1300;

export async function pictureTools(models: { detect: Uint8Array; recognize: Uint8Array; wasm?: WasmPaths }, icons: Iterable<readonly [string, Uint8Array]>): Promise<PictureTools> {
  return {
    detector: await createDetector(models.detect, models.wasm),
    reader: await createReader(models.recognize, models.wasm),
    icons: iconLibrary(icons),
  };
}

export async function readPicture(png: Uint8Array, tools: PictureTools, db: GameDatabase, table: TeamCodeTable | null): Promise<ReadPicture> {
  const pixels = decodePng(png);
  return { facts: await pictureFacts(pixels, tools, db, table), image: toJpeg(pixels) };
}

function toJpeg(p: Pixels): string {
  const k = Math.min(1, Math.sqrt(MODEL_PIXELS / (p.width * p.height)));
  const small = shrink(p, Math.round(Math.max(p.width, p.height) * k));
  const data = new Uint8Array(small.data.length);
  // BGRA to RGBA.
  for (let i = 0; i < data.length; i += 4) {
    data[i] = small.data[i + 2]!;
    data[i + 1] = small.data[i + 1]!;
    data[i + 2] = small.data[i]!;
    data[i + 3] = 255;
  }
  const { data: file } = jpeg.encode({ width: small.width, height: small.height, data }, 88);
  return `data:image/jpeg;base64,${Buffer.from(file).toString("base64")}`;
}

// The text models (PP-OCRv5 mobile, Apache-2.0): recognition (issue 19; 16 MB) and
// detection, which finds the text in a guide's picture (S36; 4.8 MB). They are downloaded at build time, checked, and kept in the repository's data/ directory.
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const BASE = "https://www.modelscope.cn/models/RapidAI/RapidOCR/resolve/v3.10.0/onnx/PP-OCRv5/";
const MODELS = {
  recognize: { file: "rec/ch_PP-OCRv5_rec_mobile.onnx", sha256: "5825fc7ebf84ae7a412be049820b4d86d77620f204a041697b0494669b1742c5" },
  detect: { file: "det/ch_PP-OCRv5_det_mobile.onnx", sha256: "4d97c44a20d30a81aad087d6a396b08f786c4635742afc391f6621f5c6ae78ae" },
};
const cache = resolve(dirname(fileURLToPath(import.meta.url)), "../../../data/cache/ocr");

/** Path of a model, "recognize" or "detect", downloaded if need be. */
export async function ocrModel(which) {
  const { file, sha256 } = MODELS[which];
  const url = BASE + file;
  const path = resolve(cache, basename(file));
  const isModel = (data) => createHash("sha256").update(data).digest("hex") === sha256;
  try {
    if (isModel(readFileSync(path))) return path;
  } catch {
    // Not downloaded yet.
  }
  for (let attempt = 1; ; attempt++) {
    try {
      console.log(`Downloading the OCR model from ${url}`);
      const response = await fetch(url, { signal: AbortSignal.timeout(300_000) });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data = Buffer.from(await response.arrayBuffer());
      if (!isModel(data)) throw new Error("not the expected file");
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, data);
      return path;
    } catch (error) {
      if (attempt === 3) throw new Error(`Cannot download the OCR model; put it at ${path}`, { cause: error });
    }
  }
}

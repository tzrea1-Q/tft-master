// The text-recognition model (PP-OCRv5 mobile, Apache-2.0; issue 19): 16 MB, so
// it is downloaded at build time, checked, and kept in the repository's data/ directory.
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const MODEL_URL = "https://www.modelscope.cn/models/RapidAI/RapidOCR/resolve/v3.10.0/onnx/PP-OCRv5/rec/ch_PP-OCRv5_rec_mobile.onnx";
const SHA256 = "5825fc7ebf84ae7a412be049820b4d86d77620f204a041697b0494669b1742c5";
const path = resolve(dirname(fileURLToPath(import.meta.url)), "../../../data/cache/ocr/ch_PP-OCRv5_rec_mobile.onnx");

const isModel = (data) => createHash("sha256").update(data).digest("hex") === SHA256;

/** Path of the model, downloaded if need be. */
export async function ocrModel() {
  try {
    if (isModel(readFileSync(path))) return path;
  } catch {
    // Not downloaded yet.
  }
  for (let attempt = 1; ; attempt++) {
    try {
      console.log(`Downloading the OCR model from ${MODEL_URL}`);
      const response = await fetch(MODEL_URL, { signal: AbortSignal.timeout(300_000) });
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

// Bundles the main process, the screen process and the import process with esbuild, and puts the built
// web UI and what text recognition needs next to them.
import { build } from "esbuild";
import { createRequire } from "node:module";
import { copyFileSync, cpSync, existsSync, mkdirSync, rmSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { ocrModel } from "./ocr-model.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const dist = resolve(root, "dist");
const webDist = resolve(root, "../../packages/web/dist");

rmSync(dist, { recursive: true, force: true });

// The CommonJS build: the other one expects to be a module with a URL.
const ort = createRequire(import.meta.url).resolve("onnxruntime-web");

await build({
  entryPoints: { main: resolve(root, "src/main.ts"), screen: resolve(root, "src/screen/process.ts"), import: resolve(root, "src/importer/process.ts") },
  outdir: dist,
  outExtension: { ".js": ".cjs" },
  bundle: true,
  platform: "node",
  format: "cjs",
  target: "node22",
  // ws loads bufferutil and utf-8-validate, optional native addons, inside try/catch.
  // koffi is native: it ships as a node module.
  external: ["electron", "bufferutil", "utf-8-validate", "koffi"],
  alias: { "onnxruntime-web": ort },
  sourcemap: true,
  logLevel: "info",
});

// The preload scripts of the windows articles are read and videos taken apart in: they run in a page, not in Node.
await build({
  entryPoints: [resolve(root, "src/importer/article-page.js"), resolve(root, "src/importer/media-page.js")],
  outdir: dist,
  bundle: true,
  platform: "browser",
  format: "cjs",
  target: "chrome140",
  external: ["electron"],
  logLevel: "info",
});

if (!existsSync(resolve(webDist, "index.html"))) {
  throw new Error(`Web UI not built: ${webDist} (run "pnpm --filter @tft-master/web build")`);
}
cpSync(webDist, resolve(dist, "renderer"), { recursive: true });

const ocr = resolve(dist, "ocr");
mkdirSync(ocr);
copyFileSync(await ocrModel("recognize"), resolve(ocr, "rec.onnx"));
copyFileSync(await ocrModel("detect"), resolve(ocr, "det.onnx"));
for (const file of ["ort-wasm-simd-threaded.mjs", "ort-wasm-simd-threaded.wasm"]) copyFileSync(resolve(dirname(ort), file), resolve(ocr, file));
cpSync(resolve(root, "licenses"), resolve(dist, "licenses"), { recursive: true });

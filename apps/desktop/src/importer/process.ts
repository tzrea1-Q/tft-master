// Reads guides' pictures (S36): text, item icons, team codes. A process of its
// own, since a picture takes some ten seconds of computing; started when there
// is something to import, and stopped when it has been idle for a while.

import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import type { FromImporter, ToImporter } from "./messages.ts";
import { pictureTools, readPicture } from "./picture.ts";

type Season = Extract<ToImporter, { type: "season" }>;
type Tools = Awaited<ReturnType<typeof pictureTools>>;

/** Electron's utility processes talk through a port of their own. */
const port = (process as { parentPort?: { postMessage(m: unknown): void; on(event: "message", listener: (e: { data: ToImporter }) => void): void } }).parentPort;
const send = (message: FromImporter) => void (port ? port.postMessage(message) : process.send?.(message));

/** The build puts the models and onnxruntime's WebAssembly next to the bundle, not inside app.asar; run from source, they are in the repository's cache. */
function models() {
  const here = typeof __dirname === "string" ? __dirname : dirname(process.argv[1] ?? "");
  const built = join(here, "ocr").replace("app.asar", "app.asar.unpacked");
  if (existsSync(join(built, "det.onnx"))) {
    return {
      detect: readFileSync(join(built, "det.onnx")),
      recognize: readFileSync(join(built, "rec.onnx")),
      wasm: {
        mjs: pathToFileURL(join(built, "ort-wasm-simd-threaded.mjs")).href,
        wasm: pathToFileURL(join(built, "ort-wasm-simd-threaded.wasm")).href,
      },
    };
  }
  const cache = join(here, "../../../../data/cache/ocr");
  return { detect: readFileSync(join(cache, "ch_PP-OCRv5_det_mobile.onnx")), recognize: readFileSync(join(cache, "ch_PP-OCRv5_rec_mobile.onnx")) };
}

let season: Season | null = null;
let tools: Promise<Tools> | null = null;
/** One picture after another. */
let queue: Promise<void> = Promise.resolve();

function handle(message: ToImporter): void {
  if (message.type === "season") {
    season = message;
    tools = null;
    return;
  }
  queue = queue.then(async () => {
    try {
      if (!season) throw new Error("游戏数据还没准备好");
      tools ??= pictureTools(models(), season.icons);
      send({ type: "read", id: message.id, picture: await readPicture(message.png, await tools, season.db, season.teamCodes) });
    } catch (error) {
      tools = null;
      send({ type: "error", id: message.id, message: error instanceof Error ? error.message : String(error) });
    }
  });
}

if (port) port.on("message", (e) => handle(e.data));
else process.on("message", (m) => handle(m as ToImporter));

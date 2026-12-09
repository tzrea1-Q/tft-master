// Looks at the game's HUD every second and a half and reports what it says. A
// process of its own: reading takes 0.1 to 0.4 s of computing, and if a native
// call ever crashes, the assistant goes on without it.

import {
  benchArea, createReader, hudAreas, iconSet, readBench, readHud, type Icons, type Pixels, type Reader, type Rect, type Vocabulary,
} from "@tft-master/vision";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import type { FromScreen, Look, ToScreen } from "./messages.ts";
import { isGame, openScreen, type Screen } from "./win32.ts";

const EVERY_MS = 1500;

/** Where the build puts the model and onnxruntime's WebAssembly. Not inside app.asar. */
const ocrDir = join(__dirname, "ocr").replace("app.asar", "app.asar.unpacked");

const send = (message: FromScreen) => process.parentPort.postMessage(message);

let reader: Promise<Reader> | null = null;
function loadReader(): Promise<Reader> {
  reader ??= createReader(readFileSync(join(ocrDir, "rec.onnx")), {
    mjs: pathToFileURL(join(ocrDir, "ort-wasm-simd-threaded.mjs")).href,
    wasm: pathToFileURL(join(ocrDir, "ort-wasm-simd-threaded.wasm")).href,
  });
  return reader;
}

let screen: Screen | null = null;
let vocabulary: Vocabulary | null = null;
let icons: Icons | null = null;
let on = false;
let timer: ReturnType<typeof setTimeout> | null = null;
let lastError = "";

async function look(): Promise<Look> {
  screen ??= openScreen();
  const at = Date.now();
  const client = screen.gameInFront();
  if (!client) return { kind: "away", at };
  const areas = hudAreas(client);
  const grab = (r: Rect) => screen!.grab({ ...r, left: client.left + r.left, top: client.top + r.top });
  const pixels = { top: grab(areas.top), bottom: grab(areas.bottom) };
  const bench = icons && grab(benchArea(client));
  // Another window may have come up in front meanwhile; what was caught is then not the game's.
  const still = screen.gameInFront();
  if (!still || still.left !== client.left || still.top !== client.top) return { kind: "away", at };
  const hud = await readHud(client, pixels, await loadReader(), vocabulary!);
  if (!hud) return { kind: "noHud", at };
  return { kind: "hud", at, hud, bench: icons && bench ? await readBench(client, bench, icons, await loadReader()) : null };
}

async function loop(): Promise<void> {
  if (!on || !vocabulary) {
    timer = null;
    return;
  }
  try {
    send({ type: "look", look: await look() });
    lastError = "";
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (message !== lastError) send({ type: "error", message });
    lastError = message;
  }
  timer = setTimeout(() => void loop(), EVERY_MS);
}

async function selfTest(): Promise<void> {
  try {
    const { read } = await loadReader();
    let pixels: Pixels = { width: 240, height: 60, data: new Uint8Array(240 * 60 * 4) };
    let window = "not on Windows";
    if (process.platform === "win32") {
      const s = openScreen();
      pixels = s.grab({ left: 0, top: 0, width: 240, height: 60 });
      const self = s.programOf(process.pid);
      if (!/\.exe$/i.test(self) || isGame(self)) throw new Error(`took its own program for "${self}"`);
      window = `${s.gameInFront() ? "game" : "no game"} in front of ${self}`;
    }
    const [text] = await read([pixels]);
    send({ type: "selfTest", ok: true, message: `read ${pixels.width}x${pixels.height} pixels as "${text!.text}", ${window}` });
  } catch (error) {
    send({ type: "selfTest", ok: false, message: String(error instanceof Error ? error.stack : error) });
  }
}

/** The whole client area, if the game is in front; the same look at the screen as the HUD's, only larger. */
function capture(tag: string): void {
  const at = Date.now();
  let pixels: Pixels | null = null;
  try {
    screen ??= openScreen();
    const client = screen.gameInFront();
    if (client) {
      const shot = screen.grab(client);
      const still = screen.gameInFront();
      if (still && still.left === client.left && still.top === client.top) pixels = shot;
    }
  } catch (error) {
    send({ type: "error", message: error instanceof Error ? error.message : String(error) });
  }
  send({ type: "captured", tag, at, pixels });
}

process.parentPort.on("message", ({ data }: { data: ToScreen }) => {
  if (data.type === "capture") {
    capture(data.tag);
    return;
  }
  if (data.type === "selfTest") {
    void selfTest();
    return;
  }
  if (data.type === "icons") {
    icons = iconSet(data.icons);
    return;
  }
  if (data.type === "vocabulary") vocabulary = { units: new Map(data.units), xpToNextLevel: data.xpToNextLevel };
  else on = data.on;
  if (on && vocabulary && !timer) timer = setTimeout(() => void loop(), 0);
});

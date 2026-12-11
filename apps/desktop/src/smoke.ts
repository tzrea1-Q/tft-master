import type { App, BrowserWindow } from "electron";
import type { GameDatabase } from "@tft-master/data";
import type { OpenArticle } from "./importer/article.ts";
import type { ImportProcess } from "./importer/messages.ts";
import { samplePicture, sampleSound } from "./importer/sample-video.ts";
import type { Media } from "./importer/video-window.ts";
import type { ScreenProcess } from "./screen/watch.ts";

const TIMEOUT_MS = 60_000;

/** Drawn by the page, as it turns an imported picture into a PNG. */
const DRAW = `(() => {
  const canvas = Object.assign(document.createElement("canvas"), { width: 480, height: 160 });
  const g = canvas.getContext("2d");
  g.fillStyle = "#fff";
  g.fillRect(0, 0, 480, 160);
  g.fillStyle = "#000";
  g.font = "48px sans-serif";
  g.fillText("TFT 2026", 60, 96);
  return canvas.toDataURL("image/png").split(",")[1];
})()`;
const ARTICLE = `data:text/html;charset=utf-8,${encodeURIComponent(`<!doctype html><title>周报</title><article><h1>周报</h1>${
  "<p>这套阵容前期连败攒钱，四阶段升到八级，搜出两星主力之后再补齐前排，站位上主力放在后排角落。</p>".repeat(8)}</article>`)}`;
/** No names and no icons: only the text is read. */
const NO_SEASON = { version: { season: "" }, units: [], traits: [], items: [], augments: [] } as unknown as GameDatabase;

export function isSmokeTest(argv: readonly string[]): boolean {
  return argv.includes("--smoke-test");
}

// Used by CI after installing the Windows package: exit 0 once the window is
// visible, the UI has rendered state from the local server, the processes that
// read the screen and guides' pictures can do their work on this machine and an
// article can be read and a video taken apart in windows of their own; exit 1 on failure or timeout.
export function runSmokeTest(app: App, win: BrowserWindow, screen: ScreenProcess, importer: ImportProcess, openArticle: OpenArticle, media: Media): void {
  let over = false;
  const fail = (reason: string) => {
    if (over) return;
    over = true;
    console.error(`smoke-test: FAIL ${reason}`);
    app.exit(1);
  };
  const timer = setTimeout(() => fail(`timeout after ${TIMEOUT_MS}ms`), TIMEOUT_MS);

  win.webContents.once("did-fail-load", (_e, code, desc) => fail(`load ${code} ${desc}`));
  let screenReady = false;
  screen.onExit((code) => fail(`screen process exited with ${code}`));
  screen.onMessage((message) => {
    if (message.type !== "selfTest") return;
    if (!message.ok) return fail(`screen: ${message.message}`);
    console.log(`smoke-test: screen ${message.message}`);
    screenReady = true;
  });
  screen.send({ type: "selfTest" });

  let pictureRead = false;
  importer.onExit(() => fail("import process exited"));
  importer.onMessage((message) => {
    if (message.type === "error") return fail(`import: ${message.message}`);
    const text = message.picture.facts.lines.map((l) => l.text).join(" ");
    if (!text.includes("2026")) return fail(`import: read "${text}"`);
    console.log(`smoke-test: import read "${text}"`);
    pictureRead = true;
  });
  let articleRead = false;
  const readArticle = async (png: string) => {
    const page = await openArticle(ARTICLE, { say: () => {} });
    const picture = await page.picture(`data:image/png;base64,${png}`);
    page.close();
    if (!page.markdown.includes("四阶段升到八级")) return fail(`article: read "${page.markdown.slice(0, 80)}"`);
    if (!picture?.png.length || !picture.small.length) return fail("article: no picture");
    console.log(`smoke-test: article read, ${page.markdown.length} characters`);
    articleRead = true;
  };
  // Whether H.264 and AAC can be decoded is up to the machine (S38).
  let videoRead = false;
  const readVideo = async () => {
    const pieces = await media.sound(sampleSound);
    const { width } = await media.open(samplePicture);
    const stills = await media.stills();
    const frame = await media.frame(stills[0]?.at ?? 0);
    media.close();
    const seconds = pieces.reduce((sum, p) => sum + p.seconds, 0);
    if (Math.abs(seconds - 2) > 0.3 || width !== 320 || stills.length !== 2 || !frame.length) {
      return fail(`video: ${seconds} s of sound, ${width} pixels wide, ${stills.length} stills`);
    }
    console.log(`smoke-test: video taken apart, ${seconds.toFixed(1)} s of sound and ${stills.length} stills`);
    videoRead = true;
  };
  readVideo().catch((error: unknown) => fail(`video: ${String(error)}`));
  win.webContents.once("did-finish-load", () => {
    win.webContents.executeJavaScript(DRAW).then((png: string) => {
      readArticle(png).catch((error: unknown) => fail(`article: ${String(error)}`));
      importer.send({ type: "season", db: NO_SEASON, teamCodes: null, icons: [] });
      importer.send({ type: "read", id: 1, png: new Uint8Array(Buffer.from(png, "base64")) });
    }, (error: unknown) => fail(`import: ${String(error)}`));
  });

  // State reaches the page over the local WebSocket, so poll until the window is
  // visible and the page has rendered. (On macOS the window's "show" event does
  // not always fire for a window shown from "ready-to-show", so don't wait on it.)
  const poll = async (): Promise<void> => {
    try {
      const ready =
        screenReady &&
        pictureRead &&
        articleRead &&
        videoRead &&
        win.isVisible() &&
        (await win.webContents.executeJavaScript(`document.getElementById("app")?.dataset.ready === "true"`));
      if (ready) {
        clearTimeout(timer);
        if (over) return;
        over = true;
        console.log("smoke-test: OK window shown, UI rendered, screen, pictures, articles and videos readable");
        app.exit(0);
        return;
      }
    } catch {
      // Page still loading; try again.
    }
    setTimeout(() => void poll(), 200);
  };
  void poll();
}

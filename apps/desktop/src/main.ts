import { app, BrowserWindow, dialog, nativeImage, safeStorage, shell, utilityProcess } from "electron";
import { readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "./replay.ts";
import { articleOpener } from "./importer/article-window.ts";
import { bilibiliAccount, openMedia, videoOpener } from "./importer/video-window.ts";
import type { ImportProcess } from "./importer/messages.ts";
import type { ScreenProcess } from "./screen/watch.ts";
import { startServices, type Services } from "./services.ts";
import { isSmokeTest, runSmokeTest } from "./smoke.ts";

// Zero-touch boundary: this is an ordinary window. Never set alwaysOnTop or
// overlay the game; the user switches to it by clicking, a hotkey, or a second screen.
function createWindow(url: string): BrowserWindow {
  const win = new BrowserWindow({
    width: 420,
    height: 760,
    minWidth: 360,
    minHeight: 480,
    title: "TFT Master",
    backgroundColor: "#12181b",
    show: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  // Electron's default File/Edit menu has nothing for the player. (On macOS the
  // application menu provides copy and paste, so it stays.)
  if (process.platform !== "darwin") win.removeMenu();
  win.once("ready-to-show", () => win.show());
  void win.loadURL(url);
  return win;
}

function startScreen(): ScreenProcess {
  const child = utilityProcess.fork(join(__dirname, "screen.cjs"), [], { serviceName: "TFT Master screen" });
  return {
    send: (message) => child.postMessage(message),
    onMessage: (listener) => void child.on("message", listener),
    onExit: (listener) => void child.on("exit", listener),
    kill: () => void child.kill(),
  };
}

function startImporter(): ImportProcess {
  const child = utilityProcess.fork(join(__dirname, "import.cjs"), [], { serviceName: "TFT Master import" });
  return {
    send: (message) => child.postMessage(message),
    onMessage: (listener) => void child.on("message", listener),
    onExit: (listener) => void child.on("exit", () => listener()),
    kill: () => void child.kill(),
  };
}

let services: Services | undefined;

app.whenReady().then(async () => {
  const smoke = isSmokeTest(process.argv);
  const args = parseArgs(process.argv);
  const openArticle = articleOpener(join(__dirname, "article-page.js"));
  services = await startServices({
    ...args,
    appVersion: app.getVersion(),
    staticDir: join(__dirname, "renderer"),
    cacheDir: smoke ? null : join(app.getPath("userData"), "data-cache"),
    settingsDir: app.getPath("userData"),
    cipher: {
      available: () => safeStorage.isEncryptionAvailable(),
      encrypt: (plain) => safeStorage.encryptString(plain),
      decrypt: (data) => safeStorage.decryptString(data),
    },
    // Developers may keep the key in the env file instead; packaged builds ask in the UI.
    envFile: app.isPackaged ? null : join(homedir(), ".config", "tft-master", "llm.env"),
    recordPath: smoke ? null : join(app.getPath("userData"), "records.sqlite"),
    startScreen: process.platform === "win32" && !smoke ? startScreen : null,
    startImporter: smoke ? null : startImporter,
    openArticle,
    openVideo: videoOpener(join(__dirname, "media-page.js")),
    bilibili: smoke ? null : bilibiliAccount(),
    openFolder: (dir) => void shell.openPath(dir),
    saveFile: async (name, text) => {
      const { canceled, filePath } = await dialog.showSaveDialog({ defaultPath: join(app.getPath("documents"), name), filters: [{ name: "攻略库", extensions: ["json"] }] });
      if (canceled || !filePath) return false;
      await writeFile(filePath, text);
      return true;
    },
    openFile: async () => {
      const { canceled, filePaths } = await dialog.showOpenDialog({ properties: ["openFile"], filters: [{ name: "攻略库", extensions: ["json"] }] });
      return canceled || !filePaths[0] ? null : readFile(filePaths[0], "utf8");
    },
    // Screen pixels are BGRA, which is what Electron takes on Windows.
    encodeJpeg: (p) => nativeImage.createFromBitmap(Buffer.from(p.data.buffer, p.data.byteOffset, p.data.byteLength), { width: p.width, height: p.height }).toJPEG(85),
    // The client writes its game files under %LOCALAPPDATA%\TFT\Saved\Logs (issue 15).
    liveDir:
      args.liveDir ??
      (process.platform === "win32" && process.env.LOCALAPPDATA && !smoke
        ? join(process.env.LOCALAPPDATA, "TFT", "Saved", "Logs")
        : null),
  });
  const url = services.server.localUrl;
  const win = createWindow(url);
  if (smoke) runSmokeTest(app, win, startScreen(), startImporter(), openArticle, openMedia(join(__dirname, "media-page.js")));

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow(url);
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

app.on("will-quit", () => void services?.stop());

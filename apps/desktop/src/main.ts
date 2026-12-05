import { app, BrowserWindow } from "electron";
import { join } from "node:path";
import { parseArgs } from "./replay.ts";
import { startServices, type Services } from "./services.ts";
import { isSmokeTest, runSmokeTest } from "./smoke.ts";

// Zero-touch boundary: this is an ordinary window. Never set alwaysOnTop or
// overlay the game; the user switches to it by clicking, a hotkey, or a second screen.
function createWindow(url: string): BrowserWindow {
  const win = new BrowserWindow({
    width: 420,
    height: 760,
    title: "TFT Master",
    backgroundColor: "#14161c",
    show: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  win.once("ready-to-show", () => win.show());
  void win.loadURL(url);
  return win;
}

let services: Services | undefined;

app.whenReady().then(async () => {
  const smoke = isSmokeTest(process.argv);
  const args = parseArgs(process.argv);
  services = await startServices({
    ...args,
    staticDir: join(__dirname, "renderer"),
    cacheDir: smoke ? null : join(app.getPath("userData"), "data-cache"),
  });
  const url = services.server.localUrl;
  const win = createWindow(url);
  if (smoke) runSmokeTest(app, win);

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow(url);
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

app.on("will-quit", () => void services?.stop());

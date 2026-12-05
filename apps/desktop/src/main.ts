import { syncDatabase } from "@tft-master/data";
import { app, BrowserWindow } from "electron";
import { join } from "node:path";
import { isSmokeTest, runSmokeTest } from "./smoke.ts";

// Zero-touch boundary: this is an ordinary window. Never set alwaysOnTop or
// overlay the game; the user switches to it by clicking, a hotkey, or a second screen.
function createWindow(): BrowserWindow {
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
  void win.loadFile(join(__dirname, "renderer", "index.html"));
  return win;
}

app.whenReady().then(() => {
  const win = createWindow();
  if (isSmokeTest(process.argv)) {
    runSmokeTest(app, win);
  } else {
    void syncDatabase({ cacheDir: join(app.getPath("userData"), "data-cache") })
      .then(({ db, source }) => console.info(`Database loaded from ${source} (${db.version.version})`))
      .catch((error: unknown) => console.warn("Database unavailable", error));
  }

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

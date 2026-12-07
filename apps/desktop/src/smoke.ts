import type { App, BrowserWindow } from "electron";
import type { ScreenProcess } from "./screen/watch.ts";

const TIMEOUT_MS = 30_000;

export function isSmokeTest(argv: readonly string[]): boolean {
  return argv.includes("--smoke-test");
}

// Used by CI after installing the Windows package: exit 0 once the window is
// visible, the UI has rendered state from the local server and the screen process
// can do its work on this machine; exit 1 on failure or timeout.
export function runSmokeTest(app: App, win: BrowserWindow, screen: ScreenProcess): void {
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

  // State reaches the page over the local WebSocket, so poll until the window is
  // visible and the page has rendered. (On macOS the window's "show" event does
  // not always fire for a window shown from "ready-to-show", so don't wait on it.)
  const poll = async (): Promise<void> => {
    try {
      const ready =
        screenReady &&
        win.isVisible() &&
        (await win.webContents.executeJavaScript(`document.getElementById("app")?.dataset.ready === "true"`));
      if (ready) {
        clearTimeout(timer);
        if (over) return;
        over = true;
        console.log("smoke-test: OK window shown, UI rendered, screen readable");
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

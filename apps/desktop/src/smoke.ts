import type { App, BrowserWindow } from "electron";

const TIMEOUT_MS = 30_000;

export function isSmokeTest(argv: readonly string[]): boolean {
  return argv.includes("--smoke-test");
}

// Used by CI after installing the Windows package: exit 0 once the window is
// visible and the UI has rendered state from the local server, exit 1 on load failure or timeout.
export function runSmokeTest(app: App, win: BrowserWindow): void {
  const fail = (reason: string) => {
    console.error(`smoke-test: FAIL ${reason}`);
    app.exit(1);
  };
  const timer = setTimeout(() => fail(`timeout after ${TIMEOUT_MS}ms`), TIMEOUT_MS);

  win.webContents.once("did-fail-load", (_e, code, desc) => fail(`load ${code} ${desc}`));
  // State reaches the page over the local WebSocket, so poll until it has rendered.
  win.once("show", async () => {
    try {
      for (;;) {
        const ready = await win.webContents.executeJavaScript(
          `document.getElementById("app")?.dataset.ready === "true"`,
        );
        if (ready) break;
        await new Promise((resolve) => setTimeout(resolve, 200));
      }
      clearTimeout(timer);
      console.log("smoke-test: OK window shown and UI rendered");
      app.exit(0);
    } catch (err) {
      fail(String(err));
    }
  });
}

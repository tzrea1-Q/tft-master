import type { App, BrowserWindow } from "electron";

const TIMEOUT_MS = 30_000;

export function isSmokeTest(argv: readonly string[]): boolean {
  return argv.includes("--smoke-test");
}

// Used by CI after installing the Windows package: exit 0 once the window has
// loaded the UI and is visible, exit 1 on load failure or timeout.
export function runSmokeTest(app: App, win: BrowserWindow): void {
  const fail = (reason: string) => {
    console.error(`smoke-test: FAIL ${reason}`);
    app.exit(1);
  };
  const timer = setTimeout(() => fail(`timeout after ${TIMEOUT_MS}ms`), TIMEOUT_MS);

  win.webContents.once("did-fail-load", (_e, code, desc) => fail(`load ${code} ${desc}`));
  win.once("show", async () => {
    try {
      const ready = await win.webContents.executeJavaScript(
        `document.getElementById("app")?.dataset.ready === "true"`,
      );
      if (!ready) return fail("web UI did not render");
      clearTimeout(timer);
      console.log("smoke-test: OK window shown and UI rendered");
      app.exit(0);
    } catch (err) {
      fail(String(err));
    }
  });
}

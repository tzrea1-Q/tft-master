// Dev server without Electron: serves the built web UI and the session to a
// browser, e.g. on a Mac with no game.
//   node apps/desktop/src/serve.ts --replay packages/gamefiles/fixtures/game2 --speed 20 [--coach-auto] [--lan] [--port 8787]
//   node apps/desktop/src/serve.ts --live-dir <client log directory>

import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { forkImporter } from "./importer/fork.ts";
import { parseArgs } from "./replay.ts";
import { startServices } from "./services.ts";

const args = parseArgs(process.argv.slice(2));
const services = await startServices({
  ...args,
  appVersion: (JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as { version: string }).version,
  staticDir: fileURLToPath(new URL("../../../packages/web/dist", import.meta.url)),
  cacheDir: join(homedir(), ".cache", "tft-master", "data-cache"),
  settingsDir: join(homedir(), ".cache", "tft-master"),
  cipher: null,
  envFile: join(homedir(), ".config", "tft-master", "llm.env"),
  startImporter: forkImporter,
  recordPath: join(homedir(), ".cache", "tft-master", "records.sqlite"),
});
console.info(`Open ${services.server.localUrl}`);
process.on("SIGINT", () => void services.stop().then(() => process.exit(0)));

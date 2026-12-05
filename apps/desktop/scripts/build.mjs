// Bundles the main process with esbuild and copies the built web UI next to it.
import { build } from "esbuild";
import { cpSync, existsSync, rmSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const dist = resolve(root, "dist");
const webDist = resolve(root, "../../packages/web/dist");

rmSync(dist, { recursive: true, force: true });

await build({
  entryPoints: [resolve(root, "src/main.ts")],
  outfile: resolve(dist, "main.cjs"),
  bundle: true,
  platform: "node",
  format: "cjs",
  target: "node22",
  // ws loads these optional native addons inside try/catch.
  external: ["electron", "bufferutil", "utf-8-validate"],
  sourcemap: true,
  logLevel: "info",
});

if (!existsSync(resolve(webDist, "index.html"))) {
  throw new Error(`Web UI not built: ${webDist} (run "pnpm --filter @tft-master/web build")`);
}
cpSync(webDist, resolve(dist, "renderer"), { recursive: true });

// Portraits come from the local server, which fetches each file from the CDN
// once and keeps it, so the page never depends on the browser reaching the CDN.

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { artCache, artUrl } from "./art.ts";
import { startServer } from "./server.ts";
import { Session } from "./session.ts";

const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from("portrait")]);

let dirs: string[] = [];
afterEach(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
  dirs = [];
});
const tempDir = () => {
  const d = mkdtempSync(join(tmpdir(), "tftm-art-"));
  dirs.push(d);
  return d;
};

function cdn(body: Buffer | null = png) {
  const asked: string[] = [];
  const fetch = (async (url: string) => {
    asked.push(url);
    await new Promise((r) => setTimeout(r, 5));
    return body ? new Response(new Uint8Array(body)) : new Response("", { status: 404 });
  }) as typeof globalThis.fetch;
  return { fetch, asked };
}

describe("art", () => {
  it("names the local path for a database file", () => {
    expect(artUrl("champions", "da_19_ahri.png")).toBe("/art/champions/da_19_ahri.png");
    expect(artUrl("equip", "")).toBeNull();
  });

  it("fetches a portrait once, however many ask, and serves it from disk afterwards", async () => {
    const dir = tempDir();
    const { fetch, asked } = cdn();
    const art = artCache({ dir, fetch, base: "https://cdn.test/" });
    const both = await Promise.all([art("/art/champions/da_19_ahri.png"), art("/art/champions/da_19_ahri.png")]);
    expect(both.map((b) => b?.equals(png))).toEqual([true, true]);
    expect(asked).toEqual(["https://cdn.test/champions/da_19_ahri.png"]);

    const offline = artCache({ dir, fetch: (() => Promise.reject(new Error("offline"))) as typeof globalThis.fetch });
    expect((await offline("/art/champions/da_19_ahri.png"))?.equals(png)).toBe(true);
  });

  it("answers nothing for other paths, missing files and what is not a PNG", async () => {
    const dir = tempDir();
    const { fetch, asked } = cdn();
    const art = artCache({ dir, fetch });
    expect(await art("/art/champions/../../secret.png")).toBeNull();
    expect(await art("/art/other/x.png")).toBeNull();
    expect(await art("/art/champions/x.js")).toBeNull();
    expect(asked).toEqual([]);

    expect(await artCache({ dir, fetch: cdn(null).fetch })("/art/equip/gone.png")).toBeNull();
    expect(await artCache({ dir, fetch: cdn(Buffer.from("<html>")).fetch })("/art/equip/page.png")).toBeNull();
    // A failure is not kept: the next ask tries again.
    expect((await artCache({ dir, fetch })("/art/equip/page.png"))?.equals(png)).toBe(true);
  });

  it("is served by the local server, without the page token", async () => {
    const dir = tempDir();
    const server = await startServer({
      session: new Session(), staticDir: dir, art: artCache({ dir: join(dir, "art"), fetch: cdn().fetch }),
    });
    try {
      const base = new URL(server.localUrl).origin;
      const ok = await fetch(`${base}/art/champions/da_19_ahri.png`);
      expect([ok.status, ok.headers.get("content-type")]).toEqual([200, "image/png"]);
      expect(Buffer.from(await ok.arrayBuffer()).equals(png)).toBe(true);
      expect((await fetch(`${base}/art/champions/nope.txt`)).status).toBe(404);
    } finally {
      await server.close();
    }
  });
});

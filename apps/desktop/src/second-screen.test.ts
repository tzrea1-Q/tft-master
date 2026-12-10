import type { SecondScreenView } from "@tft-master/core";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { SecondScreen } from "./second-screen.ts";
import { Session } from "./session.ts";

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function fakeServer(free = 51234) {
  const opened: { port: number; token: string }[] = [];
  let closed = 0;
  return {
    opened, closed: () => closed,
    openLan: async (o: { port: number; token: string }) => {
      opened.push(o);
      const port = o.port || free;
      return { port, urls: [`http://192.168.1.5:${port}/?t=${o.token}`] };
    },
    closeLan: async () => {
      closed++;
    },
  };
}

function setup(dir: string, server = fakeServer()) {
  const session = new Session();
  const seen: SecondScreenView[] = [];
  session.subscribe((m) => {
    if (m.type === "secondScreen") seen.push(m.secondScreen);
  }, { local: true });
  return { screen: new SecondScreen({ dir, server, session }), server, seen };
}

describe("SecondScreen", () => {
  it("is closed at first, and once opened keeps its port and token from one start to the next", async () => {
    const dir = mkdtempSync(join(tmpdir(), "tftm-2nd-"));
    dirs.push(dir);
    const first = setup(dir);
    await first.screen.start();
    expect(first.seen.at(-1)).toEqual({ enabled: false, urls: [], error: null, editable: true });
    expect(first.server.opened).toEqual([]);

    await first.screen.setEnabled(true);
    const url = first.seen.at(-1)!.urls[0]!;
    expect(url).toMatch(/^http:\/\/192\.168\.1\.5:51234\/\?t=[0-9a-f]{32}$/);
    expect(JSON.parse(readFileSync(join(dir, "second-screen.json"), "utf8"))).toMatchObject({ enabled: true, port: 51234 });

    const next = setup(dir, fakeServer(60000));
    await next.screen.start();
    expect(next.seen.at(-1)?.urls[0]).toBe(url);
  });

  it("gives a new address on reset, and closes when turned off", async () => {
    const dir = mkdtempSync(join(tmpdir(), "tftm-2nd-"));
    dirs.push(dir);
    const { screen, server, seen } = setup(dir);
    await screen.setEnabled(true);
    const before = seen.at(-1)!.urls[0];
    await screen.reset();
    expect(seen.at(-1)!.urls[0]).not.toBe(before);
    expect(server.opened.at(-1)!.port).toBe(51234);
    await screen.setEnabled(false);
    expect(server.closed()).toBeGreaterThan(0);
    expect(seen.at(-1)).toEqual({ enabled: false, urls: [], error: null, editable: true });
  });

  it("opens for this start only with --lan", async () => {
    const dir = mkdtempSync(join(tmpdir(), "tftm-2nd-"));
    dirs.push(dir);
    const { screen, seen } = setup(dir);
    await screen.start(true);
    expect(seen.at(-1)?.enabled).toBe(true);
    const again = setup(dir);
    await again.screen.start();
    expect(again.seen.at(-1)?.enabled).toBe(false);
  });

  it("says why it could not open", async () => {
    const dir = mkdtempSync(join(tmpdir(), "tftm-2nd-"));
    dirs.push(dir);
    const server = { ...fakeServer(), openLan: async () => { throw new Error("EACCES"); } };
    const { screen, seen } = setup(dir, server);
    await screen.setEnabled(true);
    expect(seen.at(-1)).toEqual({ enabled: false, urls: [], error: "打不开：EACCES", editable: true });
  });
});

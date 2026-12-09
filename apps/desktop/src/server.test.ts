// S5 acceptance, server side: replaying game 2 through the local server, a
// connected page receives a state for every phase and sees the round advance;
// actions it sends come back as new state.

import type { ServerMessage } from "@tft-master/core";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { WebSocket } from "ws";
import { replayInto } from "./replay.ts";
import { lanAddresses, startServer, type RunningServer } from "./server.ts";
import { Session } from "./session.ts";

const game2 = fileURLToPath(new URL("../../../packages/gamefiles/fixtures/game2", import.meta.url));

let cleanup: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const f of cleanup.reverse()) await f();
  cleanup = [];
});

async function setup(): Promise<{ session: Session; server: RunningServer; dir: string }> {
  const dir = mkdtempSync(join(tmpdir(), "tftm-web-"));
  writeFileSync(join(dir, "index.html"), "<!doctype html><div id=app></div>");
  const session = new Session();
  const server = await startServer({ session, staticDir: dir });
  cleanup.push(() => rmSync(dir, { recursive: true, force: true }), () => server.close());
  return { session, server, dir };
}

function wsUrl(server: RunningServer, token?: string): string {
  const page = new URL(server.localUrl);
  return `ws://${page.host}/ws?t=${token ?? page.searchParams.get("t")}`;
}

async function connect(url: string): Promise<{ ws: WebSocket; messages: ServerMessage[] }> {
  const ws = new WebSocket(url);
  const messages: ServerMessage[] = [];
  ws.on("message", (data) => messages.push(JSON.parse(data.toString()) as ServerMessage));
  await new Promise<void>((resolve, reject) => {
    ws.once("open", () => resolve());
    ws.once("error", reject);
  });
  cleanup.push(() => ws.close());
  return { ws, messages };
}

const until = async (check: () => boolean) => {
  for (let i = 0; i < 200 && !check(); i++) await new Promise((r) => setTimeout(r, 10));
  expect(check()).toBe(true);
};

const labels = (messages: ServerMessage[]) =>
  messages.flatMap((m) => (m.type === "state" && m.view.round?.label ? [m.view.round.label] : []));

describe("second-screen addresses", () => {
  const nic = (address: string, internal = false) =>
    [{ address, internal, family: "IPv4" as const, netmask: "", mac: "", cidr: null }];

  // The Windows machine of issue 19: proxy software put its adapter first, and no phone can open it.
  it("leaves out proxy, VPN, self-assigned and public addresses", () => {
    expect(lanAddresses({
      Meta: nic("198.18.0.1"), Tailscale: nic("100.101.1.1"), 以太网: nic("169.254.3.4"), WLAN: nic("192.168.0.7"),
      ppp0: nic("8.8.4.4"), lo: nic("127.0.0.1", true),
    })).toEqual(["192.168.0.7"]);
  });

  it("puts real adapters before virtual ones", () => {
    expect(lanAddresses({
      "vEthernet (WSL)": nic("172.28.0.1"), "VMware Network Adapter VMnet8": nic("192.168.56.1"), 以太网: nic("10.0.0.5"),
    })).toEqual(["10.0.0.5", "192.168.56.1", "172.28.0.1"]);
    expect(lanAddresses({})).toEqual([]);
  });
});

describe("local server", () => {
  it("serves the page and refuses sockets without the token", async () => {
    const { server } = await setup();
    const page = await fetch(server.localUrl);
    expect(page.status).toBe(200);
    expect(await page.text()).toContain('id=app');
    expect((await fetch(new URL("/../../etc/passwd", server.localUrl))).status).not.toBe(200);
    await expect(connect(wsUrl(server, "wrong"))).rejects.toThrow();
  });

  it("pushes the round as game 2 is replayed", async () => {
    const { session, server } = await setup();
    const { messages } = await connect(wsUrl(server));
    // The socket opens before the first message is through.
    await until(() => messages.length > 0);
    expect(messages[0]?.type).toBe("hello");

    await replayInto(session, game2, { speed: Infinity });
    await until(() => labels(messages).includes("6-5"));

    const seen = [...new Set(labels(messages))];
    expect(seen.slice(0, 5)).toEqual(["1-2", "1-3", "1-4", "2-1", "2-2"]);
    expect(seen).toContain("4-7");
    const states = messages.flatMap((m) => (m.type === "state" ? [m.view] : []));
    expect(states.some((v) => (v.board?.units.length ?? 0) > 0)).toBe(true);
    // Once the game is over only where it ended is left (S22).
    const last = () => messages.findLast((m) => m.type === "state");
    await until(() => { const m = last(); return m?.type === "state" && m.view.ended; });
    const m = last();
    expect(m?.type === "state" && m.view).toMatchObject({ ended: true, board: null });
  });

  it("applies actions from the page and echoes the new state to every page", async () => {
    const { server } = await setup();
    const desk = await connect(wsUrl(server));
    const phone = await connect(wsUrl(server));
    desk.ws.send(JSON.stringify({ type: "manual", action: { kind: "addBench", unitId: "DA_Ahri19", star: 2 } }));
    desk.ws.send("not json");
    const benchOf = (m: ServerMessage[]) => {
      const last = m.at(-1);
      return last?.type === "state" ? last.view.bench : [];
    };
    await until(() => benchOf(phone.messages).length === 1);
    expect(benchOf(phone.messages)).toEqual([{ key: "b1", unitId: "DA_Ahri19", star: 2, status: "confirmed" }]);
    expect(benchOf(desk.messages)).toEqual(benchOf(phone.messages));
  });
});

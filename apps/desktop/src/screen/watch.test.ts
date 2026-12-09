import type { BenchSlot, HudReading, Pixels } from "@tft-master/vision";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { ServerMessage } from "@tft-master/core";
import { Session } from "../session.ts";
import type { FromScreen, Look, ToScreen } from "./messages.ts";
import { ScreenWatch, type ScreenProcess, type ScreenWatchOptions } from "./watch.ts";
import { isGame } from "./win32.ts";

const hud: HudReading = { stage: "1-2", level: 4, xp: { have: 2, need: 10 }, gold: 20, shop: [{ kind: "unit", unitId: "DA_Ahri19" }] };

function setup(dir = mkdtempSync(join(tmpdir(), "tftm-screen-")), more: Partial<ScreenWatchOptions> = {}) {
  let now = 1000;
  const session = new Session({ now: () => now });
  session.apply({ type: "phaseEnd", at: 0, phase: "draft" }); // into 1-2
  const processes: { sent: ToScreen[]; killed: boolean; emit: (m: FromScreen) => void; exit: (code: number) => void }[] = [];
  const start = (): ScreenProcess => {
    const p: (typeof processes)[number] = { sent: [], killed: false, emit: () => {}, exit: () => {} };
    processes.push(p);
    return {
      send: (m) => void p.sent.push(m),
      onMessage: (l) => void (p.emit = l),
      onExit: (l) => void (p.exit = l),
      kill: () => {
        p.killed = true;
        p.exit(0);
      },
    };
  };
  const messages: ServerMessage[] = [];
  session.subscribe((m) => messages.push(m), { local: true });
  const watch = new ScreenWatch({ session, start, settingsDir: dir, ...more });
  watch.setVocabulary({ units: new Map([["阿狸", "DA_Ahri19"]]), xpToNextLevel: { 4: 10 } });
  return {
    dir, session, watch, processes, messages,
    look: (kind: Look["kind"], at: number, bench: BenchSlot[] | null = null) => {
      now = at;
      processes.at(-1)!.emit({ type: "look", look: kind === "hud" ? { kind, at, hud, bench } : { kind, at } });
    },
    at: (t: number) => void (now = t),
    status: () => messages.findLast((m) => m.type === "screen")?.screen,
    states: () => messages.filter((m) => m.type === "state").length,
  };
}

describe("ScreenWatch", () => {
  it("puts what is on the screen into the session, and tells the pages only about changes", () => {
    const t = setup();
    expect(t.processes[0]!.sent.map((m) => m.type)).toEqual(["vocabulary", "look"]);
    const before = t.states();
    t.look("hud", 2000);
    t.look("hud", 3500);
    t.look("hud", 5000);
    expect(t.states()).toBe(before + 1);
    expect(t.session.view()).toMatchObject({ gold: { value: 20, source: "screen" }, xp: { have: 2, need: 10 }, shop: hud.shop });
    expect(t.status()).toEqual({ enabled: true, state: "reading", error: null, snapshots: true, editable: true });
  });

  it("holds the reading while the player is in another window, until the phase is over", () => {
    const t = setup();
    t.look("hud", 2000);
    for (let at = 3500; at <= 20_000; at += 1500) t.look("away", at);
    expect(t.session.view().gold?.value).toBe(20);
    expect(t.status()?.state).toBe("away");
    t.session.apply({ type: "phaseEnd", at: 20_500, phase: "planning" });
    t.look("away", 21_000);
    t.look("away", 26_000);
    expect(t.session.view().gold).toBeNull();
  });

  it("lets the reading expire when the game hides its bar", () => {
    const t = setup();
    t.look("hud", 2000);
    for (let at = 3500; at <= 9000; at += 1500) t.look("noHud", at);
    expect(t.session.view()).toMatchObject({ gold: null, shop: null });
  });

  it("stops for good when turned off, and starts again when turned on", () => {
    const t = setup();
    t.watch.setEnabled(false);
    expect(t.processes[0]!.killed).toBe(true);
    expect(t.status()).toMatchObject({ enabled: false, state: "off", error: null });
    const again = setup(t.dir);
    expect(again.processes).toHaveLength(0);
    again.watch.setEnabled(true);
    expect(again.processes).toHaveLength(1);
  });

  it("counts each item on the item bench once per copy, and keeps them while the bench is out of sight", () => {
    const t = setup();
    const icons: [string, Uint8Array][] = [["DA_Tear", new Uint8Array([1])]];
    t.watch.setIcons(icons);
    expect(t.processes[0]!.sent.at(-1)).toEqual({ type: "icons", icons });
    t.look("hud", 2000, [
      { kind: "item", itemId: "DA_Tear", count: 2 }, { kind: "other" }, { kind: "item", itemId: "DA_Sword", count: 1 }, { kind: "empty" },
    ]);
    expect(t.session.view().items).toEqual(["DA_Tear", "DA_Tear", "DA_Sword"]);
    t.look("hud", 3500, null);
    t.look("noHud", 5000);
    expect(t.session.view().items).toEqual(["DA_Tear", "DA_Tear", "DA_Sword"]);
    t.look("hud", 6500, Array<BenchSlot>(10).fill({ kind: "empty" }));
    expect(t.session.view().items).toEqual([]);
  });

  it("sends the icons to a process started after they came", () => {
    const t = setup();
    t.watch.setIcons([["DA_Tear", new Uint8Array([1])]]);
    t.watch.setEnabled(false);
    t.watch.setEnabled(true);
    expect(t.processes.at(-1)!.sent.map((m) => m.type)).toEqual(["vocabulary", "icons", "look"]);
  });

  it("asks for screenshots only while they are kept, keeps the setting, and passes on what comes back", () => {
    const captured: [string, number, Pixels | null][] = [];
    const t = setup(undefined, { onCapture: (...c) => void captured.push(c) });
    t.watch.capture("start");
    expect(t.processes[0]!.sent.at(-1)).toEqual({ type: "capture", tag: "start" });
    const pixels: Pixels = { width: 1, height: 1, data: new Uint8Array(4) };
    t.processes[0]!.emit({ type: "captured", tag: "start", at: 5, pixels });
    expect(captured).toEqual([["start", 5, pixels]]);
    t.watch.setSnapshots(false);
    expect(t.status()).toMatchObject({ snapshots: false });
    const sent = t.processes[0]!.sent.length;
    t.watch.capture("start");
    expect(t.processes[0]!.sent).toHaveLength(sent);
    expect(setup(t.dir).status()).toMatchObject({ enabled: true, snapshots: false });
  });

  it("reports a crash instead of failing with it", () => {
    const t = setup();
    t.processes[0]!.exit(5);
    expect(t.status()).toMatchObject({ state: "error", error: "识别进程退出（5）" });
  });
});

it("tells the game's processes from this app's own", () => {
  expect(["TFT.exe", "TFTClient-Win64-Shipping.exe", "TFT Master.exe", "chrome.exe"].map(isGame)).toEqual([true, true, false, false]);
});

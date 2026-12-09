import type { StateEvent } from "@tft-master/core";
import type { Pixels } from "@tft-master/vision";
import { existsSync, mkdirSync, mkdtempSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Session } from "../session.ts";
import { Snapshots } from "./snapshots.ts";

const pixels: Pixels = { width: 1, height: 1, data: new Uint8Array(4) };

function setup(opts: { keepGames?: number } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "tftm-shots-"));
  const session = new Session({ now: () => Date.now() });
  const asked: string[] = [];
  let enabled = true;
  const shots = new Snapshots({
    session, dir, ...opts,
    capture: (tag) => void asked.push(tag),
    enabled: () => enabled,
    encode: () => new Uint8Array([0xff, 0xd8]),
  });
  const apply = (event: StateEvent) => session.apply(event);
  const files = () => readdirSync(dir).flatMap((game) => readdirSync(join(dir, game)).map((f) => `${game}/${f}`));
  return { dir, session, asked, shots, apply, files, off: () => void (enabled = false) };
}

/** Into planning of the round after `label`'s combat. */
const phase = (at: number, ended: "planning" | "combat" | "draft"): StateEvent => ({ type: "phaseEnd", at, phase: ended });

describe("Snapshots", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 9, 13, 5, 0));
  });
  afterEach(() => vi.useRealTimers());

  it("asks for one at the start of each planning phase, and four more in an augment round", () => {
    const t = setup();
    t.apply(phase(Date.now(), "draft")); // into 1-2
    vi.advanceTimersByTime(3000);
    expect(t.asked).toEqual(["start"]);
    // 1-2 ... 1-4, then 2-1.
    for (let i = 0; i < 3; i++) {
      t.apply(phase(Date.now(), "planning"));
      t.apply(phase(Date.now(), "combat"));
    }
    expect(t.session.view().round?.label).toBe("2-1");
    t.asked.length = 0;
    vi.advanceTimersByTime(31_000);
    expect(t.asked).toEqual(["start", "augment", "augment", "augment", "augment"]);
  });

  it("asks for none once planning is over, nor while they are not kept", () => {
    const t = setup();
    t.apply(phase(Date.now(), "draft"));
    t.apply(phase(Date.now() + 1000, "planning")); // into combat before the 3 s are up
    vi.advanceTimersByTime(5000);
    expect(t.asked).toEqual([]);
    t.off();
    t.apply(phase(Date.now(), "combat"));
    vi.advanceTimersByTime(5000);
    expect(t.asked).toEqual([]);
  });

  it("asks once a round for a bench with something it cannot name", () => {
    const t = setup();
    t.apply(phase(Date.now(), "draft"));
    t.shots.noteBench([{ kind: "empty" }]);
    t.shots.noteBench([{ kind: "other" }]);
    t.shots.noteBench([{ kind: "other" }]);
    expect(t.asked).toEqual(["bench"]);
  });

  it("keeps a game's screenshots in a folder of its own, and only the last few games", () => {
    const t = setup({ keepGames: 2 });
    mkdirSync(join(t.dir, "20261201-1000"));
    mkdirSync(join(t.dir, "20261202-1000"));
    t.apply(phase(Date.now(), "draft"));
    t.shots.save("start", Date.now(), pixels);
    t.shots.save("start", Date.now(), null); // the game was not in front
    expect(t.files()).toEqual(["20261209-1305/130500_1-2_start.jpg"]);
    expect(existsSync(join(t.dir, "20261201-1000"))).toBe(false);

    t.apply({ type: "gameEnd", at: Date.now() });
    vi.setSystemTime(new Date(2026, 11, 9, 13, 45, 10));
    t.apply({ type: "gameStart", at: Date.now() });
    t.apply(phase(Date.now(), "draft"));
    t.shots.save("augment", Date.now(), pixels);
    expect(t.files()).toEqual(["20261209-1305/130500_1-2_start.jpg", "20261209-1345/134510_1-2_augment.jpg"]);
  });
});

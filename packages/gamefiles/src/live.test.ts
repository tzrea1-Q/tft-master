import { appendFileSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { EOG_FILE, LiveGameFiles, LOG_FILE, type LiveEvent } from "./live.ts";

const SELF = "self-puuid-0000000000000000000000";
const OTHER = "other-puuid-000000000000000000000";
const HEADER = "Log file open, 12/05/26 18:00:00\n";
const stamp = (ms: number) => {
  const d = new Date(ms);
  const p = (n: number, w = 2) => String(n).padStart(w, "0");
  return `[${d.getUTCFullYear()}.${p(d.getUTCMonth() + 1)}.${p(d.getUTCDate())}-${p(d.getUTCHours())}.${p(d.getUTCMinutes())}.${p(d.getUTCSeconds())}:${p(d.getUTCMilliseconds(), 3)}][  1]`;
};
const T0 = Date.UTC(2026, 11, 5, 10, 0, 0);
const phase = (at: number, p: string) => `${stamp(at)}TFT: Phase[ETFTPhaseType::${p}Departure]\n`;
const buy = (at: number, unit: string) =>
  `${stamp(at)}Audio.Event.VO.Unit.Purchase Actor[TFTCharacter_${at % 1000} {${unit}}]\n`;
const selfQuery = (at: number) => `${stamp(at)}GET https://x.invalid/wallet?puuid=${SELF}\n`;
const gameEnd = (at: number) => `${stamp(at)}TFTHextechSubsystem: Successfully posted EOG stats block to League Client\n`;
const eog = (units: string[], standing = 1) =>
  JSON.stringify({
    gameId: 1, queueId: 1100,
    statsBlock: {
      gameLengthSeconds: 1, setCoreName: "TFTSet19",
      players: [
        { PUUID: SELF, riotIdGameName: "me", health: 100, ffaStanding: standing,
          boardPieces: units.map((u) => ({ championName: u, starLevel: 1, itemNames: [], price: 1 })) },
        { PUUID: OTHER, riotIdGameName: "them", health: 100, ffaStanding: 2, boardPieces: [] },
      ],
    },
  });

let dirs: string[] = [];
afterEach(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
  dirs = [];
});

function client() {
  const dir = mkdtempSync(join(tmpdir(), "tftm-live-"));
  dirs.push(dir);
  let now = T0;
  const events: LiveEvent[] = [];
  const selves: string[] = [];
  const source = new LiveGameFiles({
    dir,
    now: () => now,
    onEvent: (e) => events.push(e),
    onSelf: (p) => selves.push(p),
    onError: (e) => {
      throw e;
    },
  });
  return {
    dir,
    events,
    selves,
    source,
    at: (t: number) => (now = t),
    log: (text: string) => appendFileSync(join(dir, LOG_FILE), text),
    writeEog: (text: string, mtime: number) => {
      writeFileSync(join(dir, EOG_FILE), text);
      utimesSync(join(dir, EOG_FILE), mtime / 1000, mtime / 1000);
    },
  };
}

const kinds = (events: LiveEvent[]) => events.map((e) => (e.kind === "phase" ? `phase:${e.phase}` : e.kind));

describe("LiveGameFiles", () => {
  it("follows new log lines, decoding only complete lines", () => {
    const c = client();
    c.log(HEADER + selfQuery(T0) + phase(T0 + 1000, "Draft"));
    c.source.poll();
    expect(kinds(c.events)).toEqual(["phase:draft"]);
    const line = buy(T0 + 2000, "DA_Bee19");
    c.log(line.slice(0, 20));
    c.source.poll();
    expect(c.events).toHaveLength(1);
    c.log(line.slice(20));
    c.source.poll();
    expect(c.events.at(-1)).toMatchObject({ kind: "purchase", unitId: "DA_Bee19" });
  });

  it("emits a snapshot after its planning-phase line, identifying the local player", () => {
    const c = client();
    c.log(HEADER + selfQuery(T0) + phase(T0, "Draft"));
    c.source.poll();
    // The client writes the snapshot a second before the phase line reaches the log.
    c.writeEog(eog(["DA_Bee19"]), T0 + 10_000);
    c.at(T0 + 10_200);
    c.source.poll();
    expect(kinds(c.events)).toEqual(["phase:draft"]);
    c.log(phase(T0 + 11_000, "Planning"));
    c.at(T0 + 11_200);
    c.source.poll();
    expect(kinds(c.events)).toEqual(["phase:draft", "phase:planning", "board"]);
    expect(c.events.at(-1)).toMatchObject({ kind: "board", at: T0 + 10_000, snapshot: { board: [{ unitId: "DA_Bee19" }] } });
    expect((c.events.at(-1) as { raw: string }).raw).toContain(OTHER);
    expect(c.selves).toEqual([SELF]);
  });

  it("stops waiting for the phase line after 3 seconds", () => {
    const c = client();
    c.log(HEADER + selfQuery(T0) + phase(T0, "Draft"));
    c.source.poll();
    c.writeEog(eog([]), T0 + 10_000);
    c.at(T0 + 12_000);
    c.source.poll();
    expect(kinds(c.events)).toEqual(["phase:draft"]);
    c.at(T0 + 13_500);
    c.source.poll();
    expect(kinds(c.events)).toEqual(["phase:draft", "board"]);
  });

  it("re-reads a snapshot caught mid-write", () => {
    const c = client();
    c.log(HEADER + selfQuery(T0) + phase(T0, "Planning"));
    c.source.poll();
    c.writeEog(eog(["DA_Bee19"]).slice(0, 40), T0 + 500);
    c.at(T0 + 600);
    c.source.poll();
    expect(kinds(c.events)).toEqual(["phase:planning"]);
    c.writeEog(eog(["DA_Bee19"]), T0 + 700);
    c.at(T0 + 800);
    c.source.poll();
    expect(kinds(c.events)).toEqual(["phase:planning", "board"]);
  });

  it("ignores a snapshot from an earlier game, keeps the final one of this game", () => {
    const c = client();
    c.writeEog(eog(["DA_Old19"]), T0 - 3_600_000);
    c.log(HEADER + selfQuery(T0) + phase(T0, "Draft") + phase(T0 + 20_000, "Planning"));
    c.at(T0 + 20_100);
    c.source.poll();
    expect(kinds(c.events)).toEqual(["phase:draft", "phase:planning"]);
    c.log(gameEnd(T0 + 60_000));
    c.writeEog(eog(["DA_Bee19"], 4), T0 + 59_000);
    c.at(T0 + 63_000);
    c.source.poll();
    expect(kinds(c.events)).toEqual(["phase:draft", "phase:planning", "gameEnd", "board"]);
    expect(c.events.at(-1)).toMatchObject({ snapshot: { standing: 4 } });
  });

  it("keeps the final snapshot when the client then writes the empty one for the next game", () => {
    const c = client();
    c.log(HEADER + selfQuery(T0) + phase(T0, "Draft") + phase(T0 + 20_000, "Planning"));
    c.at(T0 + 20_100);
    c.source.poll();
    // The client may post the end-of-game stats several times.
    c.log(gameEnd(T0 + 60_000) + gameEnd(T0 + 61_000) + gameEnd(T0 + 62_000));
    c.writeEog(eog(["DA_Bee19"], 4), T0 + 60_100);
    c.at(T0 + 60_200);
    c.source.poll();
    // Nothing follows the end, so the final snapshot does not wait for a phase line.
    expect(kinds(c.events)).toEqual(["phase:draft", "phase:planning", "gameEnd", "board"]);
    expect(c.events.at(-1)).toMatchObject({ snapshot: { standing: 4 } });

    const placeholder = (raw: string) => {
      const j = JSON.parse(raw);
      j.gameId = 2;
      for (const p of j.statsBlock.players) Object.assign(p, { ffaStanding: -1, health: -1, boardPieces: [] });
      return JSON.stringify(j);
    };
    c.writeEog(placeholder(eog([])), T0 + 61_000);
    c.at(T0 + 61_100);
    c.source.poll();
    expect(c.events).toHaveLength(4);
  });

  it("does not let the next game's empty file replace a snapshot still waiting", () => {
    const c = client();
    c.log(HEADER + selfQuery(T0) + phase(T0, "Draft") + phase(T0 + 20_000, "Planning"));
    c.at(T0 + 20_100);
    c.source.poll();
    c.writeEog(eog(["DA_Bee19"], 3), T0 + 50_000);
    c.at(T0 + 50_100);
    c.source.poll(); // waiting for its planning line
    const empty = JSON.parse(eog([]));
    for (const p of empty.statsBlock.players) Object.assign(p, { ffaStanding: -1, health: -1, boardPieces: [] });
    c.writeEog(JSON.stringify(empty), T0 + 51_000);
    c.at(T0 + 53_500);
    c.source.poll();
    expect(kinds(c.events)).toEqual(["phase:draft", "phase:planning", "board"]);
    expect(c.events.at(-1)).toMatchObject({ snapshot: { standing: 3 } });
  });

  it("started mid-session, catches up on the game in progress only", () => {
    const c = client();
    c.log(
      HEADER + selfQuery(T0) +
        phase(T0, "Draft") + buy(T0 + 100, "DA_Old19") + gameEnd(T0 + 1000) +
        phase(T0 + 2000, "Draft") + phase(T0 + 3000, "Planning") + buy(T0 + 3100, "DA_Bee19"),
    );
    c.source.poll();
    expect(kinds(c.events)).toEqual(["phase:draft", "phase:planning", "purchase"]);
    expect(c.events.at(-1)).toMatchObject({ unitId: "DA_Bee19" });
  });

  it("starts over when the client opens a new log", () => {
    const c = client();
    c.log(HEADER + selfQuery(T0) + phase(T0, "Draft") + buy(T0 + 1, "DA_Bee19") + buy(T0 + 2, "DA_Bee19"));
    c.source.poll();
    writeFileSync(join(c.dir, LOG_FILE), HEADER + phase(T0 + 9000, "Draft"));
    c.source.poll();
    expect(kinds(c.events)).toEqual(["phase:draft", "purchase", "purchase", "phase:draft"]);
  });
});

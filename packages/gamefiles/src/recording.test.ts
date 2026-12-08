import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, expect, test } from "vitest";
import { anonymizeRecording } from "./anonymize.ts";
import {
  formatBoard, GameFileFormatError, identifySelf, loadRecording, ownSnapshot, parseChessNames,
  parseEogStats, parseLog, parseLogLine, replay, SelfNotFoundError, utcOffsetMinutes,
  type TimelineEvent,
} from "./index.ts";

const game2 = fileURLToPath(new URL("../fixtures/game2", import.meta.url));
const firstFile = "105449_TFTEoGStats.json";
const phaseLine = "[2026.12.05-23.59.00:000][ 78]Phase[ETFTPhaseType::PlanningDeparture]";
const ids = ["fake-local-puuid-00001", "fake-opponent-puuid-02", "fake-opponent-puuid-03"];
const names = ["FakeLocalName", "FakeOpponentTwo", "FakeOpponentThree"];
const raw = {
  gameId: 12345678,
  queueId: 1,
  statsBlock: {
    gameLengthSeconds: 30,
    setCoreName: "synthetic",
    players: ids.map((id, i) => ({
      PUUID: id, riotIdGameName: names[i], health: 100, ffaStanding: 1, boardPieces: [],
    })),
  },
};
const statsText = JSON.stringify(raw);
const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function syntheticRecording(extraLog = "") {
  const dir = mkdtempSync(join(tmpdir(), "gamefiles-"));
  tempDirs.push(dir);
  mkdirSync(join(dir, "snapshots"));
  mkdirSync(join(dir, "final"));
  writeFileSync(join(dir, "final/TFT.log"), [
    "Log file open, 12/05/26 23:59:00",
    phaseLine,
    `https://example.invalid/?puuid=${ids[0]}`,
    `Unrecognized log line ${names.slice(1).join(" ")}`,
    extraLog,
  ].join("\n"));
  for (const file of ["final/TFTEoGStats.json", "snapshots/235900_TFTEoGStats.json", "snapshots/000001_TFTEoGStats.json"]) {
    writeFileSync(join(dir, file), statsText);
  }
  return dir;
}

test("parses fixture log events and the recording offset", () => {
  const log = readFileSync(join(game2, "final/TFT.log"), "utf8");
  const events = parseLog(log);
  for (const [phase, count] of [["planning", 31], ["combat", 31], ["draft", 6]] as const) {
    expect(events.filter((event) => event.kind === "phaseEnd" && event.phase === phase)).toHaveLength(count);
  }
  expect(events.filter((event) => event.kind === "purchase")).toHaveLength(61);
  expect(events.filter((event) => event.kind === "gameEnd")).toHaveLength(2);
  expect(utcOffsetMinutes(log)).toBe(480);
  expect(parseLogLine(phaseLine)).toMatchObject({ kind: "phaseEnd", phase: "planning" });
});

test("parses purchases and star-ups for skinned actors and blocked voice lines", () => {
  const prefix = "[2026.12.05-02.55.21:550][ 78]TFT: [Client] TFTAudioEventSubsystem: ";
  expect(
    parseLogLine(
      `${prefix}Trigger[Audio.Event.VO.Unit.Purchase] Actor[BP_Yorick_Skin21_C_2147310162 {DA_Yorick19}] Plays Event[A_VO_Yorick19_Purchase_Cue]`,
    ),
  ).toMatchObject({ kind: "purchase", unitId: "DA_Yorick19", actorId: "2147310162" });
  expect(
    parseLogLine(
      `${prefix}Actor[TFTCharacter_2147457382 {DA_Varus19}] and Event[Audio.Event.VO.Unit.Purchase] was blocked by InterruptChannel[AC_VO_Action_Shop]`,
    ),
  ).toMatchObject({ kind: "purchase", unitId: "DA_Varus19", actorId: "2147457382" });
  expect(
    parseLogLine(
      `${prefix}Trigger[Audio.Event.VO.Unit.StarUp.2Star] Actor[TFTCharacter_2147462191 {DA_Varus19}] Plays Event[A_VO_Varus19_StarUp_Cue]`,
    ),
  ).toMatchObject({ kind: "starUp", unitId: "DA_Varus19", star: 2 });
});

test("parses fixture EoG stats and rejects missing fields and unknown players", () => {
  const stats = parseEogStats(readFileSync(join(game2, "snapshots", firstFile), "utf8"));
  expect(stats.players).toHaveLength(1);
  expect(() => parseEogStats(JSON.stringify({ ...raw, queueId: undefined }))).toThrow(GameFileFormatError);
  expect(() => ownSnapshot(stats, "unknown")).toThrow(GameFileFormatError);
});

test("writes unit ids the way the log does", () => {
  const text = readFileSync(join(game2, "snapshots", firstFile), "utf8").replace(/"championName":\s*"[^"]*"/, '"championName": "DA_19_Ahri"');
  expect(parseEogStats(text).players[0]!.board[0]!.unitId).toBe("DA_Ahri19");
});

test("identifies self by query hint or frequency and rejects ambiguity", () => {
  const stats = parseEogStats(statsText);
  expect(identifySelf(stats, `?puuid=${ids[0]} ${ids[1]!.repeat(10)}`)).toBe(ids[0]);
  expect(identifySelf(stats, `${ids[0]!.repeat(5)} ${ids[1]}`)).toBe(ids[0]);
  expect(() => identifySelf(stats, ids.join(" "))).toThrow(SelfNotFoundError);
});

test("anonymizes every write and strips fake identifiers from the log", () => {
  const dir = syntheticRecording();
  const out = join(dir, "out");
  expect(anonymizeRecording(dir, out).snapshots).toBe(2);
  for (const file of ["final/TFTEoGStats.json", "snapshots/235900_TFTEoGStats.json", "snapshots/000001_TFTEoGStats.json", "final/TFT.log"]) {
    const result = readFileSync(join(out, file), "utf8");
    if (file.endsWith(".json")) expect(parseEogStats(result).players).toHaveLength(1);
    for (const secret of [...ids, ...names, String(raw.gameId)]) expect(result).not.toContain(secret);
  }
});

test("anonymization refuses to write an allowlisted line carrying a fake name", () => {
  const dir = syntheticRecording(`${phaseLine} ${names[1]}`);
  const out = join(dir, "out");
  expect(() => anonymizeRecording(dir, out)).toThrow(/anonymization leak/);
  expect(existsSync(out)).toBe(false);
});

test("loads and formats the fixture board timeline in chronological order", () => {
  const { events } = loadRecording(game2);
  expect(events.map(({ at }) => at)).toEqual(events.map(({ at }) => at).sort((a, b) => a - b));
  const boards = events.filter((event) => event.kind === "board");
  // The empty file the client writes before the game (everyone at -1) is skipped.
  expect(boards).toHaveLength(38);
  // Snapshots are dated at the end of the second their file name gives.
  expect(boards[0]).toMatchObject({ file: firstFile, at: Date.UTC(2026, 11, 5, 2, 54, 49, 999) });
  const lines = boards.map((event) => formatBoard(event));
  expect(lines[0]).toMatch(/^10:54:49 hp=100 rank=2 /);
});

test("orders snapshots across midnight, after log lines of the same second", () => {
  const dir = syntheticRecording();
  rmSync(join(dir, "final/TFTEoGStats.json"));
  const { events } = loadRecording(dir);
  expect(events.map(({ kind, at }) => [kind, at])).toEqual([
    ["phaseEnd", Date.UTC(2026, 11, 5, 23, 59)],
    ["board", Date.UTC(2026, 11, 5, 23, 59, 0, 999)],
    ["board", Date.UTC(2026, 11, 6, 0, 0, 1, 999)],
  ]);
  const board = events.find((event) => event.kind === "board")!;
  expect(formatBoard(board)).toBe("23:59:00 hp=100 rank=1 n=0 | ");
  board.snapshot.board.push({ unitId: "DA_Example19", star: 2, cost: 1, items: ["TFT_Item_ATFT_Item_B", "TFT19_Item_C"] });
  const chess = parseChessNames('var chess = {"data":[{"hero_EN_name":"DA_19_Example","displayName":"Example"}]};');
  expect(formatBoard(board, chess)).toBe("23:59:00 hp=100 rank=1 n=1 | Example2[AB,C]");
});

test("replay scales waits and aborts a pending sleep", async () => {
  const events: TimelineEvent[] = [0, 30, 100].map((at) => ({ kind: "gameEnd", at }));
  const rec = { utcOffsetMinutes: 0, events };
  const waits: number[] = [];
  const output: TimelineEvent[] = [];
  for await (const event of replay(rec, { speed: 2, sleep: async (ms) => { waits.push(ms); } })) {
    output.push(event);
  }
  expect(waits).toEqual([15, 35]);
  expect(output).toEqual(events);

  const controller = new AbortController();
  const stream = replay(rec, { signal: controller.signal, sleep: () => new Promise(() => {}) });
  expect(await stream.next()).toEqual({ done: false, value: events[0] });
  const pending = stream.next();
  controller.abort();
  expect((await pending).done).toBe(true);
});

// S1 acceptance: replaying a recording yields, per planning phase, exactly the
// board that the planning-era oracle (.scratch/tft-agent/tools/analysis/game_timeline.py)
// prints. expected-timeline.txt was produced by that script on the fixture; the
// oracle also prints the client's empty pre-game file, which the loader skips.
test.each(["game1", "game2"])("replayed %s matches the game_timeline.py oracle", (game) => {
  const dir = fileURLToPath(new URL(`../fixtures/${game}`, import.meta.url));
  const expected = readFileSync(join(dir, "expected-timeline.txt"), "utf8")
    .trimEnd()
    .split("\n")
    .filter((line) => !/ hp=-1 rank=-1 n=0 \| $/.test(line));
  expect(expected).toHaveLength(game === "game1" ? 27 : 38);
  const lines = loadRecording(dir)
    .events.filter((event) => event.kind === "board")
    .map((event) => formatBoard(event));
  expect(lines).toEqual(expected);
});

import { NO_ADVICE } from "@tft-master/core";
import { afterEach, expect, it } from "vitest";
import { ExportLeakError, exportGame, exportGameJson, GameRecordStore } from "./index.ts";
import type { Frame } from "./types.ts";

const players = Array.from({ length: 8 }, (_, index) => ({
  PUUID: `synthetic-puuid-${index}`,
  riotIdGameName: `SyntheticRiot${index}`,
  riotIdTagLine: `SyntheticTag${index}`,
  summonerName: `SyntheticSummoner${index}`,
  playerId: 76543210 + index,
  health: 100 - index,
  ffaStanding: index + 1,
  boardPieces: [{ championName: "ExampleUnit", starLevel: 2, itemNames: ["ExampleItem"], price: 3 }],
}));
const raw = (order = players) => "\uFEFF" + JSON.stringify({
  gameId: 87654321,
  queueId: 1,
  statsBlock: { gameLengthSeconds: 100, setCoreName: "ExampleSet", players: order },
});

let store: GameRecordStore | undefined;
afterEach(() => store?.close());

function fixture(selfPuuid: string | null = players[0]!.PUUID) {
  const db = store = new GameRecordStore(":memory:");
  const gameId = db.startGame({ source: "live", startedAt: 1, selfPuuid, dataVersion: "16.23" });
  db.updateGame(gameId, { endedAt: 9, placement: 2, lastLabel: "2-3" });
  const frame: Frame = {
    gameId, roundIndex: 1, label: "2-1", at: 2,
    state: { health: 90, standing: 2, round: null, gold: null, level: null, xp: null, shop: null, lockedLineup: null, pickedLineup: null, augments: [], items: null, ended: false, seen: null, board: null, bench: [] },
    advice: { ...NO_ADVICE, targetUnitIds: ["ExampleUnit"] },
    coach: [{
      id: 1, question: "What now?", status: "done", directive: "Save gold",
      reasons: ["Build economy"], expand: null, problems: [], rewritten: false, error: null,
    }],
    raw: raw(),
  };
  db.saveFrame(frame);
  db.saveFrame({ ...frame, roundIndex: 2, label: "2-2", at: 3, raw: raw(players.toReversed()) });
  db.saveFrame({ ...frame, roundIndex: 3, label: "2-3", at: 4, raw: null });
  const event = { at: 3, roundIndex: 2, kind: "manual", data: { gold: 10 } };
  db.addEvent({ gameId, ...event });
  return { db, gameId, frame, event };
}

it("exports anonymous players in stable order and preserves frame and event data", () => {
  const { db, gameId, frame, event } = fixture();
  const json = exportGameJson(db, gameId, { now: () => 10 });
  const game = exportGame(db, gameId, { now: () => 10 });
  expect(game).toMatchObject({
    format: "tft-master-game", version: 1, exportedAt: 10,
    game: { source: "live", startedAt: 1, endedAt: 9, placement: 2, lastLabel: "2-3", dataVersion: "16.23", self: "我" },
    events: [event],
  });
  expect(json).toBe(JSON.stringify(game, null, 2) + "\n");
  const labels = ["我", ...Array.from({ length: 7 }, (_, i) => `对手 ${i + 1}`)];
  expect(game.frames.map((entry) => entry.players?.map((player) => player.player) ?? null))
    .toEqual([labels, labels.toReversed(), null]);
  expect(game.frames[0]).toMatchObject({ state: frame.state, advice: frame.advice, coach: frame.coach });
  expect(game.frames[0]?.players?.[0]).toEqual({
    player: "我", health: 100, standing: 1,
    board: [{ unitId: "ExampleUnit", star: 2, items: ["ExampleItem"], cost: 3 }],
  });
  for (const player of players) {
    for (const value of [player.PUUID, player.riotIdGameName, player.riotIdTagLine, player.summonerName, player.playerId]) {
      expect(json).not.toContain(String(value));
    }
  }
  for (const value of ["gameId", "selfPuuid", "raw", "87654321"]) expect(json).not.toContain(value);
});

it("optionally keeps the self Riot ID", () => {
  const { db, gameId } = fixture();
  const game = exportGame(db, gameId, { keepSelf: true });
  expect(game.game.self).toBe("SyntheticRiot0#SyntheticTag0");
  expect(game.frames[0]?.players?.[0]?.player).toBe(game.game.self);
  expect(game.frames[1]?.players?.[7]?.player).toBe(game.game.self);
});

it("numbers all players when the self PUUID is unknown", () => {
  const { db, gameId } = fixture(null);
  const game = exportGame(db, gameId, { keepSelf: true });
  const labels = Array.from({ length: 8 }, (_, i) => `玩家 ${i + 1}`);
  expect(game.game.self).toBe("我");
  expect(game.frames[0]?.players?.map(({ player }) => player)).toEqual(labels);
  expect(game.frames[1]?.players?.map(({ player }) => player)).toEqual(labels.toReversed());
});

it.each(["coach", "event"])("rejects identity leaks in %s without disclosing the value", (field) => {
  const { db, gameId, frame } = fixture();
  const secret = players[1]!.riotIdGameName;
  if (field === "coach") {
    db.saveFrame({ ...frame, coach: [{ ...frame.coach[0]!, directive: `Watch ${secret}` }] });
  } else {
    db.addEvent({ gameId, at: 5, roundIndex: 3, kind: "manual", data: { note: `Watch ${secret}` } });
  }
  const run = () => exportGameJson(db, gameId, { keepSelf: true });
  expect(run).toThrow(ExportLeakError);
  expect(run).toThrow(/^Identity found in export \(riotIdGameName\)$/);
});

it("scans identities even if the snapshot cannot supply player boards", () => {
  const { db, gameId, frame } = fixture();
  const secret = 'Example"Alias';
  db.saveFrame({ ...frame, roundIndex: 3, raw: raw([{ ...players[0]!, summonerName: secret, boardPieces: [] }]).replace('"health":100,', "") });
  expect(exportGame(db, gameId).frames[2]?.players).toBeNull();
  db.addEvent({ gameId, at: 5, roundIndex: 3, kind: "manual", data: { [secret]: true } });
  expect(() => exportGame(db, gameId)).toThrow(/^Identity found in export \(summonerName\)$/);
});

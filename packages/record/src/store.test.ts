import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NO_ADVICE, type StateView } from "@tft-master/core";
import { describe, expect, it } from "vitest";
import { GameRecordStore } from "./store.ts";
import type { Frame } from "./types.ts";

const view = (label: string, units: string[]): StateView => ({
  health: 90, standing: 2, round: { index: 1, label, phase: "planning", phaseAt: 0 }, gold: null, level: null, xp: null, shop: null, lockedLineup: null, pickedLineup: null, augments: [], items: null, ended: false, seen: null,
  board: { units: units.map((unitId) => ({ unitId, star: 1, items: [] })), source: "file", round: 1, current: true },
  bench: [],
});
const frame = (gameId: number, roundIndex: number, label: string, extra: Partial<Frame> = {}): Frame => ({
  gameId, roundIndex, label, at: roundIndex * 1000, state: view(label, ["DA_Bee99"]),
  advice: NO_ADVICE, raw: null, coach: [], ...extra,
});

describe("GameRecordStore", () => {
  it("returns any frame of a game by round label or index", () => {
    const store = new GameRecordStore(":memory:");
    const id = store.startGame({ source: "replay", startedAt: 1, dataVersion: "16.23" });
    store.saveFrame(frame(id, 1, "1-2"));
    store.saveFrame(frame(id, 2, "1-3", { raw: "{\"x\":1}" }));
    expect(store.frame(id, "1-3")).toMatchObject({ roundIndex: 2, label: "1-3", raw: "{\"x\":1}" });
    expect(store.frame(id, 1)?.state.round?.label).toBe("1-2");
    expect(store.frame(id, "9-9")).toBeNull();
    expect(store.frames(id).map((f) => f.label)).toEqual(["1-2", "1-3"]);
    expect(store.lastFrame(id)?.label).toBe("1-3");
    expect(store.lastFrame(id + 1)).toBeNull();
  });

  it("updates a frame in place, keeping the raw snapshot when none is given", () => {
    const store = new GameRecordStore(":memory:");
    const id = store.startGame({ source: "live", startedAt: 1 });
    store.saveFrame(frame(id, 1, "2-1", { raw: "snapshot" }));
    const coach = [{ id: 1, question: "q", status: "done", directive: "d", reasons: ["r"], expand: null, problems: [], rewritten: false, error: null }];
    store.saveFrame(frame(id, 1, "2-1", { state: view("2-1", ["DA_Ant99"]), coach }));
    const f = store.frame(id, "2-1")!;
    expect(f.raw).toBe("snapshot");
    expect(f.state.board?.units.map((u) => u.unitId)).toEqual(["DA_Ant99"]);
    expect(f.coach).toEqual(coach);
    expect(store.frames(id)).toHaveLength(1);
  });

  it("keeps games apart and records events and the result", () => {
    const store = new GameRecordStore(":memory:");
    const a = store.startGame({ source: "live", startedAt: 1 });
    const b = store.startGame({ source: "live", startedAt: 2 });
    store.addEvent({ gameId: a, at: 5, roundIndex: 1, kind: "purchase", data: { unitId: "DA_Bee99" } });
    store.updateGame(a, { endedAt: 9, placement: 3, lastLabel: "5-1" });
    expect(store.events(a)).toEqual([{ gameId: a, at: 5, roundIndex: 1, kind: "purchase", data: { unitId: "DA_Bee99" } }]);
    expect(store.events(b)).toEqual([]);
    expect(store.games().map((g) => g.id)).toEqual([b, a]);
    expect(store.game(a)).toMatchObject({ endedAt: 9, placement: 3, lastLabel: "5-1", source: "live" });
    store.deleteGame(a);
    expect(store.frames(a)).toEqual([]);
    expect(store.events(a)).toEqual([]);
  });

  it("keeps one review per game, the last written", () => {
    const store = new GameRecordStore(":memory:");
    const id = store.startGame({ source: "live", startedAt: 1 });
    expect(store.review(id)).toBeNull();
    const review = { gameId: id, createdAt: 5, model: "m", text: "t", diagnosis: ["a"], lessons: ["b"], problems: [], seconds: 12.5, usage: { promptTokens: 1, completionTokens: 2 } };
    store.saveReview(review);
    store.saveReview({ ...review, createdAt: 6, diagnosis: ["c"], usage: null });
    expect(store.review(id)).toEqual({ ...review, createdAt: 6, diagnosis: ["c"], usage: null });
    store.deleteGame(id);
    expect(store.review(id)).toBeNull();
  });

  it("keeps the questions asked about a game, oldest first", () => {
    const store = new GameRecordStore(":memory:");
    const id = store.startGame({ source: "live", startedAt: 1 });
    store.addQuestion({ gameId: id, at: 2, question: "b", answer: "B", problems: [] });
    const first = store.addQuestion({ gameId: id, at: 1, question: "a", answer: "A", problems: ["x"] });
    expect(store.questions(id)).toEqual([
      { id: first, gameId: id, at: 1, question: "a", answer: "A", problems: ["x"] },
      expect.objectContaining({ question: "b" }),
    ]);
    store.deleteGame(id);
    expect(store.questions(id)).toEqual([]);
  });

  it("keeps the lineups a game was advised by, each version once, the last of each", () => {
    const store = new GameRecordStore(":memory:");
    const a = store.startGame({ source: "live", startedAt: 1 });
    const b = store.startGame({ source: "live", startedAt: 2 });
    const v1 = { id: "7", name: "阿狸" };
    store.saveLineups(a, "mine", [v1, { id: "8", name: "盖伦" }]);
    store.saveLineups(b, "mine", [v1]);
    expect(store.game(a)?.library).toBe("mine");
    expect(store.gameLineups(a)).toEqual([{ id: "7", name: "阿狸" }, { id: "8", name: "盖伦" }]);
    // Read again mid-game: the guide changed.
    store.saveLineups(a, "mine", [{ id: "7", name: "新阿狸" }]);
    expect(store.gameLineups(a)).toEqual([{ id: "8", name: "盖伦" }, { id: "7", name: "新阿狸" }]);
    expect(store.gameLineups(b)).toEqual([v1]);
    expect(store.gameLineups(store.startGame({ source: "live", startedAt: 3 }))).toEqual([]);
    store.deleteGame(a);
    expect(store.gameLineups(a)).toEqual([]);
  });

  it("adds the library column to a record made before it", () => {
    const dir = mkdtempSync(join(tmpdir(), "tftm-record-"));
    try {
      const path = join(dir, "records.sqlite");
      const old = new DatabaseSync(path);
      old.exec("CREATE TABLE games (id INTEGER PRIMARY KEY, source TEXT NOT NULL, started_at INTEGER NOT NULL, ended_at INTEGER, placement INTEGER, last_label TEXT, data_version TEXT, self_puuid TEXT)");
      old.exec("INSERT INTO games (source, started_at) VALUES ('live', 1)");
      old.close();
      const store = new GameRecordStore(path);
      expect(store.games()).toEqual([expect.objectContaining({ id: 1, library: null })]);
      store.saveLineups(1, "builtin", [{ id: "1" }]);
      expect(store.game(1)?.library).toBe("builtin");
      store.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("persists to a file with WAL", () => {
    const dir = mkdtempSync(join(tmpdir(), "tftm-record-"));
    try {
      const path = join(dir, "records.sqlite");
      const first = new GameRecordStore(path);
      const id = first.transaction(() => {
        const g = first.startGame({ source: "live", startedAt: 1 });
        first.saveFrame(frame(g, 1, "1-2"));
        return g;
      });
      first.close();
      const again = new GameRecordStore(path);
      expect(again.frame(id, "1-2")?.label).toBe("1-2");
      again.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

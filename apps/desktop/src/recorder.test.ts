// S7 acceptance: after replaying game 2, any planning phase's frame can be read
// back by its round label, with the merged state, the raw snapshot and the log.

import type { CoachView } from "@tft-master/core";
import { parseGuide, type GameDatabase } from "@tft-master/data";
import { GameRecordStore } from "@tft-master/record";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { Recorder } from "./recorder.ts";
import { replayInto } from "./replay.ts";
import { Session } from "./session.ts";

const game2 = fileURLToPath(new URL("../../../packages/gamefiles/fixtures/game2", import.meta.url));

async function recordGame2() {
  const session = new Session({ now: () => 0 });
  const store = new GameRecordStore(":memory:");
  const recorder = new Recorder({ session, store, source: "replay" });
  await replayInto(session, game2, {
    speed: Infinity,
    onSelf: (p) => recorder.setSelf(p),
    onRawSnapshot: (t) => recorder.rawSnapshot(t),
  });
  return { session, store, recorder, gameId: recorder.currentGameId! };
}

describe("Recorder", () => {
  it("keeps one frame per planning phase of game 2, retrievable by round label", async () => {
    const { store, gameId } = await recordGame2();
    const game = store.game(gameId)!;
    expect(game).toMatchObject({ source: "replay", lastLabel: "6-5", selfPuuid: "anonymized-local-player-puuid" });
    expect(game.endedAt).not.toBeNull();

    const frames = store.frames(gameId);
    expect(frames.map((f) => f.roundIndex)).toEqual(frames.map((_, i) => i + 1));
    // Every frame is a planning phase: carousels (x-4) never relabel the x-3 frame.
    const labels = frames.map((f) => f.label);
    expect(labels).toContain("4-7");
    expect(labels.filter((l) => /^\d-4$/.test(l ?? "") && l !== "1-4")).toEqual([]);
    for (const label of ["1-2", "2-3", "3-3", "4-3", "5-3"]) expect(store.frame(gameId, label)?.label).toBe(label);

    const f = store.frame(gameId, "4-7")!;
    expect(f.state.round).toMatchObject({ label: "4-7", phase: expect.any(String) });
    expect(f.state.board?.units.length).toBeGreaterThan(0);
    expect(f.raw).toContain("statsBlock");
    // The frame's board is what the raw snapshot says the local player had.
    const raw = JSON.parse(f.raw!.replace(/^\uFEFF/, "")) as {
      statsBlock: { players: { boardPieces: { championName: string }[] }[] };
    };
    const fromRaw = raw.statsBlock.players[0]!.boardPieces.map((p) => p.championName).sort();
    expect(f.state.board!.units.map((u) => u.unitId).sort()).toEqual(fromRaw);

    const kinds = new Set(store.events(gameId).map((e) => e.kind));
    expect(kinds).toEqual(new Set(["phaseEnd", "purchase", "starUp", "gameEnd"]));
    expect(store.events(gameId).filter((e) => e.kind === "purchase").length).toBe(61);
  });

  it("stores the coach's finished answers and manual entries in the current frame", async () => {
    const session = new Session({ now: () => 10 });
    const store = new GameRecordStore(":memory:");
    const recorder = new Recorder({ session, store, source: "live" });
    session.apply({ type: "phaseEnd", at: 1, phase: "draft" });
    session.manual({ kind: "addBench", unitId: "DA_Bee99", star: 2 });
    const answer: CoachView = {
      id: 7, label: "1-2", question: "接下来怎么打？", status: "streaming", text: "", directive: null, reasons: [],
      expand: null, route: null, problems: [], rewritten: false, quick: false, error: null, firstTokenSeconds: null, totalSeconds: null,
    };
    session.setCoach(answer);
    session.setCoach({ ...answer, status: "done", directive: "存钱", reasons: ["利息"], quick: true, firstTokenSeconds: 16, totalSeconds: 18 });
    const gameId = recorder.currentGameId!;
    const frame = store.frame(gameId, "1-2")!;
    expect(frame.coach).toEqual([
      expect.objectContaining({ id: 7, question: "接下来怎么打？", directive: "存钱", reasons: ["利息"], quick: true, firstTokenSeconds: 16, totalSeconds: 18 }),
    ]);
    expect(frame.state.bench).toEqual([expect.objectContaining({ unitId: "DA_Bee99", star: 2 })]);
    expect(store.events(gameId).map((e) => e.kind)).toEqual(["phaseEnd", "manual"]);

    // An answer that finishes after the next planning phase began stays with the phase it was asked in.
    session.setCoach({ ...answer, id: 8, label: "1-2", status: "streaming" });
    session.apply({ type: "phaseEnd", at: 19, phase: "planning" });
    session.apply({ type: "phaseEnd", at: 20, phase: "combat" });
    session.setCoach({ ...answer, id: 8, label: "1-2", status: "done", directive: "升级" });
    expect(store.frame(gameId, "1-2")!.coach.map((c) => c.id)).toEqual([7, 8]);
    expect(store.frame(gameId, "1-3")!.coach).toEqual([]);
  });

  it("keeps what the assistant showed each time it changes, for the review", () => {
    const db: GameDatabase = {
      version: { version: "16.23", season: "2026.S19", time: "t" },
      units: [{ id: "DA_Ahri19", tencentId: "1", name: "阿狸", cost: 4, traitIds: [], role: "法师", image: "", inShop: true }],
      traits: [], items: [], augments: [],
    } as unknown as GameDatabase;
    const session = new Session({ now: () => 0 });
    session.setData(db, { id: "mine", name: "我的攻略", kind: "custom", lineups: [parseGuide({ id: "7", name: "测试阵容", units: [{ unit: "DA_Ahri19", carry: true }] }, db)], own: false, problems: [] });
    const store = new GameRecordStore(":memory:");
    const recorder = new Recorder({ session, store, source: "live" });
    session.apply({ type: "phaseEnd", at: 1, phase: "draft" });
    session.manual({ kind: "lockLineup", lineupId: "7" });
    session.apply({ type: "phaseEnd", at: 2, phase: "planning" });
    session.apply({ type: "phaseEnd", at: 3, phase: "combat" });
    const shown = store.events(recorder.currentGameId!).filter((e) => e.kind === "shown");
    expect(shown).toHaveLength(1);
    expect(shown[0]!.data).toMatchObject({ lineupId: "7", status: "locked", mustBuy: [] });
  });

  it("starts a new game at the carousel after the end-of-game stats", () => {
    const session = new Session({ now: () => 0 });
    const store = new GameRecordStore(":memory:");
    const recorder = new Recorder({ session, store, source: "live" });
    session.apply({ type: "phaseEnd", at: 1, phase: "draft" });
    session.apply({ type: "phaseEnd", at: 1.5, phase: "planning" });
    session.apply({ type: "fileBoard", at: 2, health: 100, standing: 3, board: [] });
    session.apply({ type: "gameEnd", at: 3 });
    const first = recorder.currentGameId;
    session.apply({ type: "phaseEnd", at: 4, phase: "draft" });
    expect(recorder.currentGameId).not.toBe(first);
    expect(store.games()).toHaveLength(2);
    expect(store.game(first!)).toMatchObject({ endedAt: 3, placement: 3 });
  });

  it("starts a new game when the client opens a new log, though the last one's end was missed", () => {
    const session = new Session({ now: () => 0 });
    const store = new GameRecordStore(":memory:");
    const recorder = new Recorder({ session, store, source: "live" });
    session.apply({ type: "phaseEnd", at: 1, phase: "draft" });
    const first = recorder.currentGameId;
    session.apply({ type: "gameStart", at: 2 });
    session.apply({ type: "phaseEnd", at: 3, phase: "draft" });
    expect(recorder.currentGameId).not.toBe(first);
    expect(store.games()).toHaveLength(2);
  });

  it("keeps the placement when a write after the end has no standing", () => {
    const session = new Session({ now: () => 0 });
    const store = new GameRecordStore(":memory:");
    const recorder = new Recorder({ session, store, source: "live" });
    session.apply({ type: "phaseEnd", at: 1, phase: "draft" });
    session.apply({ type: "gameEnd", at: 3 });
    session.apply({ type: "fileBoard", at: 4, health: -5, standing: 6, board: [] });
    session.apply({ type: "fileBoard", at: 5, health: -1, standing: -1, board: [] });
    expect(store.game(recorder.currentGameId!)).toMatchObject({ placement: 6 });
  });

  it("never lets a storage failure break the session", () => {
    const session = new Session({ now: () => 0 });
    const store = new GameRecordStore(":memory:");
    const lines: string[] = [];
    new Recorder({ session, store, source: "live", log: (l) => lines.push(l) });
    store.close();
    expect(() => session.apply({ type: "phaseEnd", at: 1, phase: "draft" })).not.toThrow();
    expect(lines[0]).toContain("Game record write failed");
  });
});

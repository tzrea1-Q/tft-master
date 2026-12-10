import type { ServerMessage } from "@tft-master/core";
import { parseGuide, seasonConfig, type GameDatabase } from "@tft-master/data";
import { GameRecordStore } from "@tft-master/record";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { Recorder } from "./recorder.ts";
import { replayInto } from "./replay.ts";
import { answerReview } from "./reviews.ts";
import { Session } from "./session.ts";

const game2 = fileURLToPath(new URL("../../../packages/gamefiles/fixtures/game2", import.meta.url));
const db = {
  version: { version: "16.23", season: "2026.S19", time: "t" },
  units: [{ id: "DA_Vayne19", tencentId: "1", name: "薇恩", cost: 3, traitIds: [], role: "物理射手", image: "", inShop: true }],
  traits: [], items: [], augments: [],
} as unknown as GameDatabase;

async function setup() {
  const session = new Session({ now: () => 0 });
  session.setData(db, { lineups: [parseGuide({ id: "7", name: "薇恩", units: [{ unit: "DA_Vayne19", carry: true }] }, db)], own: false, problems: [] },
    seasonConfig(db.version.season));
  const store = new GameRecordStore(":memory:");
  const recorder = new Recorder({ session, store, source: "replay" });
  await replayInto(session, game2, { speed: Infinity, onSelf: (p) => recorder.setSelf(p), onRawSnapshot: (t) => recorder.rawSnapshot(t) });
  const got: ServerMessage[] = [];
  const ctx = { local: true, reply: (m: ServerMessage) => got.push(m) };
  return { session, store, gameId: recorder.currentGameId!, got, ctx };
}

describe("answerReview", () => {
  it("lists the recorded games, then gives one game's facts and one of its rounds to the page that asked", async () => {
    const { session, store, gameId, got, ctx } = await setup();
    answerReview({ type: "review", action: "list" }, ctx, store, session);
    expect(got[0]).toMatchObject({ type: "reviewList", games: [{ id: gameId, placement: 2, lastLabel: "6-5" }] });

    answerReview({ type: "review", action: "open", gameId }, ctx, store, session);
    const review = got[1];
    expect(review?.type === "review" && review.reason).toBeNull();
    expect(review?.type === "review" && review.facts?.rounds.at(-1)?.at.label).toBe("6-6");
    // The committed fixture keeps the local player only: the review says so rather than guessing.
    expect(review?.type === "review" && review.facts?.missing).toContain("opponents");

    answerReview({ type: "review", action: "frame", gameId, roundIndex: 20 }, ctx, store, session);
    const frame = got[2];
    expect(frame?.type === "reviewFrame" && frame.frame).toMatchObject({ at: { roundIndex: 20 }, opponents: [] });
    expect(frame?.type === "reviewFrame" && frame.frame?.board.length).toBeGreaterThan(0);
    // Nothing that names a player goes to the page with a round.
    expect(JSON.stringify(frame)).not.toMatch(/puuid/i);
  });

  it("says why a game cannot be reviewed", async () => {
    const { session, store, got, ctx } = await setup();
    answerReview({ type: "review", action: "open", gameId: 999 }, ctx, store, session);
    expect(got[0]).toEqual({ type: "review", gameId: 999, facts: null, reason: "找不到这局的记录" });
    answerReview({ type: "review", action: "open", gameId: 1 }, ctx, store, new Session());
    expect(got[1]).toMatchObject({ facts: null, reason: "游戏数据还没加载，稍后再试" });
  });

  it("answers a record it cannot read with an error, and keeps going", async () => {
    const { session, store, gameId, got, ctx } = await setup();
    const broken = { ...store, frames: () => { throw new Error("bad frame"); }, game: store.game.bind(store), events: store.events.bind(store) } as unknown as GameRecordStore;
    const log: string[] = [];
    answerReview({ type: "review", action: "open", gameId }, ctx, broken, session, (l) => log.push(l));
    expect(got[0]).toMatchObject({ type: "review", facts: null, reason: "这局的记录读不了" });
    expect(log[0]).toContain("bad frame");
  });
});

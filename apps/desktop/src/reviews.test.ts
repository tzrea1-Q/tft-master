import type { ServerMessage } from "@tft-master/core";
import { parseGuide, seasonConfig, type GameDatabase } from "@tft-master/data";
import { GameRecordStore } from "@tft-master/record";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { Recorder } from "./recorder.ts";
import { replayInto } from "./replay.ts";
import { Reviews } from "./reviews.ts";
import { Session } from "./session.ts";

const game2 = fileURLToPath(new URL("../../../packages/gamefiles/fixtures/game2", import.meta.url));
const db = {
  version: { version: "16.23", season: "2026.S19", time: "t" },
  units: [{ id: "DA_Vayne19", tencentId: "1", name: "薇恩", cost: 3, traitIds: [], role: "物理射手", image: "", inShop: true }],
  traits: [], items: [], augments: [],
} as unknown as GameDatabase;
const llm = { baseUrl: "https://llm.example", apiKey: "k", model: "m", thinking: false };

const ANSWER = "【诊断】\n- 定阵：[2-1] 开局没有对子，定阵没问题\n- [3-2] 掉血后没有调整\n【教训】\n1. 掉血就调整";

function model(answer = ANSWER) {
  let calls = 0;
  const bodies: string[] = [];
  const fake = (async (_url: string, init: RequestInit) => {
    calls++;
    bodies.push(String(init.body));
    const body = [{ choices: [{ delta: { content: answer } }] }, "[DONE]"].map((e) => `data: ${typeof e === "string" ? e : JSON.stringify(e)}\n\n`).join("");
    return new Response(body, { status: 200 });
  }) as unknown as typeof fetch;
  return { fetch: fake, calls: () => calls, bodies };
}

async function setup(withLlm = true, answer?: string) {
  const session = new Session({ now: () => 0 });
  session.setData(db, { id: "mine", name: "我的攻略", kind: "custom", lineups: [parseGuide({ id: "7", name: "薇恩", units: [{ unit: "DA_Vayne19", carry: true }] }, db)], own: false, problems: [] },
    seasonConfig(db.version.season));
  const store = new GameRecordStore(":memory:");
  const recorder = new Recorder({ session, store, source: "replay" });
  await replayInto(session, game2, { speed: Infinity, onSelf: (p) => recorder.setSelf(p), onRawSnapshot: (t) => recorder.rawSnapshot(t) });
  const got: ServerMessage[] = [];
  const ctx = { local: true, reply: (m: ServerMessage) => got.push(m) };
  const fake = model(answer);
  const log: string[] = [];
  const reviews = new Reviews({ store, session, llm: () => (withLlm ? llm : null), fetch: fake.fetch, log: (l) => log.push(l) });
  return { session, store, reviews, gameId: recorder.currentGameId!, got, ctx, fake, log };
}

describe("Reviews", () => {
  it("lists the recorded games, then gives one game's facts and one of its rounds to the page that asked", async () => {
    const { reviews, gameId, got, ctx } = await setup(false);
    reviews.handle({ type: "review", action: "list" }, ctx);
    expect(got[0]).toMatchObject({ type: "reviewList", games: [{ id: gameId, placement: 2, lastLabel: "6-5" }] });

    reviews.handle({ type: "review", action: "open", gameId }, ctx);
    const review = got[1];
    expect(review).toMatchObject({ type: "review", reason: null, diagnosis: null, canWrite: false });
    expect(review?.type === "review" && review.facts?.rounds.at(-1)?.at.label).toBe("6-6");
    // The committed fixture keeps the local player only: the review says so rather than guessing.
    expect(review?.type === "review" && review.facts?.missing).toContain("opponents");

    reviews.handle({ type: "review", action: "frame", gameId, roundIndex: 20 }, ctx);
    const frame = got[2];
    expect(frame?.type === "reviewFrame" && frame.frame).toMatchObject({ at: { roundIndex: 20 }, opponents: [] });
    expect(frame?.type === "reviewFrame" && frame.frame?.board.length).toBeGreaterThan(0);
    // Nothing that names a player goes to the page with a round.
    expect(JSON.stringify(frame)).not.toMatch(/puuid/i);
  });

  it("works a game out by the guides of its day, however they change after (issue 28)", async () => {
    const { reviews, session, store, gameId, got, ctx } = await setup(false);
    expect(store.game(gameId)?.library).toBe("mine");
    reviews.handle({ type: "review", action: "list" }, ctx);
    const before = got[0]?.type === "reviewList" ? got[0].games[0] : null;
    expect(before?.lineupName).toBe("薇恩");
    reviews.handle({ type: "review", action: "open", gameId }, ctx);
    const facts = got[1]?.type === "review" ? got[1].facts : null;

    session.setData(db, { id: "other", name: "别的库", kind: "custom", own: true, problems: [], lineups: [
      parseGuide({ id: "7", name: "改过的薇恩", units: [{ unit: "DA_Vayne19", star: 3, carry: true }] }, db),
    ] }, seasonConfig(db.version.season));
    reviews.handle({ type: "review", action: "list" }, ctx);
    expect(got[2]?.type === "reviewList" && got[2].games[0]?.lineupName).toBe("薇恩");
    reviews.handle({ type: "review", action: "open", gameId }, ctx);
    expect(got[3]?.type === "review" && got[3].facts).toEqual(facts);
  });

  it("writes the diagnosis the first time a game is opened, keeps it, and writes it again only when asked", async () => {
    const { reviews, store, gameId, got, ctx, fake } = await setup();
    reviews.handle({ type: "review", action: "open", gameId }, ctx);
    expect(got[0]).toMatchObject({ type: "review", diagnosis: null, canWrite: true });
    expect(got[1]).toMatchObject({ type: "reviewDiagnosis", gameId, diagnosis: { status: "writing" } });
    await reviews.idle();
    const done = got.at(-1);
    expect(done).toMatchObject({ type: "reviewDiagnosis", diagnosis: { status: "done", lessons: ["掉血就调整"], problems: [] } });
    expect(store.review(gameId)).toMatchObject({ model: "m", diagnosis: ["定阵：[2-1] 开局没有对子，定阵没问题", "[3-2] 掉血后没有调整"] });

    got.length = 0;
    reviews.handle({ type: "review", action: "open", gameId }, ctx);
    expect(got).toEqual([expect.objectContaining({ type: "review", diagnosis: expect.objectContaining({ status: "done" }) })]);
    expect(fake.calls()).toBe(1);

    reviews.handle({ type: "review", action: "diagnose", gameId }, ctx);
    await reviews.idle();
    expect(fake.calls()).toBe(2);
  });

  it("sends a diagnosis being written to another page that opens the game meanwhile", async () => {
    const { reviews, gameId, ctx, fake } = await setup();
    const other: ServerMessage[] = [];
    reviews.handle({ type: "review", action: "open", gameId }, ctx);
    reviews.handle({ type: "review", action: "open", gameId }, { local: false, reply: (m) => other.push(m) });
    expect(other[0]).toMatchObject({ type: "review", diagnosis: { status: "writing" } });
    await reviews.idle();
    expect(other.at(-1)).toMatchObject({ type: "reviewDiagnosis", diagnosis: { status: "done" } });
    expect(fake.calls()).toBe(1);
  });

  it("keeps what is still at odds with the facts after the rewrite", async () => {
    const { reviews, store, gameId, ctx, fake } = await setup(true, "【诊断】\n- [9-9] 不存在的回合\n- 没有引用\n【教训】\n1. x");
    reviews.handle({ type: "review", action: "open", gameId }, ctx);
    await reviews.idle();
    expect(fake.calls()).toBe(2);
    expect(store.review(gameId)?.problems).toContain("这局没有 9-9 这个回合");
  });

  it("answers a question about the game with the rounds it names in full, and keeps it", async () => {
    const { reviews, store, gameId, got, ctx, fake } = await setup(true, "[6-5] 场上 8 个弈子，记录里没有站位");
    reviews.handle({ type: "review", action: "ask", gameId, question: "6-5 为什么输？" }, ctx);
    expect(got[0]).toMatchObject({ type: "reviewAnswer", gameId, qa: { question: "6-5 为什么输？", status: "writing" } });
    await reviews.idle();
    expect(got.at(-1)).toMatchObject({ type: "reviewAnswer", qa: { status: "done", answer: "[6-5] 场上 8 个弈子，记录里没有站位", problems: [] } });
    expect(fake.bodies[0]).toContain("[6-5] 这回合的详情");
    expect(store.questions(gameId)).toMatchObject([{ question: "6-5 为什么输？" }]);

    // Kept: it comes with the facts next time, and the next question is asked with it.
    got.length = 0;
    reviews.handle({ type: "review", action: "open", gameId }, { ...ctx });
    await reviews.idle();
    const review = got.find((m) => m.type === "review");
    expect(review?.type === "review" && review.chat).toMatchObject([{ question: "6-5 为什么输？", status: "done" }]);
    reviews.handle({ type: "review", action: "ask", gameId, question: "那该怎么打？" }, ctx);
    await reviews.idle();
    expect(fake.bodies.at(-1)).toContain("6-5 为什么输？");
  });

  it("says that a question needs an LLM", async () => {
    const { reviews, gameId, got, ctx } = await setup(false);
    reviews.handle({ type: "review", action: "ask", gameId, question: "为什么？" }, ctx);
    expect(got[0]).toMatchObject({ type: "reviewAnswer", qa: { status: "error", error: "在「设置」里配好 LLM 才能追问" } });
  });

  it("says why a game cannot be reviewed", async () => {
    const { reviews, store, got, ctx } = await setup(false);
    reviews.handle({ type: "review", action: "open", gameId: 999 }, ctx);
    expect(got[0]).toEqual({ type: "review", gameId: 999, facts: null, reason: "找不到这局的记录", diagnosis: null, canWrite: false, chat: [] });
    new Reviews({ store, session: new Session(), llm: () => null }).handle({ type: "review", action: "open", gameId: 1 }, ctx);
    expect(got[1]).toMatchObject({ facts: null, reason: "游戏数据还没加载，稍后再试" });
  });

  it("answers a record it cannot read with an error, and keeps going", async () => {
    const { session, store, gameId, got, ctx } = await setup(false);
    const broken = Object.assign(Object.create(store) as GameRecordStore, { frames: () => { throw new Error("bad frame"); } });
    const log: string[] = [];
    new Reviews({ store: broken, session, llm: () => null, log: (l) => log.push(l) }).handle({ type: "review", action: "open", gameId }, ctx);
    expect(got[0]).toMatchObject({ type: "review", facts: null, reason: "这局的记录读不了" });
    expect(log[0]).toContain("bad frame");
  });
});

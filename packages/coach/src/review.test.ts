import type { EngineDb, ReviewFacts } from "@tft-master/core";
import { describe, expect, it } from "vitest";
import { askReview, checkReview, parseReview, writeReview } from "./review.ts";

const db: EngineDb = {
  units: [
    { id: "A", name: "阿狸", cost: 4, traitIds: [], role: "" },
    { id: "M", name: "梅尔", cost: 4, traitIds: [], role: "" },
    { id: "J", name: "金克丝", cost: 4, traitIds: [], role: "" },
  ],
  traits: [], items: [],
};
const at = (roundIndex: number, label: string) => ({ roundIndex, label });
const facts: ReviewFacts = {
  gameId: 1, placement: 6, lastLabel: "5-3", opponents: [{ n: 1, name: "x" }, { n: 2, name: "y" }],
  rounds: [
    { at: at(20, "4-1"), health: 61, standing: 5, level: 7, gold: 51, lineupId: "A", lost: 0, result: "win" },
    { at: at(21, "4-2"), health: 61, standing: 6, level: 7, gold: 52, lineupId: "A", lost: 14, result: "loss" },
  ],
  opening: null,
  lineup: { played: "A", changes: [], since: null, signal: null, better: null, later: null, lobby: [] },
  keyRounds: [], missing: [],
};
const factsText = "最终的阵容：「拼多多阿狸梅尔」\n阿狸：卡池 10 张，对手 1 3\n梅尔";

const good = `【诊断】
- 定阵：[4-2] 已有对手 1 在玩「拼多多阿狸梅尔」，阿狸被拿走 3 张，该考虑转
- [4-1] 引擎说升 8 级，你留着 51 金没升，4-2 掉了 14 血
【教训】
1. 4-1 有 50 金就按节奏升 8 级`;

describe("parseReview", () => {
  it("reads the bullets of both sections", () => {
    expect(parseReview(good)).toEqual({
      diagnosis: ["定阵：[4-2] 已有对手 1 在玩「拼多多阿狸梅尔」，阿狸被拿走 3 张，该考虑转", "[4-1] 引擎说升 8 级，你留着 51 金没升，4-2 掉了 14 血"],
      lessons: ["4-1 有 50 金就按节奏升 8 级"],
    });
  });
});

describe("checkReview", () => {
  it("passes notes the facts bear out", () => {
    expect(checkReview(parseReview(good), facts, factsText, db)).toEqual([]);
    // The model leaves out the spaces in a lineup's name.
    expect(checkReview(parseReview(good), facts, factsText.replace("拼多多阿狸梅尔", "拼多多 阿狸梅尔"), db)).toEqual([]);
  });

  it("catches rounds, opponents, units and lineups that are not in the facts, and uncited diagnoses", () => {
    const bad = `【诊断】
- [3-2] 对手 5 抢了金克丝，应该转「爵士金克丝」
- 整局运营太慢
【教训】
1. 早点升级`;
    expect(checkReview(parseReview(bad), facts, factsText, db).map((p) => p.code).sort()).toEqual(["lineup", "opponent", "round", "uncited", "unit"]);
  });

  it("takes a round with a note after it as cited", () => {
    const noted = good.replace("- [4-1] 引擎说升 8 级", "- [4-1 当时看] 引擎说升 8 级");
    expect(noted).not.toBe(good);
    expect(checkReview(parseReview(noted), facts, factsText, db)).toEqual([]);
    expect(checkReview(parseReview(noted.replace("[4-1 当时看]", "[3-2 当时看]")), facts, factsText, db).map((p) => p.code)).toEqual(["round"]);
  });

  it("asks for the right number of bullets", () => {
    expect(checkReview(parseReview("【诊断】\n【教训】\n1. a\n2. b\n3. c"), facts, factsText, db).map((p) => p.message))
      .toEqual(["【诊断】要 2–4 条，现在 0 条", "【教训】要 1–2 条，现在 3 条"]);
  });
});

function sse(text: string): Response {
  const body = [{ choices: [{ delta: { content: text } }] }, "[DONE]"].map((e) => `data: ${typeof e === "string" ? e : JSON.stringify(e)}\n\n`).join("");
  return new Response(body, { status: 200 });
}

describe("writeReview", () => {
  const config = { baseUrl: "https://llm.example", apiKey: "k", model: "m", thinking: false };

  it("rewrites once when the facts do not bear the review out, and shows the better one", async () => {
    const answers = ["【诊断】\n- [3-2] 对手 5 抢牌\n【教训】\n1. 早点升级", good];
    const sent: unknown[] = [];
    const f = (async (_url: string, init: RequestInit) => {
      sent.push(JSON.parse(String(init.body)));
      return sse(answers.shift()!);
    }) as unknown as typeof fetch;
    const streamed: string[] = [];
    const out = await writeReview({ config, facts, factsText, db, fetch: f, onText: (stage) => streamed.push(stage) });
    expect(out.first.problems.length).toBeGreaterThan(0);
    expect(out.shown).toBe(out.rewrite);
    expect(out.shown.problems).toEqual([]);
    expect(sent).toHaveLength(2);
    expect(JSON.stringify(sent[1])).toContain("这局没有 3-2 这个回合");
    expect(streamed).toContain("rewrite");
  });

  it("asks once when the first review holds", async () => {
    let calls = 0;
    const f = (async () => {
      calls++;
      return sse(good);
    }) as unknown as typeof fetch;
    const out = await writeReview({ config, facts, factsText, db, fetch: f });
    expect(calls).toBe(1);
    expect(out.rewrite).toBeNull();
    expect(out.shown.notes.lessons).toHaveLength(1);
  });
});

describe("askReview", () => {
  const config = { baseUrl: "https://llm.example", apiKey: "k", model: "m", thinking: false };

  it("asks with the game, earlier questions as turns, and rewrites once what the given text does not bear out", async () => {
    const answers = ["[3-2] 金克丝被抢了", "记录里没有 3-2；[4-2] **对手 1** 拿了 3 张阿狸"];
    const sent: { messages: { role: string; content: string }[] }[] = [];
    const f = (async (_url: string, init: RequestInit) => {
      sent.push(JSON.parse(String(init.body)));
      return sse(answers.shift()!);
    }) as unknown as typeof fetch;
    const out = await askReview({
      config, facts, given: factsText, db, fetch: f, question: "4-2 该转吗？",
      history: [{ question: "为什么第 6？", answer: "[4-1] 没升级" }],
    });
    expect(sent[0]!.messages.map((m) => m.role)).toEqual(["system", "user", "assistant", "user"]);
    expect(sent[0]!.messages[1]!.content).toContain("为什么第 6？");
    expect(sent[0]!.messages[3]!.content).toBe("4-2 该转吗？");
    expect(out.text).toBe("记录里没有 3-2；[4-2] 对手 1 拿了 3 张阿狸");
    expect(out.problems).toEqual([]);
    expect(out.runs).toHaveLength(2);
  });
});

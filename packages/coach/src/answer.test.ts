import type { GameDatabase } from "@tft-master/data";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { answer, CoachTimeoutError, DEADLINES, deadlinesFor } from "./answer.ts";
import { buildKnowledge } from "./knowledge.ts";

const stats = { life: 1, armor: 1, spellBlock: 1, attack: 1, attackSpeed: 1, attackRange: 1, magic: 1, startMagic: 1 };
const db: GameDatabase = {
  version: { version: "1", season: "2099.S99", time: "t" },
  units: [{
    id: "DA_Bee99", chessId: "1", name: "蜜蜂", image: "", cost: 1, inShop: true, traitIds: [], role: "物理射手", stats,
    skill: { name: "", description: "" },
  }],
  traits: [],
  items: [
    { id: "DA_Sword", tencentId: "1", name: "长剑", type: "1", description: "", image: "", recipe: [] },
    { id: "DA_Edge", tencentId: "2", name: "利刃", type: "2", description: "", image: "", recipe: ["DA_Sword", "DA_Sword"] },
  ],
  augments: [],
};
const knowledge = buildKnowledge(db, [], null);
const full = { board: { units: [{ unitId: "DA_Bee99", star: 2, items: ["DA_Edge", "DA_Edge", "DA_Edge"] }] }, bench: [] };

function scripted(...answers: string[]) {
  const bodies: unknown[] = [];
  const f = (async (_url: string, init: RequestInit) => {
    bodies.push(JSON.parse(String(init.body)));
    const text = answers.shift()!;
    return new Response(`data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\ndata: [DONE]\n\n`);
  }) as unknown as typeof fetch;
  return { f, bodies };
}

const config = { baseUrl: "https://x", apiKey: "k", model: "m", thinking: true };

describe("answer", () => {
  it("sends the system prompt, then the slice and the situation, and checks the answer", async () => {
    const { f, bodies } = scripted("【指令】卖蜜蜂\n【理由】\n1. 太弱 [假设]");
    const result = await answer({ config, knowledge, db, situation: "场上：蜜蜂2★", holdings: full, fetch: f });
    const messages = (bodies[0] as { messages: { role: string; content: string }[] }).messages;
    expect(messages.map((m) => m.role)).toEqual(["system", "user"]);
    expect(messages[1]!.content).toContain("| 蜜蜂 |");
    expect(messages[1]!.content.endsWith("场上：蜜蜂2★")).toBe(true);
    expect(result.rewrite).toBeNull();
    expect(result.shown.parsed.directive).toBe("卖蜜蜂");
    expect(result.shown.format.ok).toBe(true);
    expect(result.shown.check.actions).toEqual([{ kind: "sell", unitId: "DA_Bee99" }]);
  });

  it("flags a first answer the engine rejects, then shows the rewrite that passes", async () => {
    const { f, bodies } = scripted("【指令】利刃给蜜蜂\n【理由】\n1. 输出", "【指令】利刃留着\n【理由】\n1. 蜜蜂已满装");
    const firsts: boolean[] = [];
    const stages = new Set<string>();
    const result = await answer({
      config, knowledge, db, situation: "场上：蜜蜂2★", holdings: full, fetch: f,
      onFirst: (run, willRewrite) => firsts.push(willRewrite && run.check.problems.length > 0),
      onText: (stage) => stages.add(stage),
    });
    expect(firsts).toEqual([true]);
    expect([...stages]).toEqual(["first", "rewrite"]);
    expect(result.first.check.problems.map((p) => p.code)).toEqual(["itemSlotsFull"]);
    expect(result.shown).toBe(result.rewrite);
    const retry = (bodies[1] as { messages: { role: string; content: string }[] }).messages;
    expect(retry.map((m) => m.role)).toEqual(["system", "user", "assistant", "user"]);
    expect(retry[3]!.content).toContain("蜜蜂已有 3 件装备");
  });

  it("keeps the first answer when the rewrite still fails", async () => {
    const { f } = scripted("【指令】利刃给蜜蜂\n【理由】\n1. a", "【指令】还是利刃给蜜蜂\n【理由】\n1. b");
    const result = await answer({ config, knowledge, db, situation: "s", holdings: full, fetch: f });
    expect(result.shown).toBe(result.first);
    expect(result.rewrite?.check.problems).toHaveLength(1);
  });
});

// A provider whose answers arrive when the test says so.
function manual() {
  const calls: { thinking: boolean; aborted: () => boolean; send: (text: string) => void; end: () => void; fail: (error: Error) => void }[] = [];
  const f = (async (_url: string, init: RequestInit) => {
    let stream!: ReadableStreamDefaultController<Uint8Array>;
    const body = new ReadableStream<Uint8Array>({ start: (c) => void (stream = c) });
    const signal = init.signal!;
    signal.addEventListener("abort", () => stream.error(signal.reason));
    const encode = (s: string) => new TextEncoder().encode(s);
    calls.push({
      thinking: !("thinking" in JSON.parse(String(init.body))),
      aborted: () => signal.aborted,
      send: (text) => stream.enqueue(encode(`data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\n`)),
      end: () => stream.enqueue(encode("data: [DONE]\n\n")),
      fail: (error) => stream.error(error),
    });
    return new Response(body);
  }) as unknown as typeof fetch;
  return { f, calls };
}

describe("answer deadlines", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  const GOOD = "【指令】存钱\n【理由】\n1. 利息";
  const BAD = "【指令】利刃给蜜蜂\n【理由】\n1. 输出";
  const { quickAfterMs, giveUpAfterMs } = DEADLINES;

  function start(over: Partial<Parameters<typeof answer>[0]> = {}) {
    const { f, calls } = manual();
    const texts: string[] = [];
    const promise = answer({
      config, knowledge, db, situation: "s", holdings: full, fetch: f, deadlines: DEADLINES,
      onText: (_stage, text) => texts.push(text), ...over,
    });
    promise.catch(() => undefined); // asserted below; never an unhandled rejection
    return { promise, calls, texts };
  }

  // Thinking answers within 14 s nine times out of ten; a quick answer takes up to 4 s.
  it.each([[22, 9], [32, 15], [52, 27]])("leaves time to act in a planning phase of %i s", (seconds, toAct) => {
    const d = deadlinesFor(seconds * 1000);
    expect(seconds - d.quickAfterMs / 1000 - 4).toBeGreaterThanOrEqual(toAct);
    expect(d.giveUpAfterMs).toBe(seconds * 1000);
  });

  it("leaves a thinking answer that starts in time alone", async () => {
    const { promise, calls } = start();
    await vi.advanceTimersByTimeAsync(quickAfterMs - 1);
    calls[0]!.send(GOOD);
    await vi.advanceTimersByTimeAsync(5000);
    calls[0]!.end();
    expect(await promise).toMatchObject({ quick: false, shown: { parsed: { directive: "存钱" } } });
    expect(calls).toHaveLength(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("asks again without thinking when nothing has come by the deadline, and drops the slow one", async () => {
    const { promise, calls } = start();
    await vi.advanceTimersByTimeAsync(quickAfterMs);
    expect(calls.map((c) => c.thinking)).toEqual([true, false]);
    expect(calls[0]!.aborted()).toBe(false);
    calls[1]!.send(GOOD);
    await vi.advanceTimersByTimeAsync(0);
    expect(calls[0]!.aborted()).toBe(true);
    calls[1]!.end();
    expect(await promise).toMatchObject({ quick: true, shown: { parsed: { directive: "存钱" } } });
  });

  it("keeps the thinking answer if it still starts first, and never mixes the two", async () => {
    const { promise, calls, texts } = start();
    await vi.advanceTimersByTimeAsync(quickAfterMs);
    calls[0]!.send(GOOD);
    await vi.advanceTimersByTimeAsync(0);
    expect(calls[1]!.aborted()).toBe(true);
    calls[0]!.end();
    expect(await promise).toMatchObject({ quick: false });
    expect(texts).toEqual([GOOD]);
  });

  it("survives either request failing while the other runs", async () => {
    const quickFails = start();
    await vi.advanceTimersByTimeAsync(quickAfterMs);
    quickFails.calls[1]!.fail(new Error("no such option"));
    await vi.advanceTimersByTimeAsync(1000);
    quickFails.calls[0]!.send(GOOD);
    quickFails.calls[0]!.end();
    expect(await quickFails.promise).toMatchObject({ quick: false });

    const slowFails = start();
    await vi.advanceTimersByTimeAsync(quickAfterMs);
    slowFails.calls[0]!.fail(new Error("reset"));
    await vi.advanceTimersByTimeAsync(0);
    slowFails.calls[1]!.send(GOOD);
    slowFails.calls[1]!.end();
    expect(await slowFails.promise).toMatchObject({ quick: true });
  });

  it("reports an error before the deadline at once, without a second request", async () => {
    const { promise, calls } = start();
    await vi.advanceTimersByTimeAsync(1000);
    calls[0]!.fail(new Error("reset"));
    await expect(promise).rejects.toThrow("reset");
    await vi.advanceTimersByTimeAsync(giveUpAfterMs);
    expect(calls).toHaveLength(1);
  });

  it("gives up on everything at the final deadline, also mid-answer", async () => {
    const silent = start();
    await vi.advanceTimersByTimeAsync(giveUpAfterMs);
    await expect(silent.promise).rejects.toBeInstanceOf(CoachTimeoutError);
    expect(silent.calls.map((c) => c.aborted())).toEqual([true, true]);

    const stalled = start();
    await vi.advanceTimersByTimeAsync(1000);
    stalled.calls[0]!.send("【指令】存");
    await vi.advanceTimersByTimeAsync(giveUpAfterMs);
    await expect(stalled.promise).rejects.toBeInstanceOf(CoachTimeoutError);
    expect(stalled.calls).toHaveLength(1);
  });

  it("sends only one request when thinking is off", async () => {
    const { promise, calls } = start({ config: { ...config, thinking: false } });
    await vi.advanceTimersByTimeAsync(quickAfterMs + 1000);
    expect(calls.map((c) => c.thinking)).toEqual([false]);
    calls[0]!.send(GOOD);
    calls[0]!.end();
    expect(await promise).toMatchObject({ quick: false });
  });

  it("still checks a quick answer and rewrites it without thinking", async () => {
    const { promise, calls } = start();
    await vi.advanceTimersByTimeAsync(quickAfterMs);
    calls[1]!.send(BAD);
    calls[1]!.end();
    await vi.advanceTimersByTimeAsync(0);
    expect(calls[2]!.thinking).toBe(false);
    calls[2]!.send(GOOD);
    calls[2]!.end();
    const result = await promise;
    expect(result.quick).toBe(true);
    expect(result.shown).toBe(result.rewrite);
  });

  it.each(["fails", "times out"])("keeps the flagged first answer when the rewrite %s", async (how) => {
    const { promise, calls } = start();
    await vi.advanceTimersByTimeAsync(0);
    calls[0]!.send(BAD);
    calls[0]!.end();
    await vi.advanceTimersByTimeAsync(0);
    if (how === "fails") calls[1]!.fail(new Error("reset"));
    else await vi.advanceTimersByTimeAsync(giveUpAfterMs);
    const result = await promise;
    expect(result.rewrite).toBeNull();
    expect(result.shown).toBe(result.first);
    expect(result.shown.check.problems).toHaveLength(1);
  });

  it("stops both requests when the caller cancels, without calling it a timeout", async () => {
    const controller = new AbortController();
    const { promise, calls } = start({ signal: controller.signal });
    await vi.advanceTimersByTimeAsync(quickAfterMs);
    controller.abort(new Error("newer question"));
    await expect(promise).rejects.toThrow("newer question");
    expect(calls.map((c) => c.aborted())).toEqual([true, true]);
    expect(vi.getTimerCount()).toBe(0);
  });

  // S29: the thinking model sometimes spends its whole answer thinking.
  it("asks at once without thinking when thinking ends with no answer", async () => {
    const { promise, calls } = start();
    await vi.advanceTimersByTimeAsync(1000);
    calls[0]!.end();
    await vi.advanceTimersByTimeAsync(0);
    expect(calls.map((c) => c.thinking)).toEqual([true, false]);
    calls[1]!.send(GOOD);
    calls[1]!.end();
    expect(await promise).toMatchObject({ quick: true, shown: { parsed: { directive: "存钱" } } });
    expect(vi.getTimerCount()).toBe(0);
  });

  it("treats an empty answer as an error once nothing else can answer", async () => {
    const { promise, calls } = start();
    await vi.advanceTimersByTimeAsync(0);
    calls[0]!.end();
    await vi.advanceTimersByTimeAsync(0);
    calls[1]!.end();
    await expect(promise).rejects.toThrow("没有给出回答");
    expect(calls).toHaveLength(2);

    const late = start();
    await vi.advanceTimersByTimeAsync(quickAfterMs);
    late.calls[1]!.fail(new Error("reset"));
    await vi.advanceTimersByTimeAsync(0);
    late.calls[0]!.end();
    await expect(late.promise).rejects.toThrow("没有给出回答");
    expect(late.calls).toHaveLength(2);
  });
});

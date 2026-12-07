import { AUTO_QUESTION, type CoachView, type LlmSettingsView, type ServerMessage } from "@tft-master/core";
import type { GameDatabase } from "@tft-master/data";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { Coach } from "./coach.ts";
import { SettingsStore, type KeyCipher } from "./llm-settings.ts";
import { Session } from "./session.ts";

const stats = { life: 1, armor: 1, spellBlock: 1, attack: 1, attackSpeed: 1, attackRange: 1, magic: 1, startMagic: 1 };
const db: GameDatabase = {
  version: { version: "1", season: "2099.S99", time: "t" },
  units: [{
    id: "DA_Bee99", chessId: "1", name: "蜜蜂", image: "", cost: 1, inShop: true, traitIds: [], role: "物理射手", stats,
    skill: { name: "", description: "" },
  }],
  traits: [],
  items: [
    { id: "DA_Sword", tencentId: "1", name: "长剑", image: "", type: "1", description: "", recipe: [] },
    { id: "DA_Edge", tencentId: "2", name: "利刃", image: "", type: "2", description: "", recipe: ["DA_Sword", "DA_Sword"] },
  ],
  augments: [],
};

// Reversible stand-in for safeStorage.
const cipher: KeyCipher = {
  available: () => true,
  encrypt: (s) => Buffer.from([...s].reverse().join("")),
  decrypt: (b) => [...b.toString()].reverse().join(""),
};

let dirs: string[] = [];
afterEach(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
  dirs = [];
});
const tempDir = () => {
  const d = mkdtempSync(join(tmpdir(), "tftm-coach-"));
  dirs.push(d);
  return d;
};

function llm(...answers: string[]) {
  const asked: string[] = [];
  const f = (async (_url: string, init: RequestInit) => {
    const messages = JSON.parse(String(init.body)).messages as { content: string }[];
    asked.push(messages.at(-1)!.content);
    const text = answers.shift() ?? "【指令】稳住\n【理由】\n1. 默认";
    return new Response(`data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\ndata: [DONE]\n\n`);
  }) as unknown as typeof fetch;
  return { f, asked };
}

function setup(opts: { answers?: string[]; autoAskAllowed?: boolean; env?: string } = {}) {
  const dir = tempDir();
  let envFile: string | null = null;
  if (opts.env !== undefined) {
    envFile = join(dir, "llm.env");
    writeFileSync(envFile, opts.env);
  }
  const session = new Session({ now: () => 0 });
  const { f, asked } = llm(...(opts.answers ?? []));
  const coach = new Coach({
    session,
    store: new SettingsStore(dir, cipher, envFile),
    autoAskAllowed: opts.autoAskAllowed ?? true,
    fetch: f,
    formatTime: () => "00:00:00",
  });
  coach.setData(db, []);
  const local: ServerMessage[] = [];
  const remote: ServerMessage[] = [];
  session.subscribe((m) => local.push(m), { local: true });
  session.subscribe((m) => remote.push(m));
  return { dir, session, coach, asked, local, remote };
}

const lastCoach = (messages: ServerMessage[]): CoachView | null | undefined =>
  messages.findLast((m) => m.type === "coach")?.coach;
const lastSettings = (messages: ServerMessage[]): LlmSettingsView | undefined =>
  messages.findLast((m) => m.type === "settings")?.llm;
const settle = () => new Promise((r) => setTimeout(r, 20));
const ENV = "TFTM_LLM_BASE_URL=https://llm.example\nTFTM_LLM_MODEL=flash\nTFTM_LLM_API_KEY=dev-key\n";
const planning = (session: Session, round: number) => {
  session.apply({ type: "phase", at: round * 1000, phase: "planning" });
  session.apply({
    type: "fileBoard", at: round * 1000 + 1, health: 100, standing: 1,
    board: [{ unitId: "DA_Bee99", star: 2, items: ["DA_Edge", "DA_Edge", "DA_Edge"] }],
  });
};

describe("Coach settings", () => {
  it("is unconfigured without a key, and only the desktop window may edit", () => {
    const { local, remote } = setup();
    expect(lastSettings(local)).toMatchObject({ configured: false, editable: true, keySource: null, thinking: true });
    expect(lastSettings(remote)).toMatchObject({ editable: false });
  });

  it("falls back to the developer env file", () => {
    const { local } = setup({ env: ENV });
    expect(lastSettings(local)).toMatchObject({ configured: true, keySource: "env", baseUrl: "https://llm.example", model: "flash" });
  });

  it("saves the key encrypted, never sends it to pages, and ignores settings from the LAN", () => {
    const { dir, coach, local, remote } = setup();
    const settings = { type: "setLlm" as const, baseUrl: "https://a.example", model: "m", thinking: false, autoAsk: false };
    coach.handle({ ...settings, apiKey: "sk-remote" }, { local: false });
    expect(lastSettings(local)).toMatchObject({ configured: false });

    coach.handle({ ...settings, apiKey: "sk-secret" }, { local: true });
    expect(lastSettings(local)).toMatchObject({ configured: true, keySource: "stored", baseUrl: "https://a.example", thinking: false });
    expect(readFileSync(join(dir, "llm-key.bin"), "utf8")).not.toContain("sk-secret");
    expect(JSON.stringify([...local, ...remote])).not.toContain("sk-secret");
    expect(new SettingsStore(dir, cipher, null).load().apiKey).toBe("sk-secret");
  });
});

describe("Coach answers", () => {
  it("asks once per planning phase and streams the answer to every page", async () => {
    const { session, asked, local, remote } = setup({ env: ENV, answers: ["【指令】升级\n【理由】\n1. 经济好"] });
    planning(session, 1);
    session.apply({ type: "purchase", at: 1500, unitId: "DA_Bee99" }); // same round: no second question
    await settle();
    expect(asked).toHaveLength(1);
    expect(asked[0]).toContain(`## 用户的问题\n\n${AUTO_QUESTION}`);
    expect(lastCoach(remote)).toMatchObject({ status: "done", directive: "升级", reasons: ["1. 经济好"], problems: [] });
    expect(lastCoach(local)).toEqual(lastCoach(remote));
  });

  it("asks nothing automatically during a replay, but answers follow-ups", async () => {
    const { session, coach, asked, local } = setup({ env: ENV, autoAskAllowed: false });
    planning(session, 1);
    await settle();
    expect(asked).toHaveLength(0);
    await coach.ask("卖谁？");
    expect(asked).toHaveLength(1);
    expect(lastCoach(local)).toMatchObject({ question: "卖谁？", status: "done" });
  });

  it("flags an answer the engine rejects at once, then shows the passing rewrite", async () => {
    const { session, coach, asked, local } = setup({
      env: ENV,
      autoAskAllowed: false,
      answers: ["【指令】利刃给蜜蜂\n【理由】\n1. 输出", "【指令】利刃先留着\n【理由】\n1. 蜜蜂满装"],
    });
    planning(session, 1);
    await coach.ask("装备给谁？");
    const views = local.flatMap((m) => (m.type === "coach" && m.coach ? [m.coach] : []));
    const flagged = views.find((v) => v.status === "rewriting");
    expect(flagged).toMatchObject({ directive: "利刃给蜜蜂", problems: [{ code: "itemSlotsFull" }] });
    expect(asked[1]).toContain("蜜蜂已有 3 件装备");
    expect(views.at(-1)).toMatchObject({ status: "done", directive: "利刃先留着", rewritten: true, problems: [] });
  });

  it("drops an older question's answer when a newer one is asked", async () => {
    const { coach, local } = setup({ env: ENV, autoAskAllowed: false });
    const first = coach.ask("第一问");
    const second = coach.ask("第二问");
    await Promise.all([first, second]);
    const done = local.flatMap((m) => (m.type === "coach" && m.coach?.status === "done" ? [m.coach.question] : []));
    expect(done).toEqual(["第二问"]);
  });

  it("reports provider errors on the card", async () => {
    const session = new Session({ now: () => 0 });
    const dir = tempDir();
    writeFileSync(join(dir, "llm.env"), ENV);
    const coach = new Coach({
      session,
      store: new SettingsStore(dir, null, join(dir, "llm.env")),
      autoAskAllowed: false,
      fetch: (async () => new Response("quota", { status: 402 })) as unknown as typeof fetch,
    });
    coach.setData(db, []);
    const got: ServerMessage[] = [];
    session.subscribe((m) => got.push(m));
    await coach.ask("问");
    expect(lastCoach(got)).toMatchObject({ status: "error", error: "HTTP 402: quota" });
  });

  // A provider that never answers, except without thinking when `quick` is given.
  async function slow(quick: string | null) {
    const session = new Session({ now: () => 0 });
    const dir = tempDir();
    writeFileSync(join(dir, "llm.env"), ENV);
    const coach = new Coach({
      session,
      store: new SettingsStore(dir, null, join(dir, "llm.env")),
      autoAskAllowed: false,
      deadlines: { quickAfterMs: 10, giveUpAfterMs: 60 },
      fetch: ((_url: string, init: RequestInit) =>
        quick !== null && "thinking" in JSON.parse(String(init.body))
          ? Promise.resolve(new Response(`data: ${JSON.stringify({ choices: [{ delta: { content: quick } }] })}\n\ndata: [DONE]\n\n`))
          : new Promise((_, reject) => init.signal!.addEventListener("abort", () => reject(init.signal!.reason as Error)))
      ) as unknown as typeof fetch,
    });
    coach.setData(db, []);
    const got: ServerMessage[] = [];
    session.subscribe((m) => got.push(m));
    await coach.ask("问");
    return lastCoach(got);
  }

  it("shows a quick answer when thinking is slow", async () => {
    expect(await slow("【指令】存钱\n【理由】\n1. 利息")).toMatchObject({ status: "done", directive: "存钱", quick: true });
  });

  it("says so when no answer comes in time", async () => {
    expect(await slow(null)).toMatchObject({ status: "error", error: "0.06 秒内没有答完", quick: false });
  });
});

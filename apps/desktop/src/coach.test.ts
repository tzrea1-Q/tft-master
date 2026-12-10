import { AUTO_QUESTION, type CoachView, type LlmSettingsView, type ServerMessage } from "@tft-master/core";
import { parseGuide, seasonConfig, type GameDatabase } from "@tft-master/data";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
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
/** The fight of one round: the game file gives the board the player took into it. */
const fight = (session: Session, at: number, health = 100) => {
  session.apply({ type: "phaseEnd", at, phase: "planning" });
  session.apply({
    type: "fileBoard", at: at + 1, health, standing: 1,
    board: [{ unitId: "DA_Bee99", star: 2, items: ["DA_Edge", "DA_Edge", "DA_Edge"] }],
  });
};
const planning = (session: Session, at: number) => session.apply({ type: "phaseEnd", at, phase: "combat" });
/** A game up to the second planning phase, 1-3. */
const start = (session: Session, health = 100) => {
  session.apply({ type: "phaseEnd", at: 0, phase: "draft" });
  fight(session, 1000, health);
  planning(session, 2000);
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
  it("asks about a planning phase during the combat before, and shows the answer to every page when it starts", async () => {
    const { session, asked, local, remote } = setup({ env: ENV, answers: ["【指令】升级\n【理由】\n1. 经济好"] });
    session.apply({ type: "phaseEnd", at: 0, phase: "draft" });
    await settle();
    expect(asked).toHaveLength(0); // 1-2 has no board yet.
    fight(session, 1000);
    await settle();
    expect(asked).toHaveLength(1);
    expect(lastCoach(remote)).toBeUndefined();

    planning(session, 2000);
    await settle();
    session.apply({ type: "purchase", at: 2500, unitId: "DA_Bee99" }); // same round: no second question
    await settle();
    expect(asked).toHaveLength(1);
    expect(asked[0]).toContain("- 回合：1-3（备战阶段）");
    expect(lastCoach(remote)).toMatchObject({ id: 1, label: "1-3" });
    expect(asked[0]).toContain("场上弈子（来自对局文件，00:00:00 进入战斗时）：蜜蜂2★");
    expect(asked[0]).toContain(`## 用户的问题\n\n${AUTO_QUESTION}`);
    expect(lastCoach(remote)).toMatchObject({ status: "done", directive: "升级", reasons: ["1. 经济好"], problems: [] });
    expect(lastCoach(local)).toEqual(lastCoach(remote));
  });

  it("prepares the answer from the gold seen in combat, and keeps it when income changes that", async () => {
    const { session, coach, asked, local } = setup({ env: ENV, answers: ["【指令】升级\n【理由】\n1. a"] });
    const look = (gold: number) => session.apply({
      type: "screen", at: 0, gold, level: 3, xp: null, shop: [{ kind: "unit", unitId: "DA_Bee99" }],
    });
    session.apply({ type: "phaseEnd", at: 0, phase: "draft" });
    look(7);
    fight(session, 1000);
    await settle();
    expect(asked[0]).toContain("- 金币：7（屏幕识别，备战开始前，还会加上回合收入）");
    expect(asked[0]).not.toContain("## 商店");

    planning(session, 2000);
    look(12);
    await settle();
    expect(asked).toHaveLength(1);
    expect(lastCoach(local)).toMatchObject({ directive: "升级", label: "1-3" });

    await coach.ask("买谁？");
    expect(asked[1]).toContain("- 金币：12（屏幕识别）");
    expect(asked[1]).toContain("## 商店（屏幕识别）\n\n1. 蜜蜂");
  });

  it("asks again when the player bought something during the combat", async () => {
    const { session, asked, local } = setup({ env: ENV, answers: ["【指令】旧\n【理由】\n1. a", "【指令】新\n【理由】\n1. b"] });
    session.apply({ type: "phaseEnd", at: 0, phase: "draft" });
    fight(session, 1000);
    await settle();
    session.apply({ type: "purchase", at: 1500, unitId: "DA_Bee99" });
    planning(session, 2000);
    await settle();
    expect(asked).toHaveLength(2);
    const seen = local.flatMap((m) => (m.type === "coach" && m.coach?.directive ? [m.coach.directive] : []));
    expect(new Set(seen)).toEqual(new Set(["新"]));
  });

  it("keeps a follow-up asked in combat apart from the answer being prepared", async () => {
    const { session, coach, asked, local } = setup({ env: ENV, answers: ["【指令】下回合\n【理由】\n1. a", "【指令】追问\n【理由】\n1. b"] });
    session.apply({ type: "phaseEnd", at: 0, phase: "draft" });
    fight(session, 1000);
    await settle();
    await coach.ask("卖谁？");
    expect(lastCoach(local)).toMatchObject({ directive: "追问", label: "1-2" });
    planning(session, 2000);
    await settle();
    expect(asked).toHaveLength(2);
    expect(lastCoach(local)).toMatchObject({ directive: "下回合", label: "1-3", status: "done" });
  });

  it("asks again at the start of planning if preparing the answer failed", async () => {
    const dir = tempDir();
    writeFileSync(join(dir, "llm.env"), ENV);
    const session = new Session({ now: () => 0 });
    let calls = 0;
    const coach = new Coach({
      session, store: new SettingsStore(dir, null, join(dir, "llm.env")), autoAskAllowed: true,
      fetch: (async () => (++calls === 1 ? new Response("busy", { status: 503 })
        : new Response(`data: ${JSON.stringify({ choices: [{ delta: { content: "【指令】好\n【理由】\n1. a" } }] })}\n\ndata: [DONE]\n\n`))) as unknown as typeof fetch,
    });
    coach.setData(db, []);
    const got: ServerMessage[] = [];
    session.subscribe((m) => got.push(m));
    session.apply({ type: "phaseEnd", at: 0, phase: "draft" });
    fight(session, 1000);
    await settle();
    expect(lastCoach(got)).toBeUndefined(); // an error nobody is waiting for
    planning(session, 2000);
    await settle();
    expect(lastCoach(got)).toMatchObject({ status: "done", directive: "好" });
  });

  it("asks once when the log catches up on several rounds at once", async () => {
    const { session, asked } = setup({ env: ENV });
    start(session);
    for (let at = 3000; at < 8000; at += 2000) {
      fight(session, at);
      planning(session, at + 1000);
    }
    await settle();
    expect(asked).toHaveLength(1);
    expect(asked[0]).toContain("- 回合：2-2（备战阶段）");
  });

  it("prepares the answer for the round to come", async () => {
    const { session, asked } = setup({ env: ENV });
    start(session);
    await settle();
    fight(session, 3000);
    await settle();
    expect(asked[0]).toContain("重点：开局留牌");
    expect(asked[1]).toContain("- 回合：1-4（备战阶段）");
    planning(session, 4000);
    fight(session, 5000);
    await settle();
    expect(asked.at(-1)).toContain("重点：选海克斯");
  });

  it("passes on another route only in a round for changing", async () => {
    const answers = Array.from({ length: 2 }, () => "【指令】换阵\n【理由】\n1. 更强\n【换路线】攻略#7");
    const { session, coach, local } = setup({ env: ENV, autoAskAllowed: false, answers });
    const lineups = ["7", "8"].map((id) => parseGuide({ id, name: `阵${id}`, units: [{ unit: "DA_Bee99", carry: true }] }, db));
    session.setData(db, { id: "builtin", name: "自带攻略库", kind: "builtin" as const, lineups, own: false, problems: [] }, seasonConfig("2026.S19"));
    start(session);
    const playTo = (label: string) => {
      for (let at = 10_000; session.view().round!.label !== label; at += 1000) {
        if (session.view().round!.phase === "draft") session.apply({ type: "phaseEnd", at, phase: "draft" });
        else {
          fight(session, at);
          planning(session, at + 500);
        }
      }
    };
    playTo("3-1");
    expect(session.record().advice.plan.lineupId).toBe("8");
    await coach.ask(AUTO_QUESTION);
    expect(lastCoach(local)).toMatchObject({ directive: "换阵", reasons: ["1. 更强"], route: null });
    playTo("3-2");
    await coach.ask(AUTO_QUESTION);
    expect(lastCoach(local)!.route).toEqual({ lineupId: "7", name: "阵7" });
  });

  it("takes the answer off the page when the game is over", async () => {
    const { session, asked, local } = setup({ env: ENV, answers: ["【指令】升级\n【理由】\n1. 经济好"] });
    session.apply({ type: "phaseEnd", at: 0, phase: "draft" });
    fight(session, 1000);
    planning(session, 2000);
    await settle();
    expect(lastCoach(local)).toMatchObject({ status: "done" });
    session.apply({ type: "gameEnd", at: 3000 });
    await settle();
    expect(lastCoach(local)).toBeNull();
    expect(asked).toHaveLength(1);
  });

  it("stops asking once the player is out", async () => {
    const { session, asked } = setup({ env: ENV });
    start(session, -4);
    await settle();
    expect(asked).toHaveLength(0);
  });

  it("asks nothing automatically during a replay, but answers follow-ups", async () => {
    const { session, coach, asked, local } = setup({ env: ENV, autoAskAllowed: false });
    start(session);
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
    start(session);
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

  // Round 1-3 is planned in 18 s. Thinking gets 40% of what is left of it.
  it.each([
    ["at its start", 2000, 7200],
    ["halfway", 8000, 4800 ],
    ["too late to act", 14_000, 12_800],
  ])("gives thinking less time in a short planning phase, asked %s", async (_when, now, quickAfter) => {
    vi.useFakeTimers();
    try {
      const session = new Session({ now: () => now });
      const dir = tempDir();
      writeFileSync(join(dir, "llm.env"), ENV);
      let requests = 0;
      const coach = new Coach({
        session,
        store: new SettingsStore(dir, null, join(dir, "llm.env")),
        autoAskAllowed: false,
        now: () => now,
        fetch: (() => {
          requests++;
          return new Promise(() => undefined);
        }) as unknown as typeof fetch,
      });
      coach.setData(db, []);
      start(session);
      void coach.ask("问");
      await vi.advanceTimersByTimeAsync(quickAfter - 1);
      expect(requests).toBe(1);
      await vi.advanceTimersByTimeAsync(1);
      expect(requests).toBe(2);
      coach.stop();
    } finally {
      vi.useRealTimers();
    }
  });

  it("shows a quick answer when thinking is slow", async () => {
    expect(await slow("【指令】存钱\n【理由】\n1. 利息")).toMatchObject({ status: "done", directive: "存钱", quick: true });
  });

  it("says so when no answer comes in time", async () => {
    expect(await slow(null)).toMatchObject({ status: "error", error: "0.06 秒内没有答完", quick: false });
  });
});

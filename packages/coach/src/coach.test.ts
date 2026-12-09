import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { AUTO_QUESTION, NO_ADVICE, type PlanView } from "@tft-master/core";
import { normalize, parseTencentJs, type GameDatabase } from "@tft-master/data";
import { describe, expect, it } from "vitest";
import { checkFormat, parseAdvice } from "./advice.ts";
import { checkAdvice, mustRewrite } from "./check.ts";
import { taskOf } from "./focus.ts";
import { renderSituation } from "./situation.ts";

const db = {
  version: { version: "", season: "", time: "" },
  traits: [],
  units: ["甲", "乙"].map((name, index) => ({
    id: index === 0 ? "a" : "b", name, chessId: "", image: "", cost: 1, inShop: true,
    traitIds: [], role: "",
    stats: { life: 0, armor: 0, spellBlock: 0, attack: 0, attackSpeed: 0, attackRange: 0, magic: 0, startMagic: 0 },
    skill: { name: "", description: "" },
  })),
  items: [{ id: "item", tencentId: "", type: "", name: "木剑", description: "<b>攻击</b><br />提高", image: "", recipe: ["wood", "iron"] }],
  augments: [],
} satisfies GameDatabase;

it("parses wrapped headings, standalone directives and citation prefixes", () => {
  const text = "**【指令】**　\n上甲\n**【理由】**\n　甲在场 [假设\n【展开】卖甲";
  expect(parseAdvice(text)).toEqual({ directive: "上甲", reasons: ["甲在场 [假设"], expand: "卖甲", changeTo: null });
  const change = { directive: "上甲", reasons: ["1. 强"], changeTo: "12" };
  expect(parseAdvice("【指令】上甲\n【理由】\n1. 强\n【换路线】[攻略#12]")).toEqual({ ...change, expand: null });
  expect(parseAdvice("【指令】上甲\n【理由】\n1. 强\n【展开】细节\n**【换路线】**攻略#12：更强")).toEqual({ ...change, expand: "细节" });
  expect(checkFormat(text)).toMatchObject({ ok: true, directiveLength: 2, reasons: 1, citations: 1 });
  expect(checkFormat("【指令】　\n【理由】理由").ok).toBe(false);
});

it("renders the board, sources and item options", () => {
  const text = renderSituation({
    label: "2-1", phase: "planning",
    board: { units: [{ unitId: "a", star: 2, items: ["item"] }], source: "file", at: 0 },
    health: 100, standing: 1, gold: { value: 0, source: "screen" }, level: null,
    bench: [{ key: "b", unitId: "b", star: 1, status: "inferred" }],
    history: [], purchases: [], advice: NO_ADVICE,
    options: { kind: "item", ids: ["item"] }, question: "给谁？",
  }, db, { formatTime: () => "01:02:03" });
  expect(text).toContain("- 场上弈子（来自对局文件，01:02:03 进入战斗时）：甲2★[木剑]");
  expect(text).toContain("- 金币：0（屏幕识别）");
  expect(text).toContain("- 备战席：乙1★（推断）");
  expect(text).toContain("- **木剑** [DB-装备]：攻击 提高（合成：wood + iron）");
});

it("renders what is on the screen", () => {
  const input = {
    label: "2-1", phase: "planning", board: null, health: 100, standing: 1,
    gold: { value: 34, source: "screen" }, level: { value: 6, source: "screen" }, xp: { have: 12, need: 36 },
    shop: [{ kind: "unit", unitId: "a" }, { kind: "empty" }, { kind: "other" }],
    bench: [], history: [], purchases: [], advice: NO_ADVICE, question: "买谁？",
  } satisfies Parameters<typeof renderSituation>[0];
  const text = renderSituation(input, db, { formatTime: () => "" });
  expect(text).toContain("- 金币：34（屏幕识别）\n- 等级：6（屏幕识别，经验 12/36）");
  expect(text).toMatch(/## 商店（屏幕识别）\n\n1\. 甲（\d 费，.*）\n2\. （空）\n3\. （不是弈子）\n\n## 对局过程/);
  const ahead = renderSituation({ ...input, shop: null, beforeIncome: true }, db, { formatTime: () => "" });
  expect(ahead).toContain("- 金币：34（屏幕识别，备战开始前，还会加上回合收入）");
  expect(ahead).not.toContain("## 商店");
});

it("renders the engine's word on the shop, the plan and what to do", () => {
  const odds = { perRefresh: 0.126, expectedGold: 30.4, withGold: null };
  const text = renderSituation({
    label: "4-1", phase: "planning", board: null, health: 60, standing: 4, gold: { value: 34, source: "screen" }, level: null,
    shop: [{ kind: "unit", unitId: "a" }, { kind: "empty" }], bench: [], history: [], purchases: [], question: "？",
    advice: {
      ...NO_ADVICE,
      plan: { status: "leaning", lineupId: "7", name: "甲阵", tempo: "速升 8 级", next: "4-2 升 8 级", changedFrom: null },
      todo: [{ kind: "level", text: "升 7 级，花 8 金" }],
      matches: [{ lineupId: "7", name: "甲阵", ratio: 0.5, have: ["a"], missing: ["b"] }],
      shop: [{ unitId: "a", buy: true, strong: true, word: "升星", owned: 2, missing: 1, star: 2, interest: 0, odds }, null],
      needs: [{ unitId: "b", star: 2, missing: 2, odds, unlock: null }, { unitId: "a", star: 1, missing: 1, odds, unlock: "……" }],
    },
  }, db, { formatTime: () => "" });
  expect(text).toMatch(/1\. 甲（.*）：引擎规则建议买（升星，已有 2 张）\n2\. （空）\n/);
  expect(text).toContain("本局计划（玩家看得到）：[攻略#7] 甲阵（倾向，还可能换，速升 8 级）；下一步：4-2 升 8 级。");
  expect(text).toContain("不要和它矛盾：升 7 级，花 8 金");
  expect(text).toContain("- 乙：差 2 张到 2★，每次刷新 13% 出现，平均花 30 金\n\n");
});

describe("the round's task", () => {
  const match = (id: string) => ({ lineupId: id, name: `阵${id}`, ratio: 0.5, have: [], missing: [] });
  const plan = { ...NO_ADVICE.plan, status: "leaning" as const, lineupId: "7", name: "阵7" };
  const todo = [{ kind: "unlock" as const, text: "解锁甲" }, { kind: "save" as const, text: "存钱" }];
  const render = (input: Partial<Parameters<typeof renderSituation>[0]>, p: PlanView = plan) => renderSituation({
    label: "3-5", phase: "planning", board: null, health: 60, standing: 4, gold: null, level: null, bench: [], history: [], purchases: [],
    question: AUTO_QUESTION, advice: { ...NO_ADVICE, plan: p, todo, matches: [match("7"), match("8")] }, ...input,
  }, db, { formatTime: () => "" });

  it("changes over the game", () => {
    expect(taskOf(null)).toBeNull();
    const tasks = { 留牌: "1-3", 选海克斯: "2-1", 前期运营: "2-5", 选秀: "2-3", 中期准备: "3-5", 大搜: "4-1", 按血量: "4-6", 收尾补强: "5-6" };
    for (const [task, label] of Object.entries(tasks)) expect(taskOf(label), label).toContain(task);
    expect(taskOf("3-2")).toContain("选海克斯");
    expect(taskOf("5-3")).toContain("选秀");
  });

  it("keeps to the plan outside the rounds for changing it", () => {
    const text = render({});
    expect(text).toContain("这回合不换路线");
    expect(text).not.toContain("攻略#8");
    const window = render({ label: "3-2" });
    expect(window).toContain("【换路线】攻略#编号");
    expect(window).toContain("攻略#8");
    const locked = render({ label: "3-2" }, { ...plan, status: "locked" });
    expect(locked).toContain("这回合不换路线");
    expect(locked).not.toContain("攻略#8");
    const open = render({ label: "2-2" }, NO_ADVICE.plan);
    expect(open).toContain("路线还没定");
    expect(open).toContain("攻略#8");
  });

  it("passes on the cards the player sees", () => {
    const moments = [
      { kind: "augment" as const, routes: [{ lineupId: "7", name: "阵7", first: ["DA_A", "DA_B"], others: ["DA_C"] }] },
      { kind: "carousel" as const, components: [{ itemId: "DA_D", makes: { itemId: "DA_E", unitId: "DA_F" } }, { itemId: "DA_G", makes: null }] },
    ];
    const text = render({ advice: { ...NO_ADVICE, plan, moments } });
    expect(text).toContain("- 海克斯卡（攻略#7）：首选 DA_A、DA_B；备选 DA_C\n- 选秀卡：DA_D（DA_F的DA_E） > DA_G\n");
    expect(render({})).not.toContain("已经看到的卡片");
  });

  it("gives way to a question of the player's", () => {
    const text = render({ question: "要转攻略#8 吗？" });
    expect(text).not.toContain("这回合的任务");
    expect(text).toContain("[攻略#8] 阵8");
  });

  it("passes on what there is to do, ahead of the income only what does not hang on it", () => {
    expect(render({ beforeIncome: true })).toContain("不要和它矛盾：解锁甲\n");
    expect(render({})).toContain("不要和它矛盾：解锁甲；存钱\n");
  });
});

it("validates concrete actions once and ignores expansion and item descriptions", () => {
  const advice = parseAdvice("【指令】把木剑给甲，甲做木剑，卖掉乙，把乙放上场。\n【理由】乙带木剑，木剑有攻击力，甲差六张三星。\n【展开】卖甲");
  const result = checkAdvice(advice, { board: { units: [{ unitId: "a", star: 2, items: ["item", "item", "item"] }] }, bench: [] }, db);
  expect(result.actions.map((action) => action.kind)).toEqual(["giveItem", "sell", "field", "copiesToStar"]);
  expect(result.problems.map((problem) => problem.code)).toEqual(["itemSlotsFull", "unitNotOwned"]);
  const replacement = checkAdvice(parseAdvice("【指令】拿木剑，给甲换掉铁剑。"), { board: null, bench: [] }, {
    ...db, items: [...db.items, { id: "other", tencentId: "", type: "", name: "铁剑", description: "", image: "", recipe: [] }],
  });
  expect(replacement.actions).toEqual([{ kind: "giveItem", unitId: "a", itemId: "item" }]);
});

describe("handing over items a unit wears", () => {
  const named = (names: string[], prefix: string) => names.map((name, i) => ({ id: `${prefix}${i}`, name }));
  const unit = db.units[0]!;
  const item = db.items[0]!;
  const game: GameDatabase = {
    ...db,
    units: named(["佐伊", "吉格斯", "薇恩"], "u").map((u) => ({ ...unit, ...u })),
    items: named(["大天使之杖", "蓝霸符", "鬼索的狂暴之刃", "巨人杀手", "巨人腰带"], "i").map((i) => ({ ...item, ...i, recipe: [] })),
  };
  const holdings = { board: { units: [
    { unitId: "u0", star: 2, items: ["i0", "i1"] }, // 佐伊：大天使之杖、蓝霸符
    { unitId: "u1", star: 1, items: ["i2", "i3"] }, // 吉格斯：鬼索的狂暴之刃、巨人杀手
    { unitId: "u2", star: 1, items: [] },
  ] }, bench: [] };
  const taken = (line: string) => checkAdvice(parseAdvice(`【指令】存钱\n【理由】\n- ${line}`), holdings, game)
    .actions.flatMap((a) => (a.kind === "takeItem" ? [`${a.unitId}${a.itemId}`] : []));

  // Phrases the model used in real games.
  it.each([
    ["佐伊的大天使转给薇恩", ["u0i0"]],
    ["把蓝霸符+大天使拆给吉格斯", ["u0i0", "u0i1"]],
    ["羊刀从吉格斯换给薇恩，升8搜扎克", ["u1i2"]],
    ["拆佐伊的蓝霸符给薇恩", ["u0i1"]],
    ["佐伊身上的大天使之杖正是核心，装备可以直接转交[攻略#1]", ["u0i0"]],
    ["大天使是三件套之一，佐伊身上那件直接换下来给她", ["u0i0"]],
    ["存钱升8，把佐伊两件套转给薇恩", ["u0i0", "u0i1"]],
  ])("catches %s", (line, expected) => expect(taken(line)).toEqual(expected));

  it.each([
    "佐伊的大天使之后转给薇恩", "薇恩到位后把佐伊的大天使转给她", "卖佐伊，大天使转给薇恩", "有拆卸器就把大天使拆给薇恩",
    "别把佐伊的大天使转给薇恩", "大天使先留在佐伊身上", "巨人腰带转给薇恩", "蓝霸符给佐伊", "换薇恩上场",
  ])("leaves %s alone", (line) => expect(taken(line)).toEqual([]));

  it("has the model rewrite, and tells it what is possible", () => {
    const check = checkAdvice(parseAdvice("【指令】佐伊的大天使转给薇恩"), holdings, game);
    expect(check.problems).toEqual([{
      code: "itemEquipped", message: "大天使之杖穿在佐伊身上，不能直接转给别人（要卖掉佐伊或用拆卸器）",
    }]);
    expect(mustRewrite(check)).toBe(true);
  });
});

it("does not count fielding an unowned unit as an error, and rewrites only for hard problems", () => {
  const holdings = { board: { units: [{ unitId: "a", star: 1, items: [] }] }, bench: [] };
  const field = checkAdvice(parseAdvice("【指令】上乙\n【理由】乙是关键"), holdings, db);
  expect(field.actions).toEqual([{ kind: "field", unitId: "b" }]);
  expect(field.problems).toEqual([]);
  expect(mustRewrite({ actions: [], problems: [{ code: "roleMismatch", message: "" }] })).toBe(false);
  expect(mustRewrite({ actions: [], problems: [{ code: "itemSlotsFull", message: "" }] })).toBe(true);
});

const root = process.env.TFTM_COACH_EVAL_ROOT ?? fileURLToPath(new URL("../../../", import.meta.url));
const prototypes = resolve(root, ".scratch/tft-agent/prototypes");
const packs = resolve(prototypes, "agent-advice-07/packs");
const outputs = resolve(prototypes, "llm-eval-22/outputs");
const cache = resolve(root, "data/cache/gtimg-2026-12-04");
const modes = ["non-thinking", "thinking"] as const;
const models = ["deepseek-flash", "deepseek-v4-pro"] as const;
const ids = Array.from({ length: 10 }, (_, i) => String(i + 1).padStart(2, "0"));
const packPath = (id: string) => resolve(packs, `situation-${id}.md`);
const outputFile = (mode: typeof modes[number], model: typeof models[number], id: string) =>
  `${model}${mode === "non-thinking" ? "-nothink" : ""}-${id}-r0.txt`;

describe.runIf(
  ids.every((id) => existsSync(packPath(id)) && modes.every((mode) => models.every((model) => existsSync(resolve(outputs, mode, outputFile(mode, model, id))))))
    && ["chess", "race", "job", "equip", "hex"].every((name) => existsSync(resolve(cache, `${name}.js`))),
)("local 22 evaluation", () => {
  it("flags full slots for the three non-thinking flash answers", () => {
    const read = (name: string) => parseTencentJs(readFileSync(resolve(cache, `${name}.js`), "utf8"));
    const database = normalize({ chess: read("chess"), race: read("race"), job: read("job"), equip: read("equip"), hex: read("hex") });
    for (const id of ids) {
      const pack = readFileSync(packPath(id), "utf8");
      const board = /^- 场上弈子[^：]*：(.*)$/m.exec(pack)?.[1];
      expect(board).toBeDefined();
      const units = board!.split("、").map((piece) => {
        const [, name, star, items] = /^(.+?)(\d+)★(?:\[([^\]]+)\])?$/.exec(piece)!;
        return {
          unitId: database.units.find((entry) => entry.name === name)?.id ?? name!,
          star: Number(star),
          items: items?.split("/").map((name) => database.items.find((entry) => entry.name === name)?.id ?? name) ?? [],
        };
      });
      for (const mode of modes) {
        const folder = resolve(outputs, mode);
        for (const model of models) {
          const file = outputFile(mode, model, id);
          const answer = parseAdvice(readFileSync(resolve(folder, file), "utf8"));
          const { problems } = checkAdvice(answer, { board: { units }, bench: [] }, database);
          if (process.env.TFTM_COACH_EVAL_REPORT) console.log(JSON.stringify({ file, problems }));
          if (Number(id) < 8 || model !== "deepseek-flash") continue;
          const full = problems.filter((problem) => problem.code === "itemSlotsFull");
          if (mode === "non-thinking") expect(full.some((problem) => problem.message.includes("薇恩")), file).toBe(true);
          else expect(full, file).toEqual([]);
        }
      }
    }
  });
});

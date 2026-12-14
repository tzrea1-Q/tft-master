// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/preact";
import { afterEach, expect, test, vi } from "vitest";
import { AUTO_QUESTION, NO_ADVICE, type BenchUnit, type ClientMessage, type CoachView, type GuideView, type LlmSettingsView, type Piece, type PlanView, type ScreenStatusView,
  type ServerMessage, type Todo } from "@tft-master/core";
import { App } from "./app.tsx";

afterEach(cleanup);

const ahri = { id: "DA_Ahri19", name: "阿狸", initials: "al", pinyin: "ali", en: "ahri", cost: 4, traits: ["法师"], image: null };
const garen = { id: "DA_Garen19", name: "盖伦", initials: "gl", pinyin: "gailun", en: "garen", cost: 2, traits: ["斗士"], image: null };
const sword = { id: "DA_Sword", name: "长剑", image: "https://example.test/sword.png" };
const hello: Extract<ServerMessage, { type: "hello" }> = {
  type: "hello", catalog: { version: "16.23", units: [ahri, garen], items: [sword], augments: { DA_Rhyme: { name: "狂斧", tier: 3, initials: "kf", pinyin: "kuangfu" }, DA_Loan: { name: "贷款", tier: 2, initials: "dk", pinyin: "daikuan" } }, guides: [], library: null, libraries: [] },
};
const guide: GuideView = {
  id: "1", name: "【狐狸阵】4法师", grade: "S", tempo: "速升 8 级", difficulty: "困难", stats: "前四 60%", updatedAt: "2099-01-01",
  late: [{ unitId: ahri.id, star: 2, items: [sword.id], carry: true, at: { row: 4, col: 7 } }],
  early: [{ unitId: garen.id, star: 1, items: [], carry: false, at: { row: 1, col: 2 } }],
  codes: { late: "latecode", early: "earlycode" },
  augments: { recommended: ["DA_Rhyme"], alternatives: ["DA_Loan"] }, needsAugment: [],
  gear: [{ unitId: ahri.id, sets: [[sword.id]], artifacts: [], radiants: [], emblems: [sword.id] }],
  notes: [{ title: "核心", stages: null, text: "靠阿狸" }, { title: "前期", stages: [1, 2], text: "拼连胜" }, { title: "中期", stages: [3, 4], text: "大搜" },
    { title: "站位", stages: null, text: "左右互换" }],
};
const withGuides = { ...hello, catalog: { ...hello.catalog, guides: [guide, { ...guide, id: "2", name: "别的阵容", grade: "C" as const }] } };
const equipped = { unitId: garen.id, star: 1, items: [sword.id] };
const fox = { unitId: ahri.id, star: 1, items: [] };
const lineup = { lineupId: "1", name: "【狐狸阵】4法师", ratio: 0.5, have: [garen.id], missing: [ahri.id] };
const settings: LlmSettingsView = {
  configured: true, editable: true, baseUrl: "https://example.test", model: "example",
  thinking: true, autoAsk: true, keySource: "stored",
};
const coach: CoachView = {
  id: 1, label: "2-1", question: AUTO_QUESTION, status: "thinking", text: "",
  directive: null, reasons: [], expand: null, route: null, problems: [], rewritten: false, quick: false,
  error: null, firstTokenSeconds: null, totalSeconds: null,
};

const plan = (p: Partial<PlanView> = {}): PlanView =>
  ({ status: "leaning", lineupId: "1", name: "【狐狸阵】4法师", tempo: "速升 8 级", next: "4-2 升 8 级，搜阿狸两星", changedFrom: null, ...p });

type State = Extract<ServerMessage, { type: "state" }>;
function state(label = "2-1", units: Piece[] = [equipped], bench: BenchUnit[] = [], matches = [lineup]): State {
  return {
    type: "state",
    view: {
      round: { label, index: 1, phase: "planning", phaseAt: 0 },
      health: 95, standing: 3, gold: null, level: null, xp: null, shop: null, lockedLineup: null, pickedLineup: null, augments: [], items: null, ended: false, seen: null,
      board: { units, current: true, round: 1, source: "file" }, bench,
    },
    advice: { ...NO_ADVICE, plan: plan(), matches },
  };
}

const click = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const benchUnit = (key: string, status: BenchUnit["status"], unitId = ahri.id): BenchUnit =>
  ({ key, status, unitId, star: 1 });

function setup(props: Partial<Parameters<typeof App>[0]> = {}) {
  const send = vi.fn<(message: ClientMessage) => void>();
  const all = { hello, state: state(), coach: null, settings, screen: null, connected: true, send, ...props };
  const result = render(<App {...all} />);
  return { ...result, send, update: (next: Partial<typeof all>) => result.rerender(<App {...all} {...next} />) };
}

// --- The match page is for reading ---

test("opens on the directive, its reasons and the lineup progress, with entry and settings elsewhere", () => {
  setup({ coach: { ...coach, status: "done", directive: "上阿狸", reasons: ["- 伤害够 [攻略#1]", "2. 只有3% [假设]"] } });
  expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("上阿狸");
  expect(screen.getAllByRole("listitem").slice(0, 2).map((li) => li.textContent)).toEqual(["伤害够 攻略", "只有3% 按估算"]);
  expect(screen.getAllByText("狐狸阵")).toHaveLength(2);
  expect(screen.getByText("1 / 2，还缺 1 个")).toBeTruthy();
  expect(screen.getByLabelText("阿狸，还缺")).toBeTruthy();
  expect(screen.queryByText(/补录/)).toBeNull();
  expect(screen.queryByLabelText("API Key")).toBeNull();
});

test("colors unit names in the directive by cost", () => {
  setup({ coach: { ...coach, status: "done", directive: "上阿狸" } });
  expect(within(screen.getByRole("heading", { level: 1 })).getByText("阿狸").className).toBe("name c4");
});

test("updates the round and board when the game advances", () => {
  const { update } = setup();
  click("棋子");
  expect(screen.getByText("2-1")).toBeTruthy();
  expect(screen.getByText("盖伦")).toBeTruthy();
  update({ state: state("2-2", [fox]) });
  expect(screen.getByText("2-2")).toBeTruthy();
  expect(screen.queryByText("盖伦")).toBeNull();
  expect(screen.getByText("阿狸")).toBeTruthy();
});

test("shows the placement only once players have fought", () => {
  const { update } = setup();
  expect(screen.queryByText("第 3 名")).toBeNull();
  update({ state: state("2-3") });
  expect(screen.getByText("第 3 名")).toBeTruthy();
});

test("says it is connecting instead of showing stale vitals", () => {
  setup({ connected: false });
  expect(screen.getByText("正在连接…")).toBeTruthy();
  expect(screen.queryByText("95 血")).toBeNull();
});

test("says where the game ended, and nothing more of it", () => {
  setup({ state: { ...state(), view: { ...state().view, round: null, board: null, ended: true, standing: 3 }, advice: NO_ADVICE } });
  expect(screen.getByRole("heading", { name: "本局结束 · 第 3 名" })).toBeTruthy();
  expect(screen.getByText("下一局开始后会自动读取。")).toBeTruthy();
});

test("waits for a game without asking anything of the player", () => {
  const { update } = setup({ state: { ...state(), view: { ...state().view, round: null, board: null }, advice: NO_ADVICE } });
  expect(screen.getByText("等待对局")).toBeTruthy();
  update({ state: state() });
  expect(screen.getByText("等待教练")).toBeTruthy();
});

// --- At most one question about the bench ---

test("asks about one uncertain unit the lineup needs, not about every purchase", () => {
  const bench = [benchUnit("b1", "inferred"), benchUnit("b2", "unknown"), benchUnit("b3", "inferred", garen.id)];
  const { send, update } = setup({ state: state("2-1", [equipped], bench) });
  expect(screen.getAllByText(/还在吗/)).toHaveLength(1);
  expect(screen.getByText("买过的阿狸还在吗？")).toBeTruthy();
  click("还在");
  expect(send).toHaveBeenLastCalledWith({ type: "manual", action: { kind: "confirm", key: "b2" } });
  click("卖了");
  expect(send).toHaveBeenLastCalledWith({ type: "manual", action: { kind: "remove", key: "b2" } });
  update({ state: state("2-1", [equipped], [benchUnit("b3", "inferred", garen.id)]) });
  expect(screen.queryByText(/还在吗/)).toBeNull();
});

// --- Coach states ---

test("shows the thinking counter and streams raw text until the directive is parsed", () => {
  const { update } = setup({ coach });
  expect(screen.getByText("教练思考中… 0 秒")).toBeTruthy();
  update({ coach: { ...coach, status: "streaming", text: "暂存金币\n补充内容" } });
  expect(screen.getByText("暂存金币")).toBeTruthy();
  expect(screen.queryByText("补充内容")).toBeNull();
});

test("labels a follow-up and advice from an earlier round", () => {
  const { update } = setup({ coach: { ...coach, status: "done", directive: "存钱" } });
  expect(screen.queryByText(/的建议/)).toBeNull();
  update({ state: state("2-2"), coach: { ...coach, status: "done", directive: "存钱", question: "升级吗？" } });
  expect(screen.getByText("2-1 的建议，你问：升级吗？")).toBeTruthy();
});

test("keeps the long explanation folded and shows engine problems", () => {
  const { container } = setup({ coach: {
    ...coach, status: "done", directive: "存钱", expand: "等下一轮刷新", firstTokenSeconds: 1, totalSeconds: 2.5,
    problems: [{ code: "example", message: "金币不足" }],
  } });
  expect(screen.getByText("金币不足")).toBeTruthy();
  const details = container.querySelector("details")!;
  expect(details.open).toBe(false);
  expect(within(details).getByText("等下一轮刷新")).toBeTruthy();
  expect(within(details).getByText("首字 1.0 秒，完成 2.5 秒")).toBeTruthy();
});

test("shows rewrite progress, the rewritten tag, and errors", () => {
  const { update } = setup({ coach: { ...coach, status: "rewriting" } });
  expect(screen.getByText("引擎发现问题，正在重写…")).toBeTruthy();
  update({ coach: { ...coach, status: "done", rewritten: true } });
  expect(screen.getByText("已按引擎校验重写")).toBeTruthy();
  update({ coach: { ...coach, status: "error", error: "请求失败" } });
  expect(screen.getByText("教练出错：请求失败")).toBeTruthy();
});

test("marks a quick answer, and offers to ask again after an error", () => {
  const { send, update } = setup({ coach: { ...coach, status: "done", directive: "存钱", quick: true } });
  expect(screen.getByText("思考太久，这是快速回答")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "再问一次" })).toBeNull();
  const failed: CoachView = { ...coach, status: "error", directive: "存", error: "45 秒内没有答完", question: "升级吗？" };
  update({ coach: failed });
  expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("存");
  click("再问一次");
  expect(send.mock.calls).toEqual([[{ type: "ask", question: "升级吗？" }]]);
  update({ coach: failed, connected: false });
  expect(screen.queryByRole("button", { name: "再问一次" })).toBeNull();
});

test.each([true, false])("shows the unconfigured state with editable=%s", (editable) => {
  setup({ settings: { ...settings, configured: false, editable } });
  expect(screen.getByText("先设置教练")).toBeTruthy();
  expect(screen.getByRole<HTMLInputElement>("textbox", { name: "追问教练" }).disabled).toBe(true);
  expect(screen.queryByRole("button", { name: "去设置" }) !== null).toBe(editable);
  click(editable ? "去设置" : "设置");
  expect(screen.queryByLabelText("API Key") !== null).toBe(editable);
});

test("sends trimmed follow-ups by Enter and click, ignores IME and empty input, and clears on send", () => {
  const { send, update } = setup();
  const input = screen.getByRole<HTMLInputElement>("textbox", { name: "追问教练" });
  expect(input.maxLength).toBe(200);
  fireEvent.input(input, { target: { value: "  " } });
  click("问");
  fireEvent.input(input, { target: { value: "  升级吗？ " } });
  fireEvent.keyDown(input, { key: "Enter", isComposing: true });
  expect(send).not.toHaveBeenCalled();
  fireEvent.keyDown(input, { key: "Enter" });
  expect(input.value).toBe("");
  fireEvent.input(input, { target: { value: " 刷新吗？ " } });
  click("问");
  expect(input.value).toBe("");
  expect(send.mock.calls).toEqual([[{ type: "ask", question: "升级吗？" }], [{ type: "ask", question: "刷新吗？" }]]);
  update({ connected: false });
  expect(input.disabled).toBe(true);
});

// --- Lineups ---

test("lists every matched lineup on its own page", () => {
  const { container } = setup({ state: state("2-1", [equipped], [benchUnit("b1", "inferred")],
    [lineup, { ...lineup, lineupId: "2", name: "【二号】" }]) });
  click("阵容");
  expect(screen.getByText("狐狸阵")).toBeTruthy();
  expect(screen.getByText("4法师")).toBeTruthy();
  expect(screen.getByText("二号")).toBeTruthy();
  expect(container.querySelectorAll('[aria-label="阿狸，可能在备战席"]')).toHaveLength(2);
});

// --- Own units ---

test("shows board items and removes a sold bench unit in one tap", () => {
  const { send } = setup({ state: state("2-1", [equipped], [benchUnit("b1", "inferred")]) });
  click("棋子");
  expect(screen.getByAltText("长剑")).toBeTruthy();
  click("移除 阿狸");
  expect(send.mock.calls).toEqual([[{ type: "manual", action: { kind: "remove", key: "b1" } }]]);
});

test("adds a two-star bench unit by search and Enter, keeping the search box focused", () => {
  const { send } = setup();
  click("棋子");
  click("＋ 补录备战席");
  const input = screen.getByRole<HTMLInputElement>("textbox", { name: "搜索弈子" });
  expect(document.activeElement).toBe(input);
  // A real click moves focus to the button; the search box must get it back.
  screen.getByText("2★").focus();
  click("2★");
  expect(document.activeElement).toBe(input);
  fireEvent.input(input, { target: { value: "al" } });
  fireEvent.keyDown(input, { key: "Enter" });
  expect(send.mock.calls).toEqual([[{ type: "manual", action: { kind: "addBench", unitId: ahri.id, star: 2 } }]]);
  expect(input.value).toBe("");
  expect(document.activeElement).toBe(input);
  fireEvent.keyDown(input, { key: "Escape" });
  expect(screen.queryByRole("textbox", { name: "搜索弈子" })).toBeNull();
});

test("appends a drawer pick to the current board", () => {
  const { send } = setup();
  click("棋子");
  click("＋ 补录场上");
  click("2★");
  const input = screen.getByRole("textbox", { name: "搜索弈子" });
  fireEvent.input(input, { target: { value: "al" } });
  fireEvent.keyDown(input, { key: "Enter" });
  expect(send.mock.calls).toEqual([[{ type: "manual", action: { kind: "setBoard", units: [equipped, { ...fox, star: 2 }] } }]]);
});

test("edits bench and board stars and preserves board items", () => {
  const { send } = setup({ state: state("2-1", [equipped, { ...fox, unitId: "Other" }], [benchUnit("b1", "confirmed")]) });
  click("棋子");
  click("编辑 阿狸");
  click("3★");
  expect(send).toHaveBeenLastCalledWith({ type: "manual", action: { kind: "setStar", key: "b1", star: 3 } });
  click(/盖伦/);
  click("2★");
  expect(send).toHaveBeenLastCalledWith({
    type: "manual", action: { kind: "setBoard", units: [{ ...equipped, star: 2 }, { ...fox, unitId: "Other" }] },
  });
});

test("drops an open board edit when the board changes under it, and keeps it otherwise", () => {
  const { update } = setup();
  click("棋子");
  click(/盖伦/);
  update({ state: state("2-2") });
  expect(screen.getByText("2★")).toBeTruthy();
  update({ state: state("2-2", [fox]) });
  expect(screen.queryByText("2★")).toBeNull();
});

// --- Settings ---

test("saves settings with an optional key and clears it on save", () => {
  const { send } = setup();
  const expected = { type: "setLlm", baseUrl: settings.baseUrl, model: settings.model, thinking: true, autoAsk: true };
  click("设置");
  click("保存");
  expect(send).toHaveBeenLastCalledWith(expected);
  expect(screen.getByText("已保存")).toBeTruthy();
  const input = screen.getByLabelText<HTMLInputElement>("API Key");
  expect(input.placeholder).toBe("已保存，留空不修改");
  expect(input.type).toBe("password");
  fireEvent.input(input, { target: { value: "fixture-key" } });
  expect(screen.queryByText("已保存")).toBeNull();
  fireEvent.click(screen.getByRole("checkbox", { name: "每个备战阶段自动提问" }));
  click("保存");
  expect(send).toHaveBeenLastCalledWith({ ...expected, autoAsk: false, apiKey: "fixture-key" });
  expect(screen.getByLabelText<HTMLInputElement>("API Key").value).toBe("");
});

function shopState(): State {
  const now = state();
  return {
    ...now,
    view: { ...now.view, level: { value: 7, source: "screen" }, xp: { have: 12, need: 60 },
      shop: [{ kind: "unit", unitId: ahri.id }, { kind: "unit", unitId: garen.id }, { kind: "empty" }, { kind: "other" }] },
    advice: {
      ...now.advice,
      shop: [
        { unitId: ahri.id, buy: true, strong: true, word: "升星", owned: 2, missing: 1, star: 2, interest: 1,
          odds: { perRefresh: 0.123, expectedGold: 23.6, withGold: 0.5 } },
        { unitId: garen.id, buy: false, strong: false, word: "不需要", owned: 1, missing: 2, star: 2, interest: 0, odds: null },
        null, null,
      ],
      needs: [{ unitId: ahri.id, star: 1, missing: 1, odds: { perRefresh: 0.005, expectedGold: 80, withGold: null }, unlock: null },
        { unitId: garen.id, star: 2, missing: 2, odds: null, unlock: null }],
    },
  };
}

test("shows the plan, its next step and what to do this round", () => {
  const now = state("3-2");
  const todo: Todo[] = [{ kind: "unlock", text: "解锁阿狸" }, { kind: "save", text: "存钱，再 3 金多 1 利息" }];
  const { update } = setup({ state: { ...now, advice: { ...now.advice, todo } } });
  const panel = within(screen.getByRole("region", { name: "计划" }));
  expect(panel.getByText("狐狸阵")).toBeTruthy();
  expect(panel.getByText("速升 8 级 · 目标")).toBeTruthy();
  expect(panel.getByText("下一步：4-2 升 8 级，搜阿狸两星")).toBeTruthy();
  // Until the coach has spoken, the engine's first word is the headline.
  const now_ = within(screen.getByRole("region", { name: "教练" }));
  expect(now_.getByRole("heading").textContent).toBe("解锁阿狸");
  expect(now_.getAllByRole("listitem").map((li) => li.textContent)).toEqual(["存钱，再 3 金多 1 利息"]);
  expect(panel.queryByText(/改走/)).toBeNull();
  update({ state: { ...now, advice: { ...now.advice, plan: plan({ status: "settled", next: null, changedFrom: "【兔子阵】" }) } } });
  expect(panel.getByText("从兔子阵改走这套")).toBeTruthy();
  expect(panel.getByText("速升 8 级 · 目标")).toBeTruthy();
  expect(panel.queryByText(/下一步/)).toBeNull();
});

test("lets the player take the route the coach suggests, this round and while it is not the plan's", () => {
  const advice = { ...coach, status: "done" as const, directive: "改走兔子阵", route: { lineupId: "2", name: "【兔子阵】" } };
  const { send, update } = setup({ coach: advice });
  click("改走兔子阵");
  expect(send).toHaveBeenCalledWith({ type: "manual", action: { kind: "lockLineup", lineupId: "2" } });
  const now = state();
  update({ coach: advice, state: { ...now, advice: { ...now.advice, plan: plan({ lineupId: "2" }) } } });
  expect(screen.queryByRole("button", { name: "改走兔子阵" })).toBeNull();
  update({ coach: advice, state: state("2-2") });
  expect(screen.queryByRole("button", { name: "改走兔子阵" })).toBeNull();
});

const recommend: State["advice"]["recommend"] = {
  reroll: [{ lineupId: "3", name: "【蜜蜂】追三星", kind: "reroll", score: 44, reasons: ["蜜蜂2星", "拿了「狂斧」"], tempo: "5 级追三星" }],
  fast: [
    { lineupId: "1", name: "【狐狸阵】4法师", kind: "fast", score: 38, reasons: ["有女神之泪", "2 件法系装"], tempo: "速升 8 级" },
    { lineupId: "2", name: "【兔子阵】", kind: "fast", score: 21, reasons: [], tempo: "速升 8 级" },
  ],
  direction: { kind: "ap", ad: 0, ap: 2 },
};

test("recommends both kinds of lineup with what points to them, to head for or lock", () => {
  const now = state("2-3");
  const bench = [benchUnit("b1", "inferred")];
  const { send } = setup({ state: { ...now, view: { ...now.view, bench }, advice: { ...now.advice, plan: NO_ADVICE.plan, recommend } } });
  expect(screen.queryByText("1 / 2，还缺 1 个")).toBeNull();
  expect(screen.queryByText(/还在吗/)).toBeNull();
  const panel = within(screen.getByRole("region", { name: "计划" }));
  expect(panel.getByRole("heading", { name: "追三星" })).toBeTruthy();
  expect(panel.getByRole("heading", { name: /过渡 · 法系/ }).textContent).toBe("过渡 · 法系（物理装 0 · 法系装 2）");
  expect(panel.getByLabelText("推荐度 44")).toBeTruthy();
  expect(panel.getByText("蜜蜂2星 · 拿了「狂斧」")).toBeTruthy();
  fireEvent.click(panel.getByRole("button", { name: "选狐狸阵" }));
  expect(send).toHaveBeenLastCalledWith({ type: "manual", action: { kind: "pickLineup", lineupId: "1" } });
  fireEvent.click(panel.getByRole("button", { name: "锁定蜜蜂" }));
  expect(send).toHaveBeenLastCalledWith({ type: "manual", action: { kind: "lockLineup", lineupId: "3" } });
});

test("shows what the screen saw on the item bench, next to the direction it points", () => {
  const now = state("2-3");
  setup({ state: { ...now, view: { ...now.view, items: ["DA_Sword", "DA_Sword", "DA_Unknown"] }, advice: { ...now.advice, recommend } } });
  const held = screen.getByLabelText("装备栏");
  expect(within(held).getByRole("img", { name: "长剑" })).toBeTruthy();
  expect(held.textContent).toBe("装备栏×2");
});

test("folds the recommendations away once the lineup is locked or the big roll is near", () => {
  const now = state("4-1");
  setup({ state: { ...now, advice: { ...now.advice, recommend } } });
  const panel = within(screen.getByRole("region", { name: "计划" }));
  expect(panel.getByText("推荐度").closest("details")!.open).toBe(false);
  expect(panel.getByText("速升 8 级 · 目标")).toBeTruthy();
});

test("lets a player who has the augment a lineup hangs on say so", () => {
  const now = state();
  const { send } = setup({ state: { ...now, advice: { ...now.advice, withAugment: [{ lineupId: "9", name: "【奥拉夫专属】6主宰", augmentIds: ["DA_Rhyme"] }] } } });
  click("阵容");
  expect(screen.getByText("狂斧")).toBeTruthy();
  click("拿了狂斧");
  expect(send).toHaveBeenCalledWith({ type: "manual", action: { kind: "takeAugment", augmentId: "DA_Rhyme" } });
});

test("says how big the library is and what is wrong with the user's own guides", () => {
  setup({ hello: { ...hello, catalog: { ...hello.catalog, library: { name: "我的攻略", lineups: 30, own: true, problems: ["a.json：不是 JSON"] } } } });
  click("设置");
  expect(screen.getByText("正在用「我的攻略」，30 套阵容")).toBeTruthy();
  expect(screen.getByText("a.json：不是 JSON")).toBeTruthy();
});

test("says what to buy from the shop, with the numbers on a tap", () => {
  const { update } = setup();
  expect(screen.queryByRole("region", { name: "商店" })).toBeNull();
  update({ state: shopState() });
  const shop = within(screen.getByRole("region", { name: "商店" }));
  expect(shop.getByText("经验 12/60")).toBeTruthy();
  expect(shop.getByRole("button", { name: "盖伦，不买，不需要" })).toBeTruthy();
  expect(shop.getByRole("button", { name: "阿狸，必买，升星" }).textContent).toContain("必买 升星");
  expect(shop.getByText("空")).toBeTruthy();

  click("阿狸，必买，升星");
  expect(shop.getByText(/有 2 张，再 1 张到 2★/)).toBeTruthy();
  expect(shop.getByText("每次刷新 12% 出现，凑 1 张平均花 24 金，现有金币有 50% 把握")).toBeTruthy();
  expect(shop.getByText("现在买，这回合少 1 金利息")).toBeTruthy();
  click("阿狸，必买，升星");
  expect(shop.queryByText(/再 1 张/)).toBeNull();

  click("阿狸，必买，升星");
  const sold = shopState();
  update({ state: { ...sold, view: { ...sold.view, shop: [{ kind: "empty" }, ...sold.view.shop!.slice(1)] },
    advice: { ...sold.advice, shop: [null, ...sold.advice.shop!.slice(1)] } } });
  expect(shop.queryByText(/再 1 张/)).toBeNull();
});

test("locks a lineup and lists what it still needs", () => {
  const { send, update } = setup({ state: shopState() });
  click("阵容");
  expect(screen.getByText(/每次刷新 不到 1% 出现/)).toBeTruthy();
  expect(screen.getByText(/这个等级搜不到/)).toBeTruthy();
  click("锁定狐狸阵");
  expect(send).toHaveBeenLastCalledWith({ type: "manual", action: { kind: "lockLineup", lineupId: "1" } });
  const now = shopState();
  update({ state: { ...now, view: { ...now.view, lockedLineup: "1" } } });
  expect(screen.getByRole("button", { name: "锁定狐狸阵" }).getAttribute("aria-pressed")).toBe("true");
  click("锁定狐狸阵");
  expect(send).toHaveBeenLastCalledWith({ type: "manual", action: { kind: "lockLineup", lineupId: null } });
});

test("turns screen recognition on and off, and says what it is doing", () => {
  const reading: ScreenStatusView = { enabled: true, state: "reading", error: null, snapshots: true, editable: true };
  const { send, update } = setup({ screen: reading });
  click("设置");
  expect(screen.getByText("正在识别")).toBeTruthy();
  fireEvent.click(screen.getByLabelText("自动读取金币、等级和商店"));
  expect(send).toHaveBeenCalledWith({ type: "setScreen", enabled: false });
  fireEvent.click(screen.getByLabelText("保存关键截图"));
  expect(send).toHaveBeenCalledWith({ type: "snapshots", enabled: false });
  click("打开截图文件夹");
  expect(send).toHaveBeenLastCalledWith({ type: "snapshots", action: "open" });
  update({ screen: { ...reading, state: "error", error: "BitBlt failed" } });
  expect(screen.getByText("BitBlt failed")).toBeTruthy();
  update({ screen: { ...reading, editable: false } });
  expect(screen.queryByText("屏幕识别")).toBeNull();
});

// --- Shell ---

test("shows own units, coach and lineups side by side in a wide window", () => {
  setup({ wide: true });
  expect(screen.getByRole("region", { name: "棋子" })).toBeTruthy();
  expect(screen.getByRole("region", { name: "对局" })).toBeTruthy();
  expect(screen.getByRole("region", { name: "阵容" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: "棋子" })).toBeNull();
  click("设置");
  expect(screen.getByLabelText("API Key")).toBeTruthy();
  click("对局");
  expect(screen.getByRole("region", { name: "棋子" })).toBeTruthy();
});

test("sets data-ready after rendering the first state", () => {
  const mount = document.createElement("div");
  mount.id = "app";
  document.body.append(mount);
  try {
    const props = { hello, coach: null, settings: null, screen: null, connected: true, send: vi.fn() };
    const { rerender } = render(<App {...props} state={null} />, { container: mount });
    expect(mount.dataset.ready).toBeUndefined();
    rerender(<App {...props} state={state()} />);
    expect(mount.dataset.ready).toBe("true");
  } finally {
    cleanup();
    mount.remove();
  }
});

// --- Cards for the moments of a game ---

const withMoments = (advice: Partial<State["advice"]>): State => ({ ...state(), advice: { ...state().advice, ...advice } });

test("names the augments to take for the plan, below the coach", () => {
  const { send } = setup({ coach: { ...coach, status: "done", directive: "存钱" }, state: withMoments({
    moments: [{ kind: "augment", routes: [{ lineupId: "1", name: "【狐狸阵】4法师", first: ["DA_Rhyme"], others: ["DA_Loan"] }] }],
    withAugment: [{ lineupId: "9", name: "【奥拉夫专属】6主宰", augmentIds: ["DA_Rhyme"] }],
  }) });
  const card = screen.getByRole("region", { name: "选海克斯，有就拿" });
  expect([...card.querySelectorAll("dl > div")].map((row) => row.textContent)).toEqual(["首选狂斧", "备选贷款"]);
  expect(card.compareDocumentPosition(screen.getByRole("region", { name: "教练" })) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
  fireEvent.click(within(card).getByRole("button", { name: "拿了狂斧" }));
  expect(send).toHaveBeenLastCalledWith({ type: "manual", action: { kind: "takeAugment", augmentId: "DA_Rhyme" } });
});

test("takes the augment the player taps or finds, and drops it on a second thought", () => {
  const now = withMoments({ moments: [{ kind: "augment", routes: [{ lineupId: "1", name: "【狐狸阵】4法师", first: ["DA_Rhyme"], others: [] }] }] });
  const { send, update } = setup({ state: now });
  const card = within(screen.getByRole("region", { name: "选海克斯，有就拿" }));
  fireEvent.click(card.getByRole("button", { name: "狂斧" }));
  expect(send).toHaveBeenLastCalledWith({ type: "manual", action: { kind: "takeAugment", augmentId: "DA_Rhyme" } });
  fireEvent.input(card.getByRole("searchbox", { name: "搜索海克斯" }), { target: { value: "dk" } });
  fireEvent.click(card.getByRole("button", { name: "贷款" }));
  expect(send).toHaveBeenLastCalledWith({ type: "manual", action: { kind: "takeAugment", augmentId: "DA_Loan" } });
  update({ state: { ...now, view: { ...now.view, augments: ["DA_Rhyme"] } } });
  expect(card.getByRole("button", { name: "狂斧" }).getAttribute("aria-pressed")).toBe("true");
  fireEvent.click(card.getByRole("button", { name: "没拿狂斧" }));
  expect(send).toHaveBeenLastCalledWith({ type: "manual", action: { kind: "dropAugment", augmentId: "DA_Rhyme" } });
});

test("with no plan yet, sets apart the augments that suit several routes", () => {
  setup({ state: withMoments({ plan: NO_ADVICE.plan, moments: [{ kind: "augment", routes: [
    { lineupId: "1", name: "【狐狸阵】4法师", first: ["DA_Loan", "DA_Rhyme"], others: [] }, { lineupId: "2", name: "【乙】", first: ["DA_Loan"], others: [] },
  ] }] }) });
  const card = screen.getByRole("region", { name: "选海克斯，看想走哪套" });
  expect([...card.querySelectorAll("dl > div")].map((row) => row.textContent)).toEqual(["都合适贷款", "狐狸阵狂斧"]);
});

test("ranks what to grab from the carousel and says for whom", () => {
  setup({ state: withMoments({ moments: [{ kind: "carousel", components: [{ itemId: "DA_Sword", makes: { itemId: "DA_Sword", unitId: ahri.id } }, { itemId: "DA_Bow", makes: null }] }] }) });
  const card = screen.getByRole("region", { name: "选秀先抢" });
  expect(within(card).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["长剑阿狸的长剑", "DA_Bow"]);
});

test("says what to roll for, when to stop and how likely that is", () => {
  const odds = { perRefresh: 0.2, expectedGold: 40, withGold: 0.6 };
  const roll = { kind: "roll" as const, level: 8, levelFirst: true, fallback: "【乙】", units: [{ unitId: ahri.id, star: 2, missing: 2, odds, unlock: null }] };
  const { update } = setup({ state: withMoments({ moments: [roll] }) });
  const card = screen.getByRole("region", { name: "升 8 级，然后搜牌" });
  expect(within(card).getByText("阿狸 2★就停")).toBeTruthy();
  expect(within(card).getByRole("listitem").textContent).toBe("阿狸 差 2 张，每次刷新 20% 出现，凑 2 张平均花 40 金，现有金币有 60% 把握");
  expect(within(card).getByText("搜不到，再看乙")).toBeTruthy();
  update({ state: withMoments({ moments: [{ ...roll, levelFirst: false, fallback: null, units: [...roll.units, { ...roll.units[0]!, unitId: garen.id, unlock: "上场 2 个法师" }] }] }) });
  const later = within(screen.getByRole("region", { name: "在 8 级搜牌" }));
  expect(later.getByText("，要先解锁：上场 2 个法师")).toBeTruthy();
  expect(later.getByText("阿狸 2★就停")).toBeTruthy();
});

// --- The target card (issue 30) ---

const tabs = (card: HTMLElement) => within(card).getAllByRole("tab").map((t) => `${t.textContent}${t.getAttribute("aria-selected") === "true" ? "*" : ""}`);

test("keeps the lineup's board at hand while there is a plan, the early one first", () => {
  const { update } = setup({ hello: withGuides, state: state("2-1", [equipped], [benchUnit("b1", "confirmed")]) });
  const card = screen.getByRole("region", { name: "目标阵容" });
  expect(tabs(card)).toEqual(["站位*", "装备", "海克斯"]);
  expect(within(card).getByLabelText("盖伦，第 1 排第 2 格")).toBeTruthy();
  fireEvent.click(within(card).getByRole("button", { name: "成型" }));
  expect(within(card).getByLabelText("阿狸，第 4 排第 7 格").querySelector(".portrait.maybe")).toBeTruthy();
  expect(card.textContent).toContain("左右互换");
  update({ state: state("4-1") });
  expect(within(screen.getByRole("region", { name: "目标阵容" })).getByLabelText("阿狸，第 4 排第 7 格")).toBeTruthy();
  update({ state: { ...state("4-1"), advice: { ...state("4-1").advice, plan: NO_ADVICE.plan } } });
  expect(screen.queryByRole("region", { name: "目标阵容" })).toBeNull();
});

test("turns to the augments in their rounds, in place of the augment card", () => {
  const { send } = setup({ hello: withGuides, state: withMoments({
    moments: [{ kind: "augment", routes: [{ lineupId: "1", name: "【狐狸阵】4法师", first: ["DA_Rhyme"], others: ["DA_Loan"] }] }],
  }) });
  const card = screen.getByRole("region", { name: "目标阵容" });
  expect(tabs(card)).toEqual(["站位", "装备", "海克斯*"]);
  expect(screen.queryByRole("region", { name: "选海克斯，有就拿" })).toBeNull();
  fireEvent.click(within(card).getByRole("button", { name: "狂斧" }));
  expect(send).toHaveBeenLastCalledWith({ type: "manual", action: { kind: "takeAugment", augmentId: "DA_Rhyme" } });
  expect(within(card).getByLabelText("搜索海克斯")).toBeTruthy();
});

test("turns to the items at the carousel, and says what the bench makes", () => {
  const gear = { seen: true, units: [{ unitId: ahri.id, carry: true, items: [
    { itemId: sword.id, state: "ready" as const, missing: [] }, { itemId: "DA_Bow", state: "half" as const, missing: [sword.id] },
  ] }] };
  const { update } = setup({ hello: withGuides, state: withMoments({ gear, moments: [{ kind: "carousel", components: [{ itemId: sword.id, makes: null }] }] }) });
  const card = screen.getByRole("region", { name: "目标阵容" });
  expect(tabs(card)).toEqual(["站位", "装备*", "海克斯"]);
  expect([...card.querySelectorAll(".planned li")].map((li) => li.textContent)).toEqual(["长剑现在能合", "DA_Bow差一件，缺长剑"]);
  expect(card.textContent).toContain("其他方案");
  update({ state: withMoments({ gear: { ...gear, seen: false }, moments: [{ kind: "carousel", components: [] }] }) });
  expect(screen.getByRole("region", { name: "目标阵容" }).textContent).toContain("还没看到装备栏");
  expect(screen.getByRole("region", { name: "目标阵容" }).textContent).not.toContain("现在能合");
});

test("keeps the tab the player picks until the round is over", () => {
  const { update } = setup({ hello: withGuides, state: state("2-1") });
  const card = () => screen.getByRole("region", { name: "目标阵容" });
  fireEvent.click(within(card()).getByRole("tab", { name: "海克斯" }));
  expect(tabs(card())).toEqual(["站位", "装备", "海克斯*"]);
  update({ state: { ...state("2-1"), view: { ...state("2-1").view, health: 80 } } });
  expect(tabs(card())).toEqual(["站位", "装备", "海克斯*"]);
  update({ state: state("2-2") });
  expect(tabs(card())).toEqual(["站位*", "装备", "海克斯"]);
  expect(card().textContent).not.toContain("攻略没写海克斯");
});

const open = (title: HTMLElement) => {
  fireEvent.click(title.closest("summary")!);
  return within(title.closest("details")!);
};

// --- The roadmap and the lineups compared (issue 30, S40) ---

const roadmap: State["advice"]["roadmap"] = {
  steps: [
    { key: "opening", from: "1-1", state: "done", units: [{ unitId: garen.id, owned: true }], levels: [], checks: [{ text: "盖伦对子", met: true }] },
    { key: "early", from: "2-1", state: "now", units: [], levels: [{ round: "2-1", level: 4, reached: true }, { round: "2-5", level: 5, reached: false }], checks: [] },
    { key: "middle", from: "3-1", state: "later", units: [], levels: [], checks: [] },
    { key: "roll", from: "4-2", state: "later", units: [{ unitId: ahri.id, owned: false }], levels: [], checks: [{ text: "在 8 级大搜", met: null }] },
    { key: "formed", from: "5-1", state: "later", units: [], levels: [], checks: [] },
  ],
  exits: [{ text: "血量低于 40，停手稳血", holds: true }],
};

test("lays the guide out through the game, open at where the game is", () => {
  const now = state("2-3");
  setup({ hello: withGuides, state: { ...now, advice: { ...now.advice, roadmap } } });
  const route = within(screen.getByLabelText("路线"));
  expect(route.getAllByRole("button").map((b) => `${b.textContent}${b.getAttribute("aria-pressed") === "true" ? "*" : ""}`))
    .toEqual(["开局1-1", "前期2-1*", "中期3-1", "大搜4-2", "成型5-1"]);
  expect(route.getByText("2-1 升 4 级").closest("li")!.className).toBe("met");
  expect(route.getByText("前期", { selector: "summary" }).closest("details")).toBeTruthy();
  expect(route.getByText("现在成立：血量低于 40，停手稳血")).toBeTruthy();
  fireEvent.click(route.getByRole("button", { name: "中期，3-1 起" }));
  expect(route.getByText("中期", { selector: "summary" }).closest("details")!.textContent).toContain("大搜");
  fireEvent.click(route.getByRole("button", { name: "成型，5-1 起" }));
  expect(route.getByText("攻略没写这一步。")).toBeTruthy();
  expect(screen.queryByText("攻略怎么说")).toBeNull();
});

test("puts the lineups worth heading for side by side until one is settled on", () => {
  const now = state("2-3");
  const compare: State["advice"]["compare"] = [
    { lineupId: "1", score: 38, reasons: ["2 件法系装"], checks: [{ text: "盖伦对子", met: false }], have: 1, total: 2, carries: [{ unitId: ahri.id, have: 1, want: 3 }], damage: { kind: "ap", agrees: true } },
    { lineupId: "2", score: 21, reasons: [], checks: [], have: 0, total: 2, carries: [], damage: null },
  ];
  const { send } = setup({ hello: withGuides, state: { ...now, advice: { ...now.advice, plan: NO_ADVICE.plan, recommend, compare } } });
  const fox = within(screen.getByRole("listitem", { name: "狐狸阵" }));
  expect(fox.getByText("弈子 1/2 · 阿狸 1/3 张")).toBeTruthy();
  expect(fox.getByText("法系装，和手上的一致")).toBeTruthy();
  expect(fox.getByText("盖伦对子").closest("li")!.className).toBe("unmet");
  fireEvent.click(fox.getByRole("button", { name: "选这套" }));
  expect(send).toHaveBeenLastCalledWith({ type: "manual", action: { kind: "pickLineup", lineupId: "1" } });
  fireEvent.click(within(screen.getByRole("listitem", { name: "别的阵容" })).getByRole("button", { name: "锁定" }));
  expect(send).toHaveBeenLastCalledWith({ type: "manual", action: { kind: "lockLineup", lineupId: "2" } });
  expect(screen.getByText("推荐度").closest("details")!.open).toBe(false);
});

test("says what the guide has to say about this stage", () => {
  const { update } = setup({ hello: withGuides, state: state("2-1") });
  const said = () => screen.getByText("攻略怎么说").closest("details")!.textContent;
  expect(said()).toContain("拼连胜");
  update({ state: state("3-2") });
  expect(said()).toContain("大搜");
  expect(said()).not.toContain("拼连胜");
  update({ state: state("6-1") });
  expect(screen.queryByText("攻略怎么说")).toBeNull();
});

test("lists the whole library, to read and to lock", () => {
  const { send } = setup({ hello: withGuides, state: null });
  click("阵容");
  const all = within(screen.getByRole("region", { name: "全部阵容" }));
  expect(all.getAllByRole("listitem").map((li) => li.textContent)).toEqual(["S狐狸阵速升 8 级 · 困难", "C别的阵容速升 8 级 · 困难"]);
  const entry = open(all.getByText("别的阵容"));
  click("锁定别的阵容");
  expect(send).toHaveBeenCalledWith({ type: "manual", action: { kind: "lockLineup", lineupId: "2" } });
  for (const text of ["狂斧", "贷款", "靠阿狸", "拼连胜", "左右互换"]) expect(entry.getByText(text)).toBeTruthy();
  expect(entry.getByLabelText("阿狸的装备").textContent).toBe("首选转职");
});

test("shows a guide's boards and copies their codes", async () => {
  const writeText = vi.fn(() => Promise.resolve());
  vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
  setup({ hello: withGuides, state: null });
  click("阵容");
  const entry = open(within(screen.getByRole("region", { name: "全部阵容" })).getByText("狐狸阵"));
  expect(entry.getByLabelText("阿狸，第 4 排第 7 格")).toBeTruthy();
  fireEvent.click(entry.getByText("复制阵容码"));
  expect(writeText).toHaveBeenCalledWith("latecode");
  expect(await entry.findByText("已复制")).toBeTruthy();
  fireEvent.click(entry.getByText("前期", { selector: "button" }));
  expect(entry.getByLabelText("盖伦，第 1 排第 2 格")).toBeTruthy();
  fireEvent.click(entry.getByText("复制阵容码"));
  expect(writeText).toHaveBeenLastCalledWith("earlycode");
  vi.unstubAllGlobals();
});

test("puts the coach first, then the engine's word, and keeps the reasons for combat", () => {
  const todo: Todo[] = [{ kind: "level", text: "升 5 级，花 4 金" }, { kind: "roll", text: "可以搜牌，阿狸两星就停" }];
  const answered = { ...coach, status: "done" as const, label: "3-2", directive: "上阿狸", reasons: ["- 伤害够 [攻略#1]"] };
  const at = (label: string, phase: "planning" | "combat", moments: State["advice"]["moments"] = []) => {
    const now = state(label);
    return { ...now, view: { ...now.view, round: { ...now.view.round!, label, phase } }, advice: { ...now.advice, todo, moments } };
  };
  const { update } = setup({ coach: answered, state: at("3-2", "planning") });
  const panel = () => within(screen.getByRole("region", { name: "教练" }));
  expect(panel().getByRole("heading").textContent).toBe("上阿狸");
  expect(panel().getByText("升 5 级，花 4 金")).toBeTruthy();
  expect(panel().getByText("伤害够").closest("details")!.open).toBe(false);
  update({ coach: answered, state: at("3-2", "combat") });
  expect(panel().getByText("伤害够").closest("details")!.open).toBe(true);
  // The roll card says it already.
  const roll = { kind: "roll" as const, level: 8, levelFirst: false, units: [], fallback: null };
  update({ coach: answered, state: at("3-2", "planning", [roll]) });
  expect(panel().queryByText("可以搜牌，阿狸两星就停")).toBeNull();
  // A new round, and the coach is still thinking about it.
  update({ coach: { ...answered, id: 2, label: "3-3", status: "thinking", directive: null, reasons: [] }, state: at("3-3", "planning") });
  expect(panel().getByRole("heading").textContent).toBe("升 5 级，花 4 金");
  expect(panel().getByText(/教练思考中/)).toBeTruthy();
  update({ coach: answered, state: at("3-3", "planning") });
  expect(panel().getByRole("heading").textContent).toBe("升 5 级，花 4 金");
  expect(panel().getByText("3-2 的建议：上阿狸")).toBeTruthy();
});

test("opens and reads the guides folder again from the desktop window, on the library page", () => {
  const { send } = setup({ hello: { ...hello, catalog: { ...hello.catalog, libraries: [{ id: "builtin", name: "自带攻略库", kind: "builtin", active: true, guides: [] }] } } });
  click("设置");
  click("管理攻略库");
  expect(screen.getByRole("button", { name: "攻略库", current: "page" })).toBeTruthy();
  click("打开攻略库文件夹");
  click("重新读取");
  expect(send.mock.calls.slice(-2)).toEqual([[{ type: "guides", action: "open" }], [{ type: "guides", action: "reload" }]]);
});

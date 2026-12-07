// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/preact";
import { afterEach, expect, test, vi } from "vitest";
import type { BenchUnit, ClientMessage, CoachView, LlmSettingsView, Piece, ServerMessage } from "@tft-master/core";
import { App } from "./app.tsx";

afterEach(cleanup);

const ahri = { id: "DA_Ahri19", name: "阿狸", initials: "al", pinyin: "ali", en: "ahri", cost: 1, traits: ["法师"], image: null };
const garen = { id: "Garen", name: "盖伦", initials: "gl", pinyin: "gailun", en: "garen", cost: 2, traits: ["斗士"], image: null };
const hello: Extract<ServerMessage, { type: "hello" }> = { type: "hello", catalog: { version: "16.23", units: [ahri, garen], items: [] }, secondScreenUrl: null };
const equipped = { unitId: garen.id, star: 1, items: ["Sword"] };
const fox = { unitId: ahri.id, star: 1, items: [] };

function state(label = "2-1", units: Piece[] = [equipped], bench: BenchUnit[] = []): Extract<ServerMessage, { type: "state" }> {
  return {
    type: "state",
    view: {
      round: { label, index: 1, phase: "planning" },
      health: 95, standing: null, gold: null, level: null,
      board: { units, current: true, round: 1, source: "file" }, bench,
    },
    advice: { matches: [], traits: [], targetUnitIds: [] },
  };
}

const click = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const benchUnit = (key: string, status: BenchUnit["status"], unitId = ahri.id): BenchUnit =>
  ({ key, status, unitId, star: 1 });

function setup(snapshot: ReturnType<typeof state> | null = state()) {
  const send = vi.fn<(message: ClientMessage) => void>();
  const props = { hello, coach: null, settings: null, connected: true, send };
  return { send, props, ...render(<App {...props} state={snapshot} />) };
}

test("updates the round and board when the replay advances", () => {
  const { props, rerender } = setup();
  expect(screen.getByText("2-1")).toBeTruthy();
  expect(screen.getByText("盖伦")).toBeTruthy();
  rerender(<App {...props} state={state("2-2", [fox])} />);
  expect(screen.getByText("2-2")).toBeTruthy();
  expect(screen.queryByText("2-1")).toBeNull();
  expect(screen.queryByText("盖伦")).toBeNull();
  expect(screen.getByText("阿狸")).toBeTruthy();
});

test("confirms three purchase hints in one tap and routes individual decisions by key", () => {
  const { send, container } = setup(state("2-1", [], ["b1", "b2", "b3"].map((key) => benchUnit(key, "inferred"))));
  const rows = container.querySelectorAll<HTMLElement>(".pend");
  expect(rows).toHaveLength(3);
  click("全部 ✓");
  expect(send.mock.calls).toEqual([[{ type: "manual", action: { kind: "confirmAll" } }]]);
  fireEvent.click(within(rows[1]!).getByRole("button", { name: "✓" }));
  fireEvent.click(within(rows[2]!).getByRole("button", { name: "✗" }));
  expect(send.mock.calls.slice(1)).toEqual([[{ type: "manual", action: { kind: "confirm", key: "b2" } }], [{ type: "manual", action: { kind: "remove", key: "b3" } }]]);
});

test("adds a two-star bench unit with two clicks, typing and Enter and retains input focus", () => {
  const { send, container } = setup();
  const clicks = vi.fn();
  container.addEventListener("click", clicks);
  click("＋ 录入备战席");
  const input = screen.getByRole<HTMLInputElement>("textbox", { name: "搜索英雄" });
  expect(document.activeElement).toBe(input);
  // A real click moves focus to the button; the search box must get it back.
  screen.getByText("2★").focus();
  click("2★");
  expect(document.activeElement).toBe(input);
  fireEvent.input(input, { target: { value: "al" } });
  expect(send).not.toHaveBeenCalled();
  fireEvent.keyDown(input, { key: "Enter" });
  expect(clicks).toHaveBeenCalledTimes(2);
  expect(send.mock.calls).toEqual([[{ type: "manual", action: { kind: "addBench", unitId: ahri.id, star: 2 } }]]);
  expect(input.value).toBe("");
  expect(document.activeElement).toBe(input);
  fireEvent.keyDown(input, { key: "Escape" });
  expect(screen.queryByRole("textbox", { name: "搜索英雄" })).toBeNull();
});

test("appends a drawer pick to the current board", () => {
  const { send } = setup();
  click("＋ 录入场上");
  click("2★");
  const input = screen.getByRole("textbox", { name: "搜索英雄" });
  fireEvent.input(input, { target: { value: "al" } });
  fireEvent.keyDown(input, { key: "Enter" });
  expect(send.mock.calls).toEqual([[{ type: "manual", action: { kind: "setBoard", units: [equipped, { ...fox, star: 2 }] } }]]);
});

test("removes a sold bench unit in one tap and confirms an unknown unit", () => {
  const { send } = setup(state("2-1", [], [benchUnit("b1", "confirmed"), benchUnit("b2", "unknown", garen.id)]));
  click("移除 阿狸");
  expect(send.mock.calls).toEqual([[{ type: "manual", action: { kind: "remove", key: "b1" } }]]);
  expect(screen.getByText("去向未知")).toBeTruthy();
  click("确认 盖伦");
  expect(send).toHaveBeenLastCalledWith({ type: "manual", action: { kind: "confirm", key: "b2" } });
});

test("edits bench and board stars and preserves board items", () => {
  const { send } = setup(state("2-1", [equipped, { ...fox, unitId: "Other" }], [benchUnit("b1", "confirmed")]));
  click(/^阿狸/);
  click("3★");
  expect(send).toHaveBeenLastCalledWith({ type: "manual", action: { kind: "setStar", key: "b1", star: 3 } });
  click(/^盖伦/);
  click("2★");
  expect(send).toHaveBeenLastCalledWith({
    type: "manual", action: { kind: "setBoard", units: [{ ...equipped, star: 2 }, { ...fox, unitId: "Other" }] },
  });
});

test("sets data-ready after rendering the first state", () => {
  const mount = document.createElement("div");
  mount.id = "app";
  document.body.append(mount);
  try {
    const props = { hello, coach: null, settings: null, connected: true, send: vi.fn() };
    const { rerender } = render(<App {...props} state={null} />, { container: mount });
    expect(mount.dataset.ready).toBeUndefined();
    rerender(<App {...props} state={state()} />);
    expect(mount.dataset.ready).toBe("true");
    expect(screen.getByText("2-1")).toBeTruthy();
  } finally {
    cleanup();
    mount.remove();
  }
});

const settings: LlmSettingsView = {
  configured: true, editable: true, baseUrl: "https://example.test", model: "example",
  thinking: true, autoAsk: true, keySource: "stored",
};
const coach: CoachView = {
  id: 1, label: "4-2", question: "接下来怎么打？", status: "thinking", text: "",
  directive: null, reasons: [], expand: null, problems: [], rewritten: false,
  error: null, firstTokenSeconds: null, totalSeconds: null,
};

test("shows the thinking counter and streams raw text until the directive is parsed", () => {
  const { props, rerender } = setup();
  rerender(<App {...props} state={state()} settings={settings} coach={coach} />);
  expect(screen.getByText("教练思考中… 0 秒")).toBeTruthy();
  expect(screen.getByText("问（4-2）：接下来怎么打？")).toBeTruthy();
  rerender(<App {...props} state={state()} settings={settings}
    coach={{ ...coach, status: "streaming", text: "暂存金币\n补充内容" }} />);
  expect(screen.getByText("暂存金币")).toBeTruthy();
  expect(screen.queryByText("补充内容")).toBeNull();
});

test.each(["streaming", "done"] as const)("shows the %s directive and folds coach details", (status) => {
  const answer: CoachView = {
    ...coach, status, directive: "暂存金币", reasons: ["保留利息"], expand: "等下一轮刷新",
    firstTokenSeconds: 1, totalSeconds: 2.5,
    problems: [{ code: "example", message: "金币不足" }],
  };
  render(<App hello={hello} state={state()} settings={settings} coach={answer} connected send={vi.fn()} />);
  expect(screen.getByText("▸ 教练：暂存金币")).toBeTruthy();
  expect(screen.getByText("⚠ 金币不足")).toBeTruthy();
  expect(screen.queryByText("保留利息")).toBeNull();
  click(/^为什么/);
  for (const line of ["保留利息", "展开", "等下一轮刷新", "首字 1.0 秒 · 完成 2.5 秒"]) {
    expect(screen.getByText(line)).toBeTruthy();
  }
});

test("shows rewrite progress, the rewritten tag, and errors", () => {
  const { props, rerender } = setup();
  rerender(<App {...props} state={state()} coach={{ ...coach, status: "rewriting" }} />);
  expect(screen.getByText("引擎发现问题，正在重写…")).toBeTruthy();
  rerender(<App {...props} state={state()} coach={{ ...coach, status: "done", rewritten: true }} />);
  expect(screen.getByText("已按引擎校验重写")).toBeTruthy();
  rerender(<App {...props} state={state()} coach={{ ...coach, status: "error", error: "请求失败" }} />);
  expect(screen.getByText("教练出错：请求失败")).toBeTruthy();
});

test.each([true, false])("shows the unconfigured state with editable=%s", (editable) => {
  const { props, rerender } = setup();
  rerender(<App {...props} state={state()} settings={{ ...settings, configured: false, editable }} />);
  expect(screen.getByText("教练未配置")).toBeTruthy();
  expect(screen.getByRole<HTMLInputElement>("textbox", { name: "追问教练" }).disabled).toBe(true);
  if (editable) {
    click("设置");
    expect(screen.getByLabelText("API Key")).toBeTruthy();
  } else {
    expect(screen.queryByRole("button", { name: /设置/ })).toBeNull();
    expect(screen.queryByLabelText("API Key")).toBeNull();
  }
});

test("sends trimmed follow-ups by Enter and click, ignores IME and empty input, and clears on send", () => {
  const { props, send, rerender } = setup();
  rerender(<App {...props} state={state()} settings={settings} />);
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
  rerender(<App {...props} state={state()} settings={settings} connected={false} />);
  expect(input.disabled).toBe(true);
});

test("saves settings with an optional key and clears it on save", () => {
  const { props, send, rerender } = setup();
  rerender(<App {...props} state={state()} settings={settings} />);
  const expected = { type: "setLlm", baseUrl: settings.baseUrl, model: settings.model, thinking: true, autoAsk: true };
  click("教练设置");
  click("保存");
  expect(send).toHaveBeenLastCalledWith(expected);
  expect(screen.queryByLabelText("API Key")).toBeNull();
  click("教练设置");
  const input = screen.getByLabelText<HTMLInputElement>("API Key");
  expect(input.placeholder).toBe("已保存（留空不修改）");
  expect(input.type).toBe("password");
  fireEvent.input(input, { target: { value: "fixture-key" } });
  fireEvent.click(screen.getByRole("checkbox", { name: "每个备战阶段自动提问" }));
  click("保存");
  expect(send).toHaveBeenLastCalledWith({ ...expected, autoAsk: false, apiKey: "fixture-key" });
  click("教练设置");
  expect(screen.getByLabelText<HTMLInputElement>("API Key").value).toBe("");
});

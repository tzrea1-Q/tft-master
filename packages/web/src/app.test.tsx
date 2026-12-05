// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/preact";
import { afterEach, expect, test, vi } from "vitest";
import type { BenchUnit, ManualAction, Piece, ServerMessage } from "@tft-master/core";
import { App } from "./app.tsx";

afterEach(cleanup);

const ahri = { id: "DA_Ahri19", name: "阿狸", initials: "al", pinyin: "ali", en: "ahri", cost: 1, traits: ["法师"], image: null };
const garen = { id: "Garen", name: "盖伦", initials: "gl", pinyin: "gailun", en: "garen", cost: 2, traits: ["斗士"], image: null };
const hello: Extract<ServerMessage, { type: "hello" }> = { type: "hello", catalog: { version: "16.23", units: [ahri, garen] }, secondScreenUrl: null };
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
  const send = vi.fn<(action: ManualAction) => void>();
  const props = { hello, connected: true, send };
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
  expect(send.mock.calls).toEqual([[{ kind: "confirmAll" }]]);
  fireEvent.click(within(rows[1]!).getByRole("button", { name: "✓" }));
  fireEvent.click(within(rows[2]!).getByRole("button", { name: "✗" }));
  expect(send.mock.calls.slice(1)).toEqual([[{ kind: "confirm", key: "b2" }], [{ kind: "remove", key: "b3" }]]);
});

test("adds a two-star bench unit with two clicks, typing and Enter and retains input focus", () => {
  const { send, container } = setup();
  const clicks = vi.fn();
  container.addEventListener("click", clicks);
  click("＋ 录入备战席");
  const input = screen.getByRole<HTMLInputElement>("textbox");
  expect(document.activeElement).toBe(input);
  // A real click moves focus to the button; the search box must get it back.
  screen.getByText("2★").focus();
  click("2★");
  expect(document.activeElement).toBe(input);
  fireEvent.input(input, { target: { value: "al" } });
  expect(send).not.toHaveBeenCalled();
  fireEvent.keyDown(input, { key: "Enter" });
  expect(clicks).toHaveBeenCalledTimes(2);
  expect(send.mock.calls).toEqual([[{ kind: "addBench", unitId: ahri.id, star: 2 }]]);
  expect(input.value).toBe("");
  expect(document.activeElement).toBe(input);
  fireEvent.keyDown(input, { key: "Escape" });
  expect(screen.queryByRole("textbox")).toBeNull();
});

test("appends a drawer pick to the current board", () => {
  const { send } = setup();
  click("＋ 录入场上");
  click("2★");
  const input = screen.getByRole("textbox");
  fireEvent.input(input, { target: { value: "al" } });
  fireEvent.keyDown(input, { key: "Enter" });
  expect(send.mock.calls).toEqual([[{ kind: "setBoard", units: [equipped, { ...fox, star: 2 }] }]]);
});

test("removes a sold bench unit in one tap and confirms an unknown unit", () => {
  const { send } = setup(state("2-1", [], [benchUnit("b1", "confirmed"), benchUnit("b2", "unknown", garen.id)]));
  click("移除 阿狸");
  expect(send.mock.calls).toEqual([[{ kind: "remove", key: "b1" }]]);
  expect(screen.getByText("去向未知")).toBeTruthy();
  click("确认 盖伦");
  expect(send).toHaveBeenLastCalledWith({ kind: "confirm", key: "b2" });
});

test("edits bench and board stars and preserves board items", () => {
  const { send } = setup(state("2-1", [equipped, { ...fox, unitId: "Other" }], [benchUnit("b1", "confirmed")]));
  click(/^阿狸/);
  click("3★");
  expect(send).toHaveBeenLastCalledWith({ kind: "setStar", key: "b1", star: 3 });
  click(/^盖伦/);
  click("2★");
  expect(send).toHaveBeenLastCalledWith({
    kind: "setBoard", units: [{ ...equipped, star: 2 }, { ...fox, unitId: "Other" }],
  });
});

test("sets data-ready after rendering the first state", () => {
  const mount = document.createElement("div");
  mount.id = "app";
  document.body.append(mount);
  try {
    const props = { hello, connected: true, send: vi.fn() };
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

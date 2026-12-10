// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/preact";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Catalog, ClientMessage, ReviewFacts, ReviewGameView, ServerMessage } from "@tft-master/core";
import { ReviewPage } from "./review.tsx";

afterEach(cleanup);
beforeEach(() => localStorage.clear());

const ahri = { id: "DA_Ahri19", name: "阿狸", initials: "al", pinyin: "ali", en: "ahri", cost: 4, traits: [], image: null };
const garen = { id: "DA_Garen19", name: "盖伦", initials: "gl", pinyin: "gailun", en: "garen", cost: 2, traits: [], image: null };
const guide = (id: string, name: string) => ({
  id, name, grade: null, tempo: "", difficulty: null, stats: null, updatedAt: "", late: [], early: [], codes: {},
  augments: { recommended: [], alternatives: [] }, needsAugment: [], gear: [], notes: [],
});
const catalog: Catalog = {
  version: "16.23", units: [ahri, garen], items: [], augments: {}, library: null, libraries: [],
  guides: [guide("A", "【狐狸阵】4法师"), guide("B", "【盖伦阵】斗士")],
};
const games: ReviewGameView[] = [
  { id: 7, source: "live", startedAt: Date.UTC(2026, 11, 9, 12), endedAt: 1, placement: 6, lastLabel: "5-3", lineupId: "A", lineupName: "【狐狸阵】4法师" },
  { id: 8, source: "replay", startedAt: Date.UTC(2026, 11, 8, 12), endedAt: null, placement: null, lastLabel: null, lineupId: null, lineupName: null },
];
const at = (roundIndex: number, label: string) => ({ roundIndex, label });
const facts: ReviewFacts = {
  gameId: 7, placement: 6, lastLabel: "5-3",
  opponents: [{ n: 1, name: "路人甲" }, { n: 2, name: "路人乙" }],
  rounds: [
    { at: at(4, "2-1"), health: 100, standing: 4, level: 4, gold: 10, lineupId: null, lost: 0, result: "win" },
    { at: at(20, "4-1"), health: 61, standing: 5, level: 7, gold: 51, lineupId: "A", lost: 0, result: "win" },
    { at: at(21, "4-2"), health: 61, standing: 6, level: 7, gold: 52, lineupId: "A", lost: 14, result: "loss" },
  ],
  opening: { at: at(4, "2-1"), pairs: [{ unitId: ahri.id, copies: 3 }], items: [], augments: [], routes: [{ lineupId: "A", kind: "fast", score: 42, reasons: ["阿狸2星"] }] },
  lineup: {
    played: "A", changes: [{ at: at(21, "4-2"), from: "B", to: "A" }], since: at(21, "4-2"),
    signal: { at: at(21, "4-2"), lineupId: "A", rivals: [1], contested: true, keys: [{ unitId: ahri.id, pool: 10, mine: 3, others: [{ n: 1, copies: 3 }] }] },
    better: { at: at(21, "4-2"), lineupId: "B", score: 62, playedScore: 87, keep: [garen.id], drop: [ahri.id] },
    later: { at: at(25, "5-3"), lineupId: "A", rivals: [1, 2], contested: true, keys: [] },
    lobby: [{ n: 2, standing: 1, lineupId: "B", ratio: 1 }, { n: 0, standing: 6, lineupId: "A", ratio: 1 }],
  },
  keyRounds: [{
    at: at(20, "4-1"), why: ["streak", "window"], lost: 0,
    did: { bought: [], skipped: [garen.id], added: [], removed: [], starred: [], level: [7, 7], gold: [40, 51], lineup: ["A", "A"] },
    said: { todo: ["升 8 级，花 48 金"], mustBuy: [garen.id], coach: ["升 8 级"] },
  }],
  missing: ["augments"],
};

function setup(answers: { review?: Extract<ServerMessage, { type: "review" }>; frame?: Extract<ServerMessage, { type: "reviewFrame" }> } = {}) {
  const sent: ClientMessage[] = [];
  const send = vi.fn((m: ClientMessage) => sent.push(m));
  const props = {
    games, review: answers.review ?? null, frame: answers.frame ?? null, diagnosis: null as Extract<ServerMessage, { type: "reviewDiagnosis" }> | null,
    answers: [] as Extract<ServerMessage, { type: "reviewAnswer" }>[], catalog, connected: true, send,
  };
  const view = render(<ReviewPage {...props} />);
  return { sent, rerender: (more: Partial<typeof props>) => view.rerender(<ReviewPage {...props} {...more} />) };
}

test("asks for the games, lists them, and asks for the facts of the one opened", () => {
  const { sent } = setup();
  expect(sent[0]).toEqual({ type: "review", action: "list" });
  expect(screen.getByText("狐狸阵")).toBeTruthy();
  expect(screen.getByText(/回放 · 没打完/)).toBeTruthy();
  fireEvent.click(screen.getByText("狐狸阵"));
  expect(sent.at(-1)).toEqual({ type: "review", action: "open", gameId: 7 });
  expect(screen.getByText("正在计算…")).toBeTruthy();
});

test("shows the contest that could be seen apart from what came later, and opens a round", () => {
  const { sent, rerender } = setup();
  fireEvent.click(screen.getByText("狐狸阵"));
  rerender({ review: { type: "review", gameId: 7, facts, reason: null, diagnosis: null, canWrite: false, chat: [] } });
  expect(screen.getByText("当时看得到的")).toBeTruthy();
  expect(screen.getByText("事后才知道的")).toBeTruthy();
  expect(screen.getByText(/在玩这套：路人甲$/)).toBeTruthy();
  expect(screen.getByText(/必买没买 盖伦/)).toBeTruthy();
  expect(screen.getByText(/没升级（7 级）/)).toBeTruthy();
  expect(screen.getByText(/没录入海克斯/)).toBeTruthy();

  fireEvent.click(screen.getAllByText("4-1")[0]!);
  expect(sent.at(-1)).toEqual({ type: "review", action: "frame", gameId: 7, roundIndex: 20 });
  rerender({
    review: { type: "review", gameId: 7, facts, reason: null, diagnosis: null, canWrite: false, chat: [] },
    frame: { type: "reviewFrame", gameId: 7, frame: {
      at: at(20, "4-1"), health: 61, standing: 5, level: 7, gold: 51, board: [{ unitId: ahri.id, star: 2, items: [] }], bench: [],
      lineupId: "A", todo: [], coach: [], opponents: [{ n: 1, health: 40, standing: 7, board: [{ unitId: ahri.id, star: 2, items: [] }] }],
    } },
  });
  expect(screen.getByLabelText("这回合的场上").textContent).toContain("路人甲");
});

test("shows opponents as 对手 n when asked, and remembers it", () => {
  const { rerender } = setup();
  fireEvent.click(screen.getByText("狐狸阵"));
  rerender({ review: { type: "review", gameId: 7, facts, reason: null, diagnosis: null, canWrite: false, chat: [] } });
  fireEvent.click(screen.getByLabelText("匿名显示"));
  expect(screen.queryByText(/路人甲/)).toBeNull();
  expect(screen.getByText(/在玩这套：对手 1$/)).toBeTruthy();
  expect(localStorage.getItem("tftm.review.anonymous")).toBe("1");
});

test("says why a game cannot be reviewed", () => {
  const { rerender } = setup();
  fireEvent.click(screen.getByText("狐狸阵"));
  rerender({ review: { type: "review", gameId: 7, facts: null, reason: "这局是旧版本记录的，回合对不上，不能复盘", diagnosis: null, canWrite: false, chat: [] } });
  expect(screen.getByText(/旧版本记录的/)).toBeTruthy();
});

test("shows the coach's diagnosis with the rounds it cites to open, and lets it be written again", () => {
  const { sent, rerender } = setup();
  fireEvent.click(screen.getByText("狐狸阵"));
  const done = { status: "done" as const, diagnosis: ["定阵：[4-2] 对手 1 也在玩阿狸，该转"], lessons: ["[4-2 事后看] 撞车就转"], problems: ["这局没有 9-9 这个回合"], error: null, createdAt: 1 };
  rerender({ review: { type: "review", gameId: 7, facts, reason: null, diagnosis: done, canWrite: true, chat: [] } });
  const notes = screen.getByLabelText("诊断");
  expect(notes.textContent).toContain("路人甲 也在玩阿狸");
  // A round with a note opens as well, and keeps the note.
  expect(notes.textContent).toContain("4-2 事后看 撞车就转");
  expect(within(notes).getAllByText("4-2")).toHaveLength(2);
  expect(notes.textContent).toContain("有 1 处和事实对不上");
  fireEvent.click(within(notes).getAllByText("4-2")[0]!);
  expect(sent.at(-1)).toEqual({ type: "review", action: "frame", gameId: 7, roundIndex: 21 });
  fireEvent.click(within(notes).getByText("重新生成"));
  expect(sent.at(-1)).toEqual({ type: "review", action: "diagnose", gameId: 7 });

  // While it is written again, what has come so far shows.
  rerender({
    review: { type: "review", gameId: 7, facts, reason: null, diagnosis: done, canWrite: true, chat: [] },
    diagnosis: { type: "reviewDiagnosis", gameId: 7, diagnosis: { ...done, status: "writing", diagnosis: ["[4-1] 没升级"], lessons: [], problems: [], createdAt: null } },
  });
  expect(screen.getByLabelText("诊断").textContent).toContain("正在写…");
  expect(screen.getByLabelText("诊断").textContent).toContain("没升级");
});

test("says where the diagnosis would come from without an LLM", () => {
  const { rerender } = setup();
  fireEvent.click(screen.getByText("狐狸阵"));
  rerender({ review: { type: "review", gameId: 7, facts, reason: null, diagnosis: null, canWrite: false, chat: [] } });
  expect(screen.getByLabelText("诊断").textContent).toContain("配好 LLM");
  expect(screen.queryByText("重新生成")).toBeNull();
});

test("asks about the game and shows the answer as it comes, one question at a time", () => {
  const { sent, rerender } = setup();
  fireEvent.click(screen.getByText("狐狸阵"));
  const chat = [{ id: 1, question: "为什么第 6？", status: "done" as const, answer: "[4-1] 没升级", problems: [], error: null }];
  const review = { type: "review" as const, gameId: 7, facts, reason: null, diagnosis: null, canWrite: true, chat };
  rerender({ review });
  const box = screen.getByLabelText("追问");
  expect(box.textContent).toContain("为什么第 6？");
  fireEvent.input(screen.getByLabelText("追问这局"), { target: { value: " 4-2 该转吗？ " } });
  fireEvent.keyDown(screen.getByLabelText("追问这局"), { key: "Enter" });
  expect(sent.at(-1)).toEqual({ type: "review", action: "ask", gameId: 7, question: "4-2 该转吗？" });

  rerender({ review, answers: [{ type: "reviewAnswer", gameId: 7, qa: { id: 99, question: "4-2 该转吗？", status: "writing", answer: "对手 1 已经", problems: [], error: null } }] });
  expect(screen.getByLabelText("追问").textContent).toContain("路人甲 已经");
  expect((screen.getByLabelText("追问这局") as HTMLInputElement).disabled).toBe(true);
});

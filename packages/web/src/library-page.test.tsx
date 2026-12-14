// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/preact";
import { afterEach, expect, test } from "vitest";
import type { Catalog, ClientMessage, GuideView, LibraryListing, ServerMessage } from "@tft-master/core";
import type { LibraryReply } from "./app.tsx";
import { LibraryPage } from "./library-page.tsx";

afterEach(cleanup);

const ahri = { id: "DA_Ahri", name: "阿狸", initials: "al", pinyin: "ali", en: "ahri", cost: 4, traits: [], image: null };
const garen = { id: "DA_Garen", name: "盖伦", initials: "gl", pinyin: "gailun", en: "garen", cost: 2, traits: [], image: null };
const guide = (id: string, name: string, more: Partial<GuideView> = {}): GuideView => ({
  id, name, grade: null, tempo: "速升 8 级", difficulty: null, stats: null, updatedAt: "", late: [], early: [], codes: {},
  augments: { recommended: [], alternatives: [] }, needsAugment: [], gear: [], notes: [], ...more,
});
const builtin: LibraryListing = { id: "builtin", name: "自带攻略库", kind: "builtin", active: false, guides: [guide("1", "官方阿狸"), guide("2", "官方盖伦", { grade: "A" })] };
const mine: LibraryListing = {
  id: "mine", name: "冲分", kind: "custom", active: true,
  guides: [guide("1", "官方阿狸", { origin: { mode: "copy", outdated: true } }), guide("9", "我的薇恩", { late: [{ unitId: garen.id, star: 2, items: [], carry: false }] })],
};
const other: LibraryListing = { id: "other", name: "试试", kind: "custom", active: false, guides: [] };
const catalog: Catalog = {
  version: "1", units: [ahri, garen], items: [{ id: "DA_Rod", name: "大棒", image: null }],
  augments: { DA_Solo: { name: "独奏", tier: 2, initials: "dz", pinyin: "duzou" } }, library: null, libraries: [builtin, mine, other], guides: mine.guides,
};

function page(editable = true) {
  const sent: ClientMessage[] = [];
  const props = { catalog, byId: new Map([ahri, garen].map((u) => [u.id, u])), editable, connected: true, locked: null, act: () => {}, send: (m: ClientMessage) => sent.push(m) };
  const { rerender } = render(<LibraryPage {...props} reply={null} />);
  let seq = 0;
  const answer = (message: LibraryReply["message"]) => rerender(<LibraryPage {...props} reply={{ seq: ++seq, message }} />);
  return { sent, answer };
}
const done = (action: string, ok = true, error: string | null = null): Extract<ServerMessage, { type: "libraryDone" }> =>
  ({ type: "libraryDone", action, ok, error, lineupId: null });
const lineups = () => within(screen.getByRole("region", { name: "阵容列表" }));

test("finds lineups by name or unit, grade and origin", () => {
  page();
  fireEvent.input(screen.getByLabelText("按名字或弈子找"), { target: { value: "gl" } });
  expect(lineups().queryByText("官方阿狸")).toBeNull();
  expect(lineups().getByText("我的薇恩")).toBeTruthy();
  fireEvent.input(screen.getByLabelText("按名字或弈子找"), { target: { value: "" } });
  fireEvent.change(screen.getByLabelText("来源"), { target: { value: "copy" } });
  expect(lineups().getByText("官方阿狸")).toBeTruthy();
  expect(lineups().queryByText("我的薇恩")).toBeNull();
  expect(lineups().getByText("1 / 2 套")).toBeTruthy();
});

test("copies, moves, duplicates and takes out the user's lineups, and says how it went", () => {
  const { sent, answer } = page();
  fireEvent.click(lineups().getByText("我的薇恩"));
  fireEvent.click(screen.getByText("复制一份"));
  answer(done("duplicate"));
  expect(screen.getByRole("status").textContent).toBe("复制了一份");
  fireEvent.click(screen.getByText("移到「试试」"));
  answer(done("transfer", false, "那个库里已经有编号 9 的阵容"));
  expect(screen.getByRole("status").textContent).toBe("那个库里已经有编号 9 的阵容");
  window.confirm = () => true;
  fireEvent.click(lineups().getByText("删除"));
  expect(sent).toEqual([
    { type: "library", action: "duplicate", id: "mine", lineupId: "9" },
    { type: "library", action: "transfer", id: "mine", lineupId: "9", to: "other", mode: "move" },
    { type: "library", action: "drop", id: "mine", lineupId: "9" },
  ]);
});

test("takes a built-in lineup into one's own library, and compares a copy with the new version", () => {
  const { sent } = page();
  fireEvent.click(lineups().getByText("官方阿狸"));
  fireEvent.click(screen.getByText("换成自带库的新版本"));
  expect(screen.getByText("对照自带库的新版本")).toBeTruthy();
  fireEvent.change(screen.getByLabelText("看哪个攻略库"), { target: { value: "builtin" } });
  fireEvent.click(lineups().getByText("官方盖伦"));
  fireEvent.click(screen.getByText("引用到「冲分」"));
  expect(sent).toEqual([
    { type: "library", action: "update", id: "mine", lineupId: "1" },
    { type: "library", action: "add", id: "mine", lineupId: "2", mode: "ref" },
  ]);
});

test("edits a lineup, saves it and goes back to the list once it is saved", () => {
  const { sent, answer } = page();
  fireEvent.click(lineups().getByText("我的薇恩"));
  fireEvent.click(screen.getByText("编辑"));
  expect(sent.at(-1)).toEqual({ type: "library", action: "get", id: "mine", lineupId: "9" });
  expect(screen.getByText("正在读这套阵容…")).toBeTruthy();
  answer({ type: "libraryGuide", id: "mine", lineupId: "9", guide: { id: "9", name: "我的薇恩", units: [{ unit: "DA_Garen", star: 2 }], provenance: { board: { confidence: "extracted", source: 0 } } } });
  const editor = within(screen.getByRole("article", { name: "编辑我的薇恩" }));
  fireEvent.input(editor.getByLabelText("名字"), { target: { value: "我的盖伦" } });
  fireEvent.click(editor.getByRole("button", { name: "保存" }));
  expect(sent.at(-1)).toEqual({ type: "library", action: "put", id: "mine", guide: {
    id: "9", name: "我的盖伦", units: [{ unit: "DA_Garen", star: 2 }],
    provenance: { board: { confidence: "extracted", source: 0 }, identity: { confidence: "confirmed" } },
  } });
  expect(editor.getByRole("button", { name: "正在保存…" })).toBeTruthy();
  answer(done("put", false, "没有这个弈子：x"));
  expect(screen.getByRole("alert").textContent).toBe("没有这个弈子：x");
  fireEvent.click(editor.getByRole("button", { name: "保存" }));
  answer(done("put"));
  expect(screen.queryByRole("article")).toBeNull();
  expect(screen.getByRole("status").textContent).toBe("存好了");
});

test("makes a new lineup in the library, and asks before leaving one unsaved", () => {
  const { sent } = page();
  fireEvent.click(screen.getByText("新建阵容"));
  const editor = within(screen.getByRole("article", { name: "编辑新阵容" }));
  expect(editor.getByRole("button", { name: "保存" }).hasAttribute("disabled")).toBe(true);
  fireEvent.input(editor.getByLabelText("名字"), { target: { value: "新的" } });
  fireEvent.input(editor.getByLabelText("加弈子"), { target: { value: "ali" } });
  fireEvent.click(editor.getByRole("button", { name: /阿狸/ }));
  fireEvent.click(editor.getByRole("button", { name: "保存" }));
  expect(sent.at(-1)).toMatchObject({ type: "library", action: "put", id: "mine", guide: { name: "新的", units: [{ unit: "DA_Ahri", star: 2 }] } });
  let asked = false;
  window.confirm = () => { asked = true; return false; };
  fireEvent.click(editor.getByRole("button", { name: "返回" }));
  expect(asked).toBe(true);
  expect(screen.getByRole("article")).toBeTruthy();
});

test("saves and reads library files, and changes nothing from a phone", () => {
  const { sent } = page();
  fireEvent.click(screen.getAllByText("导出")[0]!);
  fireEvent.click(screen.getByText("从文件导入一个库"));
  expect(sent).toEqual([{ type: "library", action: "export", id: "builtin" }, { type: "library", action: "importFile" }]);
  cleanup();
  page(false);
  fireEvent.click(lineups().getByText("我的薇恩"));
  expect(screen.queryByText("编辑")).toBeNull();
  expect(screen.queryByText("新建")).toBeNull();
  expect(screen.queryByRole("region", { name: "导入攻略" })).toBeNull();
});

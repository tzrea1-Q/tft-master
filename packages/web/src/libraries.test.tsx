// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/preact";
import { afterEach, expect, test } from "vitest";
import type { Catalog, ClientMessage, GuideView, LibraryListing } from "@tft-master/core";
import { LibraryBrowser, LibraryManager } from "./libraries.tsx";

afterEach(cleanup);

const guide = (id: string, name: string, more: Partial<GuideView> = {}): GuideView => ({
  id, name, grade: null, tempo: "速升 8 级", difficulty: null, stats: null, updatedAt: "", late: [], early: [], codes: {},
  augments: { recommended: [], alternatives: [] }, needsAugment: [], gear: [], notes: [], ...more,
});
const builtin: LibraryListing = { id: "builtin", name: "自带攻略库", kind: "builtin", active: false, guides: [guide("1", "官方阿狸"), guide("2", "官方盖伦")] };
const mine: LibraryListing = {
  id: "mine", name: "冲分", kind: "custom", active: true,
  guides: [guide("1", "官方阿狸", { origin: { mode: "copy", outdated: true } }), guide("9", "我的薇恩")],
};
const catalog = (libraries: LibraryListing[]): Catalog => ({
  version: "1", units: [], items: [], augments: {}, library: null, libraries,
  guides: libraries.find((l) => l.active)?.guides ?? [],
});

function browse(libraries: LibraryListing[], editable = true) {
  const sent: ClientMessage[] = [];
  render(<LibraryBrowser catalog={catalog(libraries)} byId={new Map()} locked={null} disabled={false} editable={editable}
    act={() => {}} send={(m) => sent.push(m)} />);
  return sent;
}

test("shows the library in use, and another on asking, to be used instead", () => {
  const sent = browse([builtin, mine]);
  expect(screen.getByText("我的薇恩")).toBeTruthy();
  expect(screen.getByText(/复制自带库 · 自带库有更新/)).toBeTruthy();
  fireEvent.change(screen.getByLabelText("看哪个攻略库"), { target: { value: "builtin" } });
  expect(screen.getByText("官方盖伦")).toBeTruthy();
  fireEvent.click(screen.getByText("用这个库"));
  expect(sent).toEqual([{ type: "library", action: "activate", id: "builtin" }]);
});

test("takes a built-in lineup into one's own library, as a reference or a copy", () => {
  const sent = browse([builtin, mine]);
  fireEvent.change(screen.getByLabelText("看哪个攻略库"), { target: { value: "builtin" } });
  fireEvent.click(screen.getByText("官方盖伦"));
  fireEvent.click(screen.getByText("引用到「冲分」"));
  fireEvent.click(screen.getByText("复制到「冲分」"));
  fireEvent.click(screen.getByText("官方阿狸"));
  expect(screen.getByText("已在「冲分」里")).toBeTruthy();
  expect(sent).toEqual([
    { type: "library", action: "add", id: "mine", lineupId: "2", mode: "ref" },
    { type: "library", action: "add", id: "mine", lineupId: "2", mode: "copy" },
  ]);
});

test("brings a copy up to date, or takes it out", () => {
  const sent = browse([builtin, mine]);
  fireEvent.click(screen.getByText("官方阿狸"));
  expect(screen.getByText("对照自带库的新版本")).toBeTruthy();
  fireEvent.click(screen.getByText("换成自带库的新版本"));
  fireEvent.click(screen.getByText("移出这个库"));
  expect(sent).toEqual([
    { type: "library", action: "update", id: "mine", lineupId: "1" },
    { type: "library", action: "drop", id: "mine", lineupId: "1" },
  ]);
});

test("changes nothing from a phone", () => {
  browse([builtin, mine], false);
  fireEvent.click(screen.getByText("官方阿狸"));
  expect(screen.queryByText("移出这个库")).toBeNull();
});

test("makes, renames, uses and removes a library in settings", () => {
  const sent: ClientMessage[] = [];
  render(<LibraryManager libraries={[builtin, mine]} connected={true} send={(m) => sent.push(m)} />);
  fireEvent.input(screen.getByLabelText("新库的名字"), { target: { value: " 上分 " } });
  fireEvent.click(screen.getByText("新建"));
  fireEvent.click(screen.getByText("用这个"));
  fireEvent.click(screen.getByText("改名"));
  fireEvent.input(screen.getByLabelText("新名字"), { target: { value: "冲分2" } });
  fireEvent.submit(screen.getByLabelText("新名字").closest("form")!);
  window.confirm = () => true;
  fireEvent.click(screen.getByText("删除"));
  expect(sent).toEqual([
    { type: "library", action: "create", name: "上分" },
    { type: "library", action: "activate", id: "builtin" },
    { type: "library", action: "rename", id: "mine", name: "冲分2" },
    { type: "library", action: "remove", id: "mine" },
  ]);
});

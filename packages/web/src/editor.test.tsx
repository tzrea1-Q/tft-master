// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/preact";
import { afterEach, expect, test } from "vitest";
import type { Catalog } from "@tft-master/core";
import { GuideEditor } from "./editor.tsx";

afterEach(cleanup);

const ahri = { id: "DA_Ahri", name: "阿狸", initials: "al", pinyin: "ali", en: "ahri", cost: 4, traits: [], image: null };
const garen = { id: "DA_Garen", name: "盖伦", initials: "gl", pinyin: "gailun", en: "garen", cost: 2, traits: [], image: null };
const catalog: Catalog = {
  version: "1", units: [ahri, garen], items: [{ id: "DA_Rod", name: "大棒", image: null }, { id: "DA_Cap", name: "帽子", image: null }],
  augments: { DA_Solo: { name: "独奏", tier: 2, initials: "dz", pinyin: "duzou" } }, library: null, libraries: [], guides: [],
};

function edit(guide: Record<string, unknown>) {
  const saved: Record<string, unknown>[] = [];
  render(<GuideEditor guide={guide} library="冲分" catalog={catalog} byId={new Map([ahri, garen].map((u) => [u.id, u]))} busy={false} error={null}
    onSave={(g) => saved.push(g)} onCancel={() => {}} />);
  const save = () => {
    fireEvent.click(screen.getByRole("button", { name: "保存" }));
    return saved.at(-1)!;
  };
  return save;
}
const part = (name: string) => within(screen.getByRole("region", { name }));

test("places units by picking one and then a cell, and swaps with the one there", () => {
  // Written by name, as an import's draft is.
  const save = edit({ id: "9", name: "x", units: [{ unit: "阿狸", carry: true, at: [4, 7] }, { unit: "DA_Garen" }] });
  const board = part("成型");
  fireEvent.click(board.getByRole("button", { name: "盖伦" }));
  fireEvent.click(board.getByRole("button", { name: "第 1 排第 3 格" }));
  fireEvent.click(board.getByRole("button", { name: "阿狸，第 4 排第 7 格" }));
  fireEvent.click(board.getByRole("button", { name: "盖伦，第 1 排第 3 格" }));
  expect(save().units).toEqual([{ unit: "阿狸", carry: true, at: [1, 3] }, { unit: "DA_Garen", at: [4, 7] }]);
  fireEvent.click(board.getByRole("button", { name: "不放（第 1 排第 3 格）" }));
  fireEvent.change(board.getByLabelText("阿狸的星级"), { target: { value: "3" } });
  fireEvent.click(board.getAllByLabelText("灵活位")[0]!);
  fireEvent.click(board.getByRole("button", { name: "去掉盖伦" }));
  expect(save()).toMatchObject({ units: [{ unit: "阿狸", carry: true, star: 3, flex: true }], provenance: { board: { confidence: "confirmed" } } });
});

test("gives units their items and item sets, and the lineup its augments, notes and codes", () => {
  const save = edit({ id: "9", name: "x", units: [{ unit: "DA_Ahri" }], notes: { core: "靠阿狸" }, tempo: "fast8" });
  const board = part("成型");
  fireEvent.input(board.getByLabelText("加装备（阿狸的装备）"), { target: { value: "大" } });
  fireEvent.click(board.getByRole("button", { name: "大棒" }));
  fireEvent.change(part("装备方案").getByLabelText("给谁写装备方案"), { target: { value: "DA_Ahri" } });
  fireEvent.input(part("装备方案").getByLabelText("加装备（阿狸的首选）"), { target: { value: "帽" } });
  fireEvent.click(part("装备方案").getByRole("button", { name: "帽子" }));
  fireEvent.click(part("装备方案").getByText("加一套备选"));
  fireEvent.input(part("海克斯").getByLabelText("加海克斯（避开）"), { target: { value: "dz" } });
  fireEvent.click(part("海克斯").getByRole("button", { name: "独奏" }));
  fireEvent.input(part("打法").getByLabelText("核心思路"), { target: { value: "" } });
  fireEvent.input(part("打法").getByLabelText("大搜"), { target: { value: "4-2 搜" } });
  fireEvent.input(part("阵容码").getByLabelText("后期"), { target: { value: " 02abcTFTSet19 " } });
  fireEvent.change(part("基本信息").getByLabelText("节奏"), { target: { value: "" } });
  const saved = save();
  expect(saved).toMatchObject({
    units: [{ unit: "DA_Ahri", items: ["DA_Rod"] }],
    gear: [{ unit: "DA_Ahri", sets: [["DA_Cap"], []] }],
    augments: { avoid: ["DA_Solo"] },
    notes: { rolling: "4-2 搜" },
    codes: { late: "02abcTFTSet19" },
  });
  expect(saved.tempo).toBeUndefined();
  expect(Object.keys(saved.provenance as object).sort()).toEqual(["attachments", "augments", "board", "gear", "notes", "tempo"]);
});

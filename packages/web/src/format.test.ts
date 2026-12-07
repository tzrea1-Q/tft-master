import { expect, test } from "vitest";
import type { CatalogUnit } from "@tft-master/core";
import { lineupName, parseReason, splitNames } from "./format.ts";

const unit = (name: string, cost = 1): CatalogUnit =>
  ({ id: name, name, cost, traits: [], image: null, initials: "", pinyin: "", en: "" });

test.each([
  ["- 薇恩装备已齐 [对局记录][DB-装备]", "薇恩装备已齐", ["本局", "官方数据"], false],
  ["1. 上9才15% [假设][攻略#14452][攻略#14451]", "上9才15%", ["攻略"], true],
  ["① 存钱【攻略#1】", "存钱", ["攻略"], false],
  ["存到50 [假设：利息每10金+1、上限5]", "存到50", [], true],
  // Brackets that are not citations, and numbers that are not list markers, stay.
  ["[羊刀/无尽/泰坦]给薇恩，3-1 再看 [#14452]", "[羊刀/无尽/泰坦]给薇恩，3-1 再看", ["攻略"], false],
  ["9.5 分的阵容，按【花射薇恩】走", "9.5 分的阵容，按【花射薇恩】走", [], false],
])("parses the reason %s", (reason, text, sources, estimated) => {
  expect(parseReason(reason)).toEqual({ text, sources, estimated });
});

test("splits text at unit names, longest first", () => {
  const fate = unit("崔斯特", 5);
  const tristana = unit("崔斯特娜", 2);
  expect(splitNames("找崔斯特娜和崔斯特。", [fate, tristana])).toEqual([
    { text: "找", unit: null }, { text: "崔斯特娜", unit: tristana }, { text: "和", unit: null },
    { text: "崔斯特", unit: fate }, { text: "。", unit: null },
  ]);
  expect(splitNames("存钱", [])).toEqual([{ text: "存钱", unit: null }]);
});

test("separates a lineup's short name", () => {
  expect(lineupName("【花射薇恩】4花式射手4主宰")).toEqual({ short: "花射薇恩", detail: "4花式射手4主宰" });
  expect(lineupName("六主宰")).toEqual({ short: "六主宰", detail: "" });
});

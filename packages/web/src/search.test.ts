import { expect, test } from "vitest";
import type { CatalogUnit } from "@tft-master/core";
import { search } from "./search.ts";

function unit(id: string, keys: Partial<CatalogUnit>): CatalogUnit {
  return { id, name: "英雄", initials: "", pinyin: "", en: "", cost: 1, traits: [], image: null, ...keys };
}

test("ranks exact name, partial name, exact initials, initials prefix, pinyin prefix, initials substring and English prefix in order", () => {
  const ranked = [
    unit("exact-name", { name: "AL", cost: 5 }),
    unit("partial-name", { name: "xALx" }),
    unit("exact-initials", { initials: "AL" }),
    unit("initials-prefix", { initials: "ALx" }),
    unit("pinyin-prefix", { pinyin: "ALi", initials: "xal" }),
    unit("initials-substring", { initials: "xAL" }),
    unit("english-prefix", { en: "ALpha" }),
  ];
  expect(search([unit("excluded", { en: "xal" }), ...ranked.toReversed()], " al ", new Set(["english-prefix"])))
    .toEqual(ranked);
});

test("breaks ties by target then cost and keeps duplicate names", () => {
  const cheap = unit("cheap", { name: "阿卡丽", cost: 1 });
  const costly = unit("costly", { name: "阿卡丽", cost: 3 });
  const target = unit("target", { name: "阿卡丽", cost: 4, traits: ["刺客"] });
  expect(search([costly, cheap, target], "阿卡丽", new Set([target.id]))).toEqual([target, cheap, costly]);
});

test("returns no results for a blank query", () => {
  expect(search([unit("any", {})], "   ", new Set())).toEqual([]);
});

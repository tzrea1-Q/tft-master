import { expect, it } from "vitest";
import { statisticsText } from "./catalog.ts";

it("puts the ranked statistics in a line", () => {
  expect(statisticsText({ top4: 0.614, win: 0.2, avgPlace: 3.94, games: 12345, date: "20261210", tier: "黄金到翡翠" }))
    .toBe("前四 61% · 登顶 20% · 平均 3.9 名 · 12,345 局（12-10，黄金到翡翠）");
  expect(statisticsText({ games: 10 })).toBe("10 局");
  expect(statisticsText(undefined)).toBeNull();
  expect(statisticsText({})).toBeNull();
});

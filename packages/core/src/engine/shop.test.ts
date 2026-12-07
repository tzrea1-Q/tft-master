import { describe, expect, it } from "vitest";
import type { BenchUnit, Piece, ShopSlot } from "../state/index.ts";
import { economyAdvice } from "./economy.ts";
import { lineupNeeds } from "./needs.ts";
import { unitOdds } from "./odds.ts";
import type { EngineLineup } from "./lineups.ts";
import type { EngineSeason } from "./season.ts";
import { shopAdvice, type Position } from "./shop.ts";
import { testDb as db } from "./test-db.ts";

const season: EngineSeason = {
  shopOdds: { byLevel: { 4: [50, 30, 20, 0, 0], 7: [20, 30, 30, 20, 0] } },
  poolCopies: { byCost: { 1: { copies: 30 }, 2: { copies: 25 }, 3: { copies: 18 }, 4: { copies: 10 } } },
  xpToNextLevel: { byLevel: {} },
  economy: { rerollCost: 2, shopSlots: 5, xpPerPurchase: { gold: 4, xp: 4 }, interest: { perGold: 10, max: 5 } },
  unlocks: { units: [{ unit: "DA_Bolt19", condition: "上场 2 个{DA_Brute19}弈子" }] },
  strategy: {
    shop: {
      rules: [
        { all: ["enough"], buy: false, word: "已够" },
        { all: ["completesStar", "fielded"], buy: true, word: "升星" },
        { all: ["target"], buy: true, word: "目标" },
        { all: ["activatesTrait"], stages: [1, 2], buy: true, word: "开羁绊" },
        { all: ["shortOfUnits"], buy: true, saveInterest: true, word: "补人口" },
      ],
      otherwise: "不需要", tooExpensive: "钱不够", costsInterest: "保利息",
    },
    targetFrom: 0.5, rollFrom: 0.5, stapleIn: 1, lowHealth: 30,
    levels: [{ round: "2-1", level: 4 }, { round: "4-1", level: 7 }],
    tempos: {
      reroll5: { name: "", rollAt: 5, slow: true, levels: [{ round: "2-1", level: 5 }] },
      reroll6: { name: "", rollAt: 6, slow: true, levels: [] },
      reroll7: { name: "", rollAt: 7, slow: true, levels: [] },
      fast8: { name: "", rollAt: 7, levels: [{ round: "3-2", level: 7 }] },
      fast9: { name: "", rollAt: 9, levels: [] },
    },
  },
};
const lineup: EngineLineup = {
  id: "1", name: "摇滚", tempo: "fast8",
  units: [{ unitId: "DA_Ace19", star: 2, items: [], carry: true }, { unitId: "DA_Cora19", star: 3, items: [], carry: false }],
};
const piece = (unitId: string, star = 1): Piece => ({ unitId, star, items: [] });
const bench = (unitId: string, status: BenchUnit["status"] = "confirmed"): BenchUnit => ({ key: unitId, unitId, star: 1, status });
const sells = (...ids: string[]): ShopSlot[] => ids.map((unitId) => ({ kind: "unit", unitId }));
const position = (p: Partial<Position> = {}): Position =>
  ({ label: "3-2", board: [], bench: [], gold: 50, level: 0, health: 80, matches: [], lockedId: null, ...p });
const verdicts = (shop: ShopSlot[], p: Partial<Position>, lineups: EngineLineup[] = []) =>
  shopAdvice(shop, position(p), db, lineups, season).map((s) => s && `${s.buy ? "✓" : "✗"}${s.word}`);

describe("shop advice", () => {
  it("goes by the first rule that holds", () => {
    expect(verdicts(sells("DA_Eve19"), { gold: 55 })).toEqual(["✗不需要"]);
    expect(verdicts(sells("DA_Eve19"), { gold: 55, level: 3 })).toEqual(["✓补人口"]);
    expect(verdicts(sells("DA_Eve19"), { gold: 1, level: 3 })).toEqual(["✗钱不够"]);
    expect(verdicts(sells("DA_Eve19"), { gold: 41, level: 3 })).toEqual(["✗保利息"]);
    expect(verdicts(sells("DA_Eve19"), { gold: 41, level: 3, health: 20 })).toEqual(["✓补人口"]); // Time to spend.
    expect(verdicts(sells("DA_Eve19"), { gold: 41, level: 3, reserve: 4 })).toEqual(["✓补人口"]); // Levelling takes the interest anyway.
    expect(verdicts(sells("DA_Eve19"), { gold: 41 })).toEqual(["✗不需要"]); // Not wanted in any case.
    expect(verdicts(sells("DA_Eve19"), { gold: null, level: null })).toEqual(["✗不需要"]);
  });

  it("says nothing about a slot without a unit", () => {
    expect(verdicts([{ kind: "empty" }, { kind: "other" }], {})).toEqual([null, null]);
  });

  it("counts the copies owned and in the shop towards the next star", () => {
    const board = [piece("DA_Dax19")];
    expect(verdicts(sells("DA_Dax19"), { board, gold: 55 })).toEqual(["✗不需要"]);
    expect(verdicts(sells("DA_Dax19", "DA_Dax19"), { board, gold: 55 })).toEqual(["✓升星", "✓升星"]);
    expect(verdicts(sells("DA_Dax19", "DA_Dax19"), { board, bench: [bench("DA_Dax19")], gold: 55 })).toEqual(["✓升星", "✗已够"]);
    // One that may have been sold does not count.
    expect(verdicts(sells("DA_Dax19"), { board, bench: [bench("DA_Dax19", "unknown"), bench("DA_Dax19", "unknown")], gold: 55 })).toEqual(["✗不需要"]);
  });

  it("buys for the locked lineup until it has the stars it wants", () => {
    const locked = { lockedId: "1", gold: 11 };
    expect(verdicts(sells("DA_Ace19", "DA_Cora19", "DA_Dax19"), locked, [lineup])).toEqual(["✓目标", "✓目标", "✗不需要"]);
    expect(verdicts(sells("DA_Cora19"), { ...locked, board: [piece("DA_Cora19", 2)] }, [lineup])).toEqual(["✓目标"]);
    expect(verdicts(sells("DA_Cora19"), { ...locked, board: [piece("DA_Cora19", 3)] }, [lineup])).toEqual(["✗已够"]);
    expect(verdicts(sells("DA_Ace19"), { ...locked, board: [piece("DA_Ace19", 2)] }, [lineup])).toEqual(["✗已够"]);
  });

  it("spends the gold on the best reasons first", () => {
    expect(verdicts(sells("DA_Eve19", "DA_Ace19"), { gold: 5, level: 3, lockedId: "1" }, [lineup])).toEqual(["✗钱不够", "✓目标"]);
  });

  it("follows a match only when enough of it is there", () => {
    const match = { lineupId: "1", name: "摇滚", have: [], missing: [] };
    expect(verdicts(sells("DA_Ace19"), { gold: 59, matches: [{ ...match, ratio: 0.5 }] }, [lineup])).toEqual(["✓目标"]);
    expect(verdicts(sells("DA_Ace19"), { gold: 59, matches: [{ ...match, ratio: 0.4 }] }, [lineup])).toEqual(["✗不需要"]);
  });

  it("applies a rule only in its stages", () => {
    const board = [piece("DA_Dax19")];
    expect(verdicts(sells("DA_Bolt19"), { board, label: "2-3", gold: 59 })).toEqual(["✓开羁绊"]);
    expect(verdicts(sells("DA_Bolt19"), { board, label: "3-2", gold: 59 })).toEqual(["✗不需要"]);
    expect(verdicts(sells("DA_Bolt19"), { board, label: null, gold: 59 })).toEqual(["✗不需要"]);
  });
});

describe("odds", () => {
  const ask = (q: Partial<Parameters<typeof unitOdds>[0]>) =>
    unitOdds({ unitId: "DA_Ace19", want: 1, level: 7, gold: null, owned: new Map(), ...q }, db, season);

  it("splits the cost's odds over the units in the pool, less the copies owned", () => {
    // Two units of cost 4, but 博尔特 has to be unlocked: every 4-cost slot is 艾斯.
    expect(ask({})!.perRefresh).toBeCloseTo(1 - 0.8 ** 5);
    expect(ask({})!.expectedGold).toBeCloseTo(2 + 4); // One slot in five is one per refresh.
    // Owned, it is unlocked: 10 of 艾斯 against 9 of 博尔特.
    expect(ask({ owned: new Map([["DA_Bolt19", 1]]) })!.perRefresh).toBeCloseTo(1 - (1 - 0.2 * 10 / 19) ** 5);
  });

  it("gives the chance with the gold there is", () => {
    expect(ask({ gold: 3 })!.withGold).toBe(0);
    expect(ask({ gold: 4 })!.withGold).toBe(0); // Enough to buy it, not to look for it.
    expect(ask({ gold: 6 })!.withGold).toBeCloseTo(1 - 0.8 ** 5);
    // Two of the ten slots that two refreshes show.
    expect(ask({ gold: 12, want: 2 })!.withGold).toBeCloseTo(1 - 0.8 ** 10 - 10 * 0.2 * 0.8 ** 9);
  });

  it("has none where the unit cannot come up or there are too few left", () => {
    expect(ask({ level: 4 })).toBeNull();
    expect(ask({ level: 12 })).toBeNull();
    expect(ask({ unitId: "DA_Fen19" })).toBeNull();
    expect(ask({ owned: new Map([["DA_Ace19", 9]]), want: 2 })).toBeNull();
  });
});

describe("economy advice", () => {
  const advice = (p: Partial<Position>, xp = { have: 6, need: 10 }) =>
    economyAdvice(position({ level: 4, ...p }), xp, [lineup], season)?.text ?? null;

  it("levels by the usual round", () => {
    expect(advice({ label: "2-3" })).toBe("利息已满，超过 50 的金币可以花");
    expect(advice({ label: "4-1" })).toBe("升 5 级，花 4 金");
    expect(advice({ label: "4-1" }, { have: 5, need: 10 })).toBe("升 5 级，花 8 金");
    expect(advice({ label: "4-1", gold: 3 })).toBe("升 5 级还差 1 金");
    expect(economyAdvice(position({ level: 4, label: "4-1" }), null, [], season)?.text).toBe("该升 5 级了");
  });

  it("saves up to full interest", () => {
    expect(advice({ gold: 27 })).toBe("存钱，再 3 金多 1 利息");
    expect(advice({ gold: 0 })).toBe("存钱，再 10 金多 1 利息");
  });

  it("spends at the locked lineup's level and at low health", () => {
    expect(advice({ level: 7, lockedId: "1" })).toBe("等级到了，可以搜牌");
    expect(advice({ health: 30 })).toBe("只剩 30 血，先花钱补强，别再存利息");
  });

  it("levels by the lineup being built", () => {
    expect(advice({ label: "3-2" })).toBe("利息已满，超过 50 的金币可以花");
    expect(advice({ label: "3-2", lockedId: "1" })).toBe("升 5 级，花 4 金");
  });

  it("rolls slowly for three stars, then levels as usual", () => {
    const slow: EngineLineup = { ...lineup, tempo: "reroll5", units: [{ unitId: "DA_Dax19", star: 3, items: [], carry: true }] };
    const text = (p: Partial<Position>) =>
      economyAdvice(position({ label: "4-1", level: 5, lockedId: "1", ...p }), { have: 6, need: 10 }, [slow], season)?.text;
    expect(text({ gold: 56 })).toBe("先不升级，超过 50 的金币用来搜三星");
    expect(text({ gold: 40 })).toBe("先不升级，存到 50 金再慢慢搜三星");
    expect(text({ gold: 40, health: 20 })).toBe("只剩 20 血，先花钱补强，别再存利息");
    expect(text({ gold: 40, board: [piece("DA_Dax19", 3)] })).toBe("升 6 级，花 4 金");
  });

  it("says nothing without gold and level, or once knocked out", () => {
    expect(advice({ gold: null })).toBeNull();
    expect(advice({ level: null })).toBeNull();
    expect(advice({ health: 0 })).toBeNull();
  });
});

it("lists what a lineup still needs, next goal first", () => {
  const needs = lineupNeeds({ ...lineup, units: [...lineup.units, { unitId: "DA_Bolt19", star: 1, items: [], carry: false }] },
    position({ level: 7, board: [piece("DA_Ace19", 2), piece("DA_Cora19", 2)] }), db, season);
  expect(needs).toMatchObject([
    { unitId: "DA_Cora19", star: 3, missing: 6, unlock: null },
    { unitId: "DA_Bolt19", star: 1, missing: 1, unlock: "上场 2 个主宰弈子" },
  ]);
});

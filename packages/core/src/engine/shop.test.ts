import { describe, expect, it } from "vitest";
import type { BenchUnit, Piece, ShopSlot } from "../state/index.ts";
import { economyAdvice } from "./economy.ts";
import { lineupNeeds } from "./needs.ts";
import { unitOdds } from "./odds.ts";
import type { EngineLineup } from "./lineups.ts";
import type { EngineSeason } from "./season.ts";
import { shopAdvice, tempoOf, type Position } from "./shop.ts";
import { testDb as db } from "./test-db.ts";
import { testSeason as season } from "./test-season.ts";

const lineup: EngineLineup = {
  id: "1", name: "摇滚", tempo: "fast8",
  units: [{ unitId: "DA_Ace19", star: 2, items: [], carry: true }, { unitId: "DA_Cora19", star: 3, items: [], carry: false }],
};
const plan = { lineupId: "1", settled: true };
const piece = (unitId: string, star = 1): Piece => ({ unitId, star, items: [] });
const bench = (unitId: string, status: BenchUnit["status"] = "confirmed"): BenchUnit => ({ key: unitId, unitId, star: 1, status });
const sells = (...ids: string[]): ShopSlot[] => ids.map((unitId) => ({ kind: "unit", unitId }));
const position = (p: Partial<Position> = {}): Position =>
  ({ label: "3-2", board: [], bench: [], gold: 50, level: 0, health: 80, matches: [], plan: null, ...p });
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
    const locked = { plan, gold: 11 };
    expect(verdicts(sells("DA_Ace19", "DA_Cora19", "DA_Dax19"), locked, [lineup])).toEqual(["✓目标", "✓目标", "✗不需要"]);
    expect(verdicts(sells("DA_Cora19"), { ...locked, board: [piece("DA_Cora19", 2)] }, [lineup])).toEqual(["✓目标"]);
    expect(verdicts(sells("DA_Cora19"), { ...locked, board: [piece("DA_Cora19", 3)] }, [lineup])).toEqual(["✗已够"]);
    expect(verdicts(sells("DA_Ace19"), { ...locked, board: [piece("DA_Ace19", 2)] }, [lineup])).toEqual(["✗已够"]);
  });

  it("spends the gold on the best reasons first", () => {
    expect(verdicts(sells("DA_Eve19", "DA_Ace19"), { gold: 5, level: 3, plan }, [lineup])).toEqual(["✗钱不够", "✓目标"]);
  });

  it("keeps the gold that is to unlock a unit", () => {
    expect(verdicts(sells("DA_Ace19"), { plan, gold: 86, floor: 85 }, [lineup])).toEqual(["✗要解锁"]);
    expect(verdicts(sells("DA_Ace19"), { plan, gold: 89, floor: 85 }, [lineup])).toEqual(["✓目标"]);
    expect(verdicts(sells("DA_Ace19"), { plan, gold: 60, floor: 85 }, [lineup])).toEqual(["✓目标"]); // Not there yet anyway.
  });

  it("tells a must from what may come in handy", () => {
    const strong = (shop: ShopSlot[], p: Partial<Position>, lineups: EngineLineup[] = []) =>
      shopAdvice(shop, position(p), db, lineups, season).map((s) => s && `${s.strong ? "必买" : s.buy ? "可买" : "不买"}${s.word}`);
    expect(strong(sells("DA_Dax19", "DA_Dax19"), { board: [piece("DA_Dax19")], gold: 55 })).toEqual(["必买升星", "必买升星"]);
    expect(strong(sells("DA_Ace19"), { plan, gold: 11 }, [lineup])).toEqual(["必买目标"]);
    expect(strong(sells("DA_Ace19"), { plan: { ...plan, settled: false }, gold: 11 }, [lineup])).toEqual(["可买目标"]);
    expect(strong(sells("DA_Eve19"), { gold: 55, level: 3 })).toEqual(["可买补人口"]);
    expect(strong(sells("DA_Eve19"), { gold: 1, level: 3 })).toEqual(["不买钱不够"]);
  });

  it("buys early for the few lineups starting the way the player has, and staples only of many lineups", () => {
    const only = (...rules: EngineSeason["strategy"]["shop"]["rules"]): EngineSeason =>
      ({ ...season, strategy: { ...season.strategy, stapleShare: 0.5, shop: { ...season.strategy.shop, rules } } });
    const starting = (id: string, early: string[]): EngineLineup => ({ id, name: id, units: [], boards: { early, middle: [] } });
    const lineups = [starting("1", ["DA_Dax19", "DA_Ace19"]), starting("2", ["DA_Dax19", "DA_Bolt19"]), starting("3", ["DA_Dax19", "DA_Cora19", "DA_Eve19"])];
    const say = (s: EngineSeason, p: Partial<Position>, ...ids: string[]) =>
      shopAdvice(sells(...ids), position({ label: "1-3", gold: 55, ...p }), db, lineups, s).map((v) => v && `${v.buy ? "✓" : "✗"}${v.word}`);
    // The third lineup starts with Dax too, but less of it.
    expect(say(only({ all: ["candidate"], buy: true, word: "过渡" }), { board: [piece("DA_Dax19")] }, "DA_Ace19", "DA_Bolt19", "DA_Cora19"))
      .toEqual(["✓过渡", "✓过渡", "✗不需要"]);
    // Dax starts all three, Ace one of them: half of them it takes.
    expect(say(only({ all: ["staple"], buy: true, word: "开局强" }), {}, "DA_Dax19", "DA_Ace19")).toEqual(["✓开局强", "✗不需要"]);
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
    economyAdvice(position({ level: 4, ...p }), xp, [lineup], season, db)?.text ?? null;

  it("levels by the usual round", () => {
    expect(advice({ label: "2-3" })).toBe("利息已满，超过 50 的金币可以花");
    expect(advice({ label: "4-1" })).toBe("升 5 级，花 4 金");
    expect(advice({ label: "4-1" }, { have: 5, need: 10 })).toBe("升 5 级，花 8 金");
    expect(advice({ label: "4-1", gold: 3 })).toBe("升 5 级还差 1 金");
    expect(economyAdvice(position({ level: 4, label: "4-1" }), null, [], season, db)?.text).toBe("该升 5 级了");
  });

  it("saves up to full interest", () => {
    expect(advice({ gold: 27 })).toBe("存钱，再 3 金多 1 利息");
    expect(advice({ gold: 0 })).toBe("存钱，再 10 金多 1 利息");
  });

  it("spends at the locked lineup's level and at low health", () => {
    expect(advice({ level: 7, plan })).toBe("可以搜牌，艾斯两星就停");
    expect(advice({ health: 30 })).toBe("只剩 30 血，先花钱补强，别再存利息");
  });

  it("levels by the lineup being built", () => {
    expect(advice({ label: "3-2" })).toBe("利息已满，超过 50 的金币可以花");
    expect(advice({ label: "3-2", plan })).toBe("升 5 级，花 4 金");
  });

  it("levels on to the lineup's level though its carries are done", () => {
    const board = [piece("DA_Ace19", 2)];
    expect(advice({ label: "3-2", plan, board })).toBe("升 5 级，花 4 金");
    expect(advice({ level: 7, plan, board })).toBe("利息已满，超过 50 的金币可以花");
  });

  it("levels as the guide says where it departs from the tempo", () => {
    const pace = (levels: { round: string; level: number }[], rollAt?: number, tempo: EngineLineup["tempo"] = "fast8") =>
      tempoOf({ ...lineup, tempo, pace: { levels, ...(rollAt && { rollAt }) } }, season);
    // The levels before it have to come sooner, too.
    expect(pace([{ round: "2-5", level: 8 }], 8)).toMatchObject({ name: "速升 8 级", rollAt: 8, levels: [{ round: "2-5", level: 7 }, { round: "2-5", level: 8 }] });
    expect(pace([{ round: "3-5", level: 7 }])).toMatchObject({ rollAt: 7, levels: [{ round: "3-5", level: 7 }] });
    expect(pace([], 4, "reroll5")).toMatchObject({ rollAt: 4, levels: [] });
    expect(tempoOf({ id: "2", name: "", units: [] }, season)).toBeNull();
  });

  it("saves up for an unlock while that can still be reached", () => {
    const text = (p: Partial<Position>) =>
      economyAdvice(position({ label: "4-1", level: 7, plan, ...p }), null, [lineup], season, db, { name: "派克", gold: 85 })?.text;
    expect(text({ gold: 70 })).toBe("存到 85 金解锁派克，还差 15 金");
    expect(text({ gold: 90 })).toBe("留住 85 金，打完这场就解锁派克");
    expect(text({ gold: 50 })).toBe("可以搜牌，艾斯两星就停"); // Two rounds do not bring 35.
    expect(text({ gold: 90, label: "4-5" })).toBe("可以搜牌，艾斯两星就停");
    expect(text({ gold: 70, health: 20 })).toBe("只剩 20 血，先花钱补强，别再存利息");
  });

  it("rolls slowly for three stars, then levels as usual", () => {
    const slow: EngineLineup = { ...lineup, tempo: "reroll5", units: [{ unitId: "DA_Dax19", star: 3, items: [], carry: true }] };
    const text = (p: Partial<Position>) =>
      economyAdvice(position({ label: "4-1", level: 5, plan, ...p }), { have: 6, need: 10 }, [slow], season, db)?.text;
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
  const bolt = { ...lineup, units: [{ unitId: "DA_Bolt19", star: 1, items: [], carry: false }] };
  expect(lineupNeeds(bolt, position({ unlocked: ["DA_Bolt19"] }), db, season)).toMatchObject([{ unlock: null }]);
});

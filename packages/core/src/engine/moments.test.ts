import { describe, expect, it } from "vitest";
import type { Piece } from "../state/index.ts";
import type { EconomyAdvice } from "./economy.ts";
import type { EngineLineup } from "./lineups.ts";
import { augmentMoment, carouselMoment, formationOf, rollMoment, sinceSeen } from "./moments.ts";
import type { Position } from "./shop.ts";
import { testDb as db } from "./test-db.ts";
import { testSeason as season } from "./test-season.ts";

const unit = (unitId: string, carry = false, items: string[] = []) => ({ unitId, star: 2, items, carry });
const piece = (unitId: string, star = 1, items: string[] = []): Piece => ({ unitId, star, items });
const rock: EngineLineup = {
  id: "rock", name: "摇滚", tempo: "fast8",
  units: [unit("DA_Bolt19", false, ["DA_Plate"]), { ...unit("DA_Ace19", true, ["DA_Edge", "DA_Gunblade"]), at: { row: 4, col: 7 } }],
  augments: { recommended: ["A", "B"], alternatives: ["B", "C"] },
  components: ["DA_Component_NegatronCloak", "DA_Component_SparringGloves", "DA_Component_BFSword"],
};
const ocean: EngineLineup = { id: "ocean", name: "海洋", units: [unit("DA_Eve19", true, ["DA_Cap"])], augments: { recommended: ["D"], alternatives: ["E"] } };

describe("augmentMoment", () => {
  it("comes in the rounds augments are chosen in, while planning", () => {
    expect(augmentMoment("3-2", "planning", [rock], true)?.routes).toEqual([{ lineupId: "rock", name: "摇滚", first: ["A", "B"], others: ["C"] }]);
    expect(augmentMoment("3-2", "combat", [rock], true)).toBeNull();
    expect(augmentMoment("3-3", "planning", [rock], true)).toBeNull();
  });

  it("keeps to the first choices while there are several routes, and needs some", () => {
    expect(augmentMoment("2-1", "planning", [rock, ocean], false)?.routes.map((r) => [r.first, r.others])).toEqual([[["A", "B"], []], [["D"], []]]);
    expect(augmentMoment("2-1", "planning", [{ id: "1", name: "", units: [] }], true)).toBeNull();
  });
});

describe("carouselMoment", () => {
  const grab = (board: Piece[], lineups = [rock]) => carouselMoment("3-3", "planning", lineups, board, db)?.components.map((c) => c.itemId.replace("DA_Component_", ""));

  it("comes in the round before the carousel and stays through it", () => {
    for (const [label, phase] of [["3-3", "planning"], ["3-3", "combat"], ["3-4", "draft"]] as const) {
      expect(carouselMoment(label, phase, [rock], [], db)).not.toBeNull();
    }
    expect(carouselMoment("1-3", "planning", [rock], [], db)).toBeNull();
    expect(carouselMoment("3-5", "planning", [rock], [], db)).toBeNull();
    expect(carouselMoment("3-3", "planning", [], [], db)).toBeNull();
  });

  it("puts what the carry's items need first, in the guide's order", () => {
    expect(carouselMoment("3-3", "planning", [rock], [], db)?.components).toEqual([
      { itemId: "DA_Component_SparringGloves", makes: { itemId: "DA_Edge", unitId: "DA_Ace19" } },
      { itemId: "DA_Component_BFSword", makes: { itemId: "DA_Edge", unitId: "DA_Ace19" } },
      { itemId: "DA_Component_NeedlesslyLargeRod", makes: { itemId: "DA_Gunblade", unitId: "DA_Ace19" } },
    ]);
  });

  it("leaves out what is already worn, whoever wears it", () => {
    expect(grab([piece("DA_Dax19", 1, ["DA_Edge"])])).toEqual(["BFSword", "NeedlesslyLargeRod", "NegatronCloak"]);
    expect(grab([piece("DA_Dax19", 1, ["DA_Edge", "DA_Component_BFSword"])])).toEqual(["NeedlesslyLargeRod", "NegatronCloak", "ChainVest"]);
  });

  it("goes back to the guide's list when every item is there", () => {
    expect(grab([piece("DA_Dax19", 1, ["DA_Edge", "DA_Gunblade", "DA_Plate"])])).toEqual(["NegatronCloak", "SparringGloves", "BFSword"]);
  });

  it("weighs several routes, the likeliest the most", () => {
    expect(grab([], [rock, ocean])).toEqual(["SparringGloves", "NeedlesslyLargeRod", "BFSword"]);
  });
});

describe("rollMoment", () => {
  const at: Position = { label: "4-2", board: [piece("DA_Ace19")], bench: [], gold: 40, level: 7, health: 80, matches: [], plan: { lineupId: "rock", settled: true } };
  const roll = (p: Partial<Position>, economy: EconomyAdvice | null, gold: number | null = 40, target = rock) =>
    rollMoment("planning", { ...at, ...p }, gold, economy, target, "海洋", db, season);
  const rolling: EconomyAdvice = { action: "roll", text: "" };

  it("says what to roll for and when to stop", () => {
    const moment = roll({}, rolling)!;
    expect(moment).toMatchObject({ level: 7, levelFirst: false, fallback: "海洋", units: [{ unitId: "DA_Ace19", star: 2, missing: 2, unlock: null }] });
    expect(moment.units[0]!.odds!.withGold).toBeGreaterThan(0);
    expect(roll({}, rolling, null)!.units[0]!.odds).toMatchObject({ withGold: null });
    expect(roll({ board: [piece("DA_Ace19", 2)] }, rolling)).toBeNull();
  });

  it("does not roll for what is not in the shop yet", () => {
    const bolt: EngineLineup = { ...rock, units: [unit("DA_Bolt19", true)] };
    expect(roll({ board: [] }, rolling, 40, bolt)).toBeNull();
    expect(roll({ board: [], unlocked: ["DA_Bolt19"] }, rolling, 40, bolt)).not.toBeNull();
    const both: EngineLineup = { ...rock, units: [unit("DA_Bolt19", true), unit("DA_Ace19", true)] };
    expect(roll({}, rolling, 40, both)!.units.map((u) => u.unlock)).toEqual(["上场 2 个主宰弈子", null]);
  });

  it("has no fallback once the route is not to be changed any more", () => {
    expect(roll({ label: "4-5" }, rolling)!.fallback).toBeNull();
  });

  it("counts the gold that is left once the level is bought", () => {
    const level: EconomyAdvice = { action: "level", text: "", price: 20 };
    const moment = roll({ level: 6 }, level)!;
    expect(moment).toMatchObject({ level: 7, levelFirst: true });
    expect(moment.units[0]!.odds).toEqual(roll({}, rolling, 20)!.units[0]!.odds);
    expect(roll({ level: 6 }, { ...level, price: 36 })).toBeNull();
    expect(roll({ level: 5 }, level)).toBeNull();
  });

  it("comes neither while saving nor, to survive, below the lineup's level", () => {
    expect(roll({}, { action: "save", text: "" })).toBeNull();
    expect(roll({}, null)).toBeNull();
    expect(roll({}, { action: "survive", text: "" })).not.toBeNull();
    expect(roll({ level: 4 }, { action: "survive", text: "" })).toBeNull();
    expect(rollMoment("combat", at, 40, rolling, rock, null, db, season)).toBeNull();
  });
});

describe("sinceSeen", () => {
  const s = { ...season, xpToNextLevel: { byLevel: { 7: 60 } } };

  it("adds what a round brings", () => {
    expect(sinceSeen({ gold: 34, level: 6, xp: { have: 10, need: 36 }, rounds: 1 }, s)).toEqual({ gold: 42, level: 6, xp: { have: 12, need: 36 } });
    expect(sinceSeen({ gold: 34, level: 6, xp: { have: 34, need: 36 }, rounds: 1 }, s)).toEqual({ gold: 42, level: 7, xp: { have: 0, need: 60 } });
    expect(sinceSeen({ gold: null, level: 6, xp: null, rounds: 2 }, s)).toEqual({ gold: null, level: 6, xp: null });
  });

  it("leaves what was seen this round as it is", () => {
    expect(sinceSeen({ gold: 34, level: 6, xp: { have: 10, need: 36 }, rounds: 0 }, s)).toMatchObject({ gold: 34, level: 6, xp: { have: 10 } });
  });
});

describe("formationOf", () => {
  it("has the units the guide places, and matters late, with the lineup mostly there", () => {
    expect(formationOf(rock, 5, 0.6)).toEqual({ units: [{ unitId: "DA_Ace19", carry: true, row: 4, col: 7 }], now: true });
    expect(formationOf(rock, 4, 1)!.now).toBe(false);
    expect(formationOf(rock, 5, 0.5)!.now).toBe(false);
    expect(formationOf(ocean, 5, 1)).toBeNull();
  });
});

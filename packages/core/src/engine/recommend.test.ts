// Issue 24: two kinds of lineup, told apart early in two ways. Going for three
// stars goes by the opening (copies of its carries, the units and traits its
// guide opens with, the augment it is made around); levelling goes by which way
// the items and augments point.

import { describe, expect, it } from "vitest";
import type { Piece } from "../state/index.ts";
import { augmentKinds, damageOf, itemLean } from "./kinds.ts";
import type { EngineLineup } from "./lineups.ts";
import { recommend, type Hand } from "./recommend.ts";
import { testDb } from "./test-db.ts";
import { testSeason as season } from "./test-season.ts";

const db = {
  ...testDb,
  items: [...testDb.items, { id: "DA_RadiantCap", name: "光明版帽子", recipe: [] }],
  augments: [
    { id: "DA_Loan", name: "贷款", description: "获得24金币。你的下一个强化符文阶位降低一级。" },
    { id: "DA_Pocket", name: "零钱", description: "获得1件随机基础装备和4金币。" },
    { id: "DA_Dax19_HeroAugment", name: "达克斯专属", description: "达克斯获得技能。" },
    { id: "DA_Forge", name: "锻造", description: "选择一个神器。" },
  ],
};
const unit = (unitId: string, carry = false, star = 2, items: string[] = []) => ({ unitId, star, items, carry });
const piece = (unitId: string, star = 1, items: string[] = []): Piece => ({ unitId, star, items });
const none = { units: [], traits: [], items: [], itemKinds: [], augments: [], augmentKinds: [] };

const physical: EngineLineup = {
  id: "phys", name: "物理", tempo: "fast8", units: [unit("DA_Ace19", true, 2, ["DA_Edge"]), unit("DA_Fen19")],
  enter: { ...none, itemKinds: ["ad"] },
};
const magic: EngineLineup = {
  id: "magic", name: "法系", tempo: "fast8", units: [unit("DA_Bolt19", true, 2, ["DA_Cap"]), unit("DA_Fen19")],
  enter: { ...none, augmentKinds: ["economy"] },
};
const dax: EngineLineup = {
  id: "dax", name: "达克斯", tempo: "reroll5", units: [unit("DA_Dax19", true, 3), unit("DA_Eve19"), unit("DA_Cora19")],
  needsAugment: [],
  enter: { ...none, units: ["DA_Eve19"], traits: ["DA_Brute19"] },
};
const lineups = [physical, magic, dax];
const hand = (h: Partial<Hand> = {}): Hand => ({ label: "2-1", board: [], bench: [], augments: [], ...h });
const rank = (h: Partial<Hand>) => recommend(hand(h), lineups, season, db);
const of = (h: Partial<Hand>, id: string) => rank(h).routes.find((r) => r.lineupId === id)!;

describe("what items and augments point to", () => {
  it("weighs a component by itself and an item by its recipe, a radiant one as the item it improves", () => {
    expect(itemLean(db, "DA_Component_BFSword")).toEqual({ ad: 1, ap: 0, tank: 0 });
    expect(itemLean(db, "DA_Edge")).toEqual({ ad: 0.75, ap: 0.25, tank: 0 });
    expect(itemLean(db, "DA_RadiantCap")).toEqual({ ad: 0, ap: 1, tank: 0 });
    expect(damageOf(physical, db)).toBe("ad");
    expect(damageOf(magic, db)).toBe("ap");
  });

  it("calls an augment economy for the gold it is for, not a few coins on the side", () => {
    expect(augmentKinds(db.augments[0]!)).toEqual(["economy"]);
    expect(augmentKinds(db.augments[1]!)).toEqual([]);
    expect(augmentKinds(db.augments[2]!)).toEqual(["hero"]);
    expect(augmentKinds(db.augments[3]!)).toEqual(["artifact"]);
  });
});

describe("recommend", () => {
  it("tells the direction from the items and puts the levelling lineups that way first", () => {
    const ad = rank({ board: [piece("DA_Fen19", 1, ["DA_Component_BFSword", "DA_Component_BFSword"])] });
    expect(ad.direction).toEqual({ kind: "ad", ad: 2, ap: 0 });
    expect(ad.routes.filter((r) => r.kind === "fast").map((r) => r.lineupId)).toEqual(["phys", "magic"]);
    expect(of({ board: [piece("DA_Fen19", 1, ["DA_Component_BFSword", "DA_Component_BFSword"])] }, "phys").reasons).toContain("2 件物理装");
    const ap = rank({ board: [piece("DA_Fen19", 1, ["DA_Cap"])] });
    expect(ap.direction).toEqual({ kind: "ap", ad: 0, ap: 1 });
    expect(rank({ board: [piece("DA_Fen19", 1, ["DA_Gunblade"])] }).direction.kind).toBeNull();
    expect(ap.routes.find((r) => r.kind === "fast")!.lineupId).toBe("magic");
  });

  it("counts the kind of augment the guide opens with", () => {
    const with_ = of({ augments: ["DA_Loan"] }, "magic");
    expect(with_.reasons).toEqual(["拿了经济海克斯"]);
    expect(with_.score).toBeGreaterThan(of({ augments: ["DA_Pocket"] }, "magic").score);
  });

  it("brings in going for three stars with a pair of its carry, and more with two stars and its opening units", () => {
    expect(of({}, "dax").reasons).toEqual([]);
    const pair = of({ bench: [{ key: "b1", unitId: "DA_Dax19", star: 1, status: "confirmed" }, { key: "b2", unitId: "DA_Dax19", star: 1, status: "inferred" }] }, "dax");
    expect(pair.reasons).toEqual(["达克斯对子", "阵容有 1/3"]);
    const strong = of({ board: [piece("DA_Dax19", 2), piece("DA_Eve19", 2)] }, "dax");
    expect(strong.reasons).toEqual(["达克斯2星", "伊芙2星", "阵容有 2/3"]);
    expect(strong.score).toBeGreaterThan(pair.score);
  });

  it("takes several units of an opening trait as a lesser way in, and items alone as none", () => {
    const trait = of({ board: [piece("DA_Dax19"), piece("DA_Bolt19")] }, "dax");
    expect(trait.reasons).toEqual(["2 个主宰", "阵容有 1/3"]);
    expect(of({ board: [piece("DA_Ace19", 1, ["DA_Component_BFSword"])] }, "dax").reasons).toEqual([]);
  });

  it("all but decides on the lineup made around the augment taken", () => {
    const made = { ...dax, needsAugment: ["DA_Dax19_HeroAugment"] };
    const r = recommend(hand({ augments: ["DA_Dax19_HeroAugment"] }), [physical, magic, made], season, db).routes;
    expect(r[0]).toMatchObject({ lineupId: "dax", score: 85, reasons: ["拿了「达克斯专属」"] });
  });

  it("from stage 4, does not keep going for three stars without the copies to", () => {
    const board = [piece("DA_Dax19", 2), piece("DA_Eve19"), piece("DA_Cora19")];
    expect(of({ label: "4-2", board }, "dax").score).toBeLessThan(of({ label: "4-2", board: [...board, piece("DA_Dax19")] }, "dax").score / 1.5);
  });
});

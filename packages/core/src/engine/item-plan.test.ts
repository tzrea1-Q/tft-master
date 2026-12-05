import { describe, expect, it } from "vitest";
import type { Piece } from "../state/index.ts";
import { itemPlan, type EngineLineup } from "./index.ts";
import { testDb } from "./test-db.ts";

const SWORD = "DA_Component_BFSword";
const ROD = "DA_Component_NeedlesslyLargeRod";
const GLOVES = "DA_Component_SparringGloves";
const CLOAK = "DA_Component_NegatronCloak";

const board: Piece[] = [
  { unitId: "DA_Ace19", star: 2, items: [] },
  { unitId: "DA_Cora19", star: 1, items: [] },
  { unitId: "DA_Bolt19", star: 2, items: [] },
  { unitId: "DA_Dax19", star: 1, items: ["DA_Edge", "DA_Plate", "DA_Claw"] },
  { unitId: "DA_Eve19", star: 1, items: [] },
];

const rockShooters: EngineLineup = {
  id: "101",
  name: "摇滚射手",
  units: [
    { unitId: "DA_Cora19", star: 2, items: ["DA_Edge"], carry: true },
    { unitId: "DA_Ace19", star: 2, items: [], carry: false },
  ],
};

describe("itemPlan", () => {
  it("lists every completed item the loose components can make", () => {
    const plan = itemPlan([SWORD, GLOVES, ROD], board, testDb, []);
    expect(plan.map((c) => [c.itemId, c.components])).toEqual([
      ["DA_Edge", [SWORD, GLOVES]],
      ["DA_Gunblade", [SWORD, ROD]],
      ["DA_Jewel", [GLOVES, ROD]],
    ]);
  });

  it("offers defensive items to tanks only, skipping units with full slots", () => {
    const [claw] = itemPlan([CLOAK, CLOAK], board, testDb, []);
    expect(claw?.holders.map((h) => h.unitId)).toEqual(["DA_Bolt19"]);
  });

  it("puts the unit a candidate lineup gives the item to first", () => {
    const [edge] = itemPlan([SWORD, GLOVES], board, testDb, [rockShooters]);
    expect(edge?.holders.map((h) => h.unitId)).toEqual(["DA_Cora19", "DA_Ace19"]);
    expect(edge?.holders[0]?.reason).toBe("攻略#101 推荐给柯拉");
  });

  it("without a lineup, prefers higher star and cost among units the item suits", () => {
    const [edge] = itemPlan([SWORD, GLOVES], board, testDb, []);
    expect(edge?.holders.map((h) => h.unitId)).toEqual(["DA_Ace19", "DA_Cora19"]);
  });
});

import { describe, expect, it } from "vitest";
import { gearPlan } from "./gear.ts";
import type { EngineLineup } from "./lineups.ts";
import { testDb } from "./test-db.ts";

const SWORD = "DA_Component_BFSword";
const GLOVES = "DA_Component_SparringGloves";
const ROD = "DA_Component_NeedlesslyLargeRod";
const lineup: EngineLineup = {
  id: "x", name: "x",
  units: [
    { unitId: "DA_Bolt19", star: 2, items: ["DA_Plate"], carry: false },
    { unitId: "DA_Ace19", star: 2, items: ["DA_Edge"], carry: true },
    { unitId: "DA_Dax19", star: 1, items: [], carry: false },
  ],
  gear: [{ unitId: "DA_Ace19", sets: [["DA_Edge", "DA_Gunblade"]], artifacts: [], radiants: [], emblems: [] }],
};

describe("gearPlan", () => {
  it("serves the carry first, from the guide's first set", () => {
    const plan = gearPlan(lineup, [], [SWORD, GLOVES, ROD], testDb)!;
    expect(plan.units.map((u) => u.unitId)).toEqual(["DA_Ace19", "DA_Bolt19"]);
    expect(plan.units[0]!.items).toEqual([
      { itemId: "DA_Edge", state: "ready", missing: [] },
      { itemId: "DA_Gunblade", state: "half", missing: [SWORD] },
    ]);
    expect(plan.units[1]!.items).toEqual([{ itemId: "DA_Plate", state: "none", missing: ["DA_Component_ChainVest", "DA_Component_NegatronCloak"] }]);
  });

  it("counts what is worn and whole items on the bench, and says when the bench was never seen", () => {
    const plan = gearPlan(lineup, [{ unitId: "DA_Ace19", star: 2, items: ["DA_Edge"] }], ["DA_Plate", SWORD], testDb)!;
    expect(plan.units.flatMap((u) => u.items.map((i) => i.state))).toEqual(["on", "half", "ready"]);
    const unseen = gearPlan(lineup, [], null, testDb)!;
    expect(unseen.seen).toBe(false);
    expect(unseen.units[0]!.items[0]!.state).toBe("none");
  });

  it("is nothing for a guide without items", () => {
    expect(gearPlan({ ...lineup, units: lineup.units.map((u) => ({ ...u, items: [] })), gear: [] }, [], [], testDb)).toBeNull();
  });
});

import { describe, expect, it } from "vitest";
import { countTraits } from "./index.ts";
import { testDb } from "./test-db.ts";

describe("countTraits", () => {
  it("counts each distinct unit once and reports the active tier", () => {
    const traits = countTraits(["DA_Ace19", "DA_Cora19", "DA_Ace19", "DA_Fen19", "DA_Bolt19"], testDb);
    expect(traits).toEqual([
      { traitId: "DA_Rock19", name: "摇滚", count: 3, tiers: [3, 5], active: 3 },
      { traitId: "DA_Shooter19", name: "射手", count: 2, tiers: [2, 4], active: 2 },
      { traitId: "DA_Ocean19", name: "海洋", count: 1, tiers: [3, 5], active: 0 },
      { traitId: "DA_Brute19", name: "主宰", count: 1, tiers: [2, 4], active: 0 },
    ]);
  });

  it("ignores units the database does not know", () => {
    expect(countTraits(["DA_Unknown19"], testDb)).toEqual([]);
  });
});

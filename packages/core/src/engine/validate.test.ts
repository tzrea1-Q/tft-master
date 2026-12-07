import { describe, expect, it } from "vitest";
import type { BenchUnit, Piece } from "../state/index.ts";
import { validate } from "./index.ts";
import { testDb } from "./test-db.ts";

const state = (board: Piece[], bench: BenchUnit[] = []) => ({ board: { units: board }, bench });

const codes = (r: ReturnType<typeof validate>) => r.problems.map((p) => p.code);

describe("validate: giving an item", () => {
  const s = state(
    [
      { unitId: "DA_Ace19", star: 2, items: ["DA_Edge", "DA_Gunblade", "DA_Jewel"] },
      { unitId: "DA_Cora19", star: 1, items: ["DA_Edge", "DA_Cap", "DA_Component_BFSword"] },
      { unitId: "DA_Bolt19", star: 2, items: [] },
    ],
    [{ key: "b1", unitId: "DA_Eve19", star: 1, status: "confirmed" }],
  );

  it("rejects an item for a unit that already holds three", () => {
    expect(codes(validate({ kind: "giveItem", itemId: "DA_Component_SparringGloves", unitId: "DA_Ace19" }, s, testDb))).toEqual([
      "itemSlotsFull",
    ]);
  });

  it("allows a component that completes the unit's loose component", () => {
    expect(validate({ kind: "giveItem", itemId: "DA_Component_SparringGloves", unitId: "DA_Cora19" }, s, testDb).ok).toBe(true);
  });

  it("rejects an item for a unit the player does not have", () => {
    expect(codes(validate({ kind: "giveItem", itemId: "DA_Edge", unitId: "DA_Fen19" }, s, testDb))).toEqual(["unitNotOwned"]);
  });

  it("rejects items that do not fit the unit's role", () => {
    expect(codes(validate({ kind: "giveItem", itemId: "DA_Claw", unitId: "DA_Cora19" }, s, testDb))).toContain("roleMismatch");
    expect(codes(validate({ kind: "giveItem", itemId: "DA_Cap", unitId: "DA_Bolt19" }, s, testDb))).toEqual([]);
    expect(codes(validate({ kind: "giveItem", itemId: "DA_Edge", unitId: "DA_Eve19" }, s, testDb))).toEqual(["roleMismatch"]);
  });
});

describe("validate: units", () => {
  const s = state([{ unitId: "DA_Ace19", star: 2, items: [] }], [
    { key: "b1", unitId: "DA_Ace19", star: 1, status: "inferred" },
  ]);

  it("rejects selling or fielding a unit that is neither on the board nor the bench", () => {
    expect(codes(validate({ kind: "sell", unitId: "DA_Fen19" }, s, testDb))).toEqual(["unitNotOwned"]);
    expect(codes(validate({ kind: "field", unitId: "DA_Fen19" }, s, testDb))).toEqual(["unitNotOwned"]);
    expect(validate({ kind: "sell", unitId: "DA_Ace19" }, s, testDb).ok).toBe(true);
  });

  it("checks claims about copies still needed for a star level", () => {
    // 2★ (3 copies) + 1★ (1 copy) = 4 of the 9 a 3★ needs.
    expect(validate({ kind: "copiesToStar", unitId: "DA_Ace19", star: 3, missing: 5 }, s, testDb).ok).toBe(true);
    const wrong = validate({ kind: "copiesToStar", unitId: "DA_Ace19", star: 3, missing: 1 }, s, testDb);
    expect(wrong.problems).toEqual([
      expect.objectContaining({ code: "wrongCopyCount", detail: { owned: 4, needed: 9, missing: 5 } }),
    ]);
  });
});

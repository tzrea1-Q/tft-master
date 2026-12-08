import { describe, expect, it } from "vitest";
import type { Piece } from "../state/index.ts";
import type { EngineSeason, UnlockCheck } from "./season.ts";
import { testDb as db } from "./test-db.ts";
import { testSeason } from "./test-season.ts";
import { unlockedNow, unlockGoals } from "./unlocks.ts";

const piece = (unitId: string, star = 1, items: string[] = []): Piece => ({ unitId, star, items });
const season = (check?: UnlockCheck, level: number | null = null): EngineSeason =>
  ({ ...testSeason, unlocks: { units: [{ unit: "DA_Fen19", level, condition: "{DA_Rock19}", ...(check ? { check } : {}) }] } });
const goal = (check: UnlockCheck, board: Piece[], gold: number | null = null) =>
  unlockGoals(["DA_Fen19"], [], { board, gold, level: 5 }, db, season(check))[0]?.progress;

describe("unlockGoals", () => {
  const rock = ["DA_Rock19"];

  it("counts different units, whatever their number", () => {
    const check: UnlockCheck = { kind: "field", traits: rock, count: 3 };
    expect(goal(check, [piece("DA_Ace19"), piece("DA_Ace19"), piece("DA_Cora19"), piece("DA_Dax19")])).toEqual({ have: 2, need: 3 });
  });

  it("adds up the stars of the best copies", () => {
    const check: UnlockCheck = { kind: "stars", traits: rock, sum: 5 };
    expect(goal(check, [piece("DA_Ace19", 2), piece("DA_Ace19"), piece("DA_Cora19")])).toEqual({ have: 3, need: 5 });
  });

  it("takes the items on one unit", () => {
    const check: UnlockCheck = { kind: "items", traits: rock, count: 3 };
    expect(goal(check, [piece("DA_Ace19", 1, ["a", "b"]), piece("DA_Cora19", 1, ["c"]), piece("DA_Dax19", 1, ["d", "e", "f"])])).toEqual({ have: 2, need: 3 });
    expect(goal(check, [])).toEqual({ have: 0, need: 3 });
  });

  it("says what is missing, and nothing once it is unlocked", () => {
    const check: UnlockCheck = { kind: "gold", amount: 85 };
    const ask = (level: number, unlocked: string[] = []) =>
      unlockGoals(["DA_Fen19", "DA_Ace19"], unlocked, { board: [], gold: 60, level }, db, season(check, 7)).map((g) => g.text);
    expect(ask(6)).toEqual(["解锁芬：7 级起，摇滚（现在 60/85）"]);
    expect(ask(7)).toEqual(["解锁芬：摇滚（现在 60/85）"]);
    expect(ask(7, ["DA_Fen19"])).toEqual([]);
    expect(goal(check, [])).toBeNull();
  });
});

describe("unlockedNow", () => {
  const now = (p: Partial<Parameters<typeof unlockedNow>[0]>, shop: string[] = []) =>
    unlockedNow({ board: [], bench: [], gold: null, level: 7, ...p }, shop, db, season({ kind: "gold", amount: 85 }, 7));

  it("takes a unit that is owned or sold for unlocked", () => {
    expect(now({})).toEqual([]);
    expect(now({ board: [piece("DA_Fen19")] })).toEqual(["DA_Fen19"]);
    expect(now({}, ["DA_Fen19"])).toEqual(["DA_Fen19"]);
  });

  it("goes by the condition from its level on", () => {
    expect(now({ gold: 85 })).toEqual(["DA_Fen19"]);
    expect(now({ gold: 84 })).toEqual([]);
    expect(now({ gold: 85, level: 6 })).toEqual([]);
    expect(unlockedNow({ board: [], bench: [], gold: 99, level: 9 }, [], db, season())).toEqual([]);
  });
});

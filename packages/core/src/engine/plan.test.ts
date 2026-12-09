import { describe, expect, it } from "vitest";
import type { Piece } from "../state/index.ts";
import type { EngineLineup } from "./lineups.ts";
import { nextPlan, nextStep, NO_PLAN, rankRoutes, type PlanState, type Route } from "./plan.ts";
import type { Position } from "./shop.ts";
import { testDb as db } from "./test-db.ts";
import { testSeason as season } from "./test-season.ts";

const unit = (unitId: string, carry = false, star = 2, items: string[] = []) => ({ unitId, star, items, carry });
const piece = (unitId: string, star = 1, items: string[] = []): Piece => ({ unitId, star, items });
const rock: EngineLineup = {
  id: "rock", name: "摇滚", tempo: "fast8",
  units: [unit("DA_Ace19", true, 2, ["DA_Edge"]), unit("DA_Cora19"), unit("DA_Fen19")],
  boards: { early: ["DA_Cora19", "DA_Dax19"], middle: ["DA_Cora19"] },
};
const ocean: EngineLineup = {
  id: "ocean", name: "海洋", tempo: "fast8",
  units: [unit("DA_Bolt19", true, 2, ["DA_Cap"]), unit("DA_Eve19"), unit("DA_Fen19")],
  boards: { early: ["DA_Eve19"], middle: ["DA_Eve19"] },
};
const reroll: EngineLineup = {
  id: "reroll", name: "追三星", tempo: "reroll5",
  units: [unit("DA_Dax19", true, 3), unit("DA_Eve19"), unit("DA_Cora19")],
};
const lineups = [rock, ocean, reroll];

describe("rankRoutes", () => {
  const rank = (board: Piece[], label = "2-5", of = lineups) => rankRoutes({ label, board, bench: [] }, of, season).map((r) => r.lineupId);

  it("goes by the board to have by now, not only the final one", () => {
    expect(rank([piece("DA_Cora19")])[0]).toBe("rock");
    expect(rank([piece("DA_Eve19")])[0]).toBe("ocean");
  });

  it("goes by the early board in the third stage too, unless there is one in between", () => {
    const start: EngineLineup = { ...rock, boards: { early: ["DA_Dax19"], middle: [] } };
    expect(rank([piece("DA_Dax19"), piece("DA_Eve19")], "3-1", [start, ocean])[0]).toBe("ocean");
    expect(rank([piece("DA_Dax19")], "3-1", [start, ocean])[0]).toBe("rock");
    expect(rankRoutes({ label: "4-1", board: [piece("DA_Dax19")], bench: [] }, [start], season)[0]!.score).toBe(0);
  });

  it("counts any of the sets for the carry", () => {
    const other: EngineLineup = { ...rock, id: "other", gear: [{ unitId: "DA_Ace19", sets: [["DA_Edge"], ["DA_Cap"]], artifacts: [], radiants: [], emblems: [] }] };
    expect(rank([piece("DA_Cora19", 1, ["DA_Cap"])], "4-1", [rock, other])[0]).toBe("other");
  });

  it("counts the carry and the items for it", () => {
    const board = [piece("DA_Cora19"), piece("DA_Eve19")];
    expect(rank([...board, piece("DA_Bolt19")], "4-1")[0]).toBe("ocean");
    expect(rank([...board, piece("DA_Fen19", 1, ["DA_Edge", "DA_Edge"])], "4-1")[0]).toBe("rock");
  });

  it("goes for three stars only when the copies are there", () => {
    expect(rank([piece("DA_Dax19", 2)])).not.toContain("reroll");
    expect(rank([piece("DA_Dax19", 2), piece("DA_Dax19")])[0]).toBe("reroll");
  });

  it("prefers the stronger of two that are equally near", () => {
    const twin: EngineLineup = { ...rock, id: "twin", grade: "S" };
    expect(rank([piece("DA_Cora19")], "2-5", [rock, twin])[0]).toBe("twin");
  });
});

describe("nextPlan", () => {
  const routes = (rock: number, ocean: number): Route[] =>
    [{ lineupId: "rock", score: rock }, { lineupId: "ocean", score: ocean }].sort((a, b) => b.score - a.score);
  const next = (plan: PlanState, r: Route[], label: string | null, locked: string | null = null) => nextPlan(plan, r, label, locked, lineups, season);
  const leaning = next(NO_PLAN, routes(0.5, 0.4), "2-5");

  it("leans towards a route from 2-5 on, if there is one", () => {
    expect(next(NO_PLAN, routes(0.9, 0.1), "2-3")).toEqual(NO_PLAN);
    expect(next(NO_PLAN, routes(0.2, 0.1), "2-5")).toEqual(NO_PLAN);
    expect(next(NO_PLAN, [], "2-5")).toEqual(NO_PLAN);
    expect(leaning).toMatchObject({ status: "leaning", lineupId: "rock", change: null });
  });

  it("is settled at 4-2, or at 3-2 to go for three stars", () => {
    expect(next(leaning, routes(0.5, 0.4), "3-2").status).toBe("leaning");
    expect(next(leaning, routes(0.5, 0.4), "4-2").status).toBe("settled");
    expect(next({ ...leaning, lineupId: "reroll" }, [{ lineupId: "reroll", score: 0.5 }], "3-2").status).toBe("settled");
  });

  it("changes only for something clearly better, and more readily after an augment", () => {
    expect(next(leaning, routes(0.4, 0.5), "3-2").lineupId).toBe("rock");
    expect(next(leaning, routes(0.4, 0.6), "3-1").lineupId).toBe("rock");
    expect(next(leaning, routes(0.4, 0.6), "3-2")).toMatchObject({ lineupId: "ocean", change: { from: "rock", label: "3-2" } });
    expect(next(leaning, routes(0.4, 0.75), "3-1").lineupId).toBe("ocean");
    expect(next(leaning, routes(0.1, 0.3), "3-1").lineupId).toBe("ocean"); // The current one leads nowhere.
  });

  it("remembers the change in later rounds", () => {
    const changed = next(leaning, routes(0.4, 0.6), "3-2");
    expect(next(changed, routes(0.4, 0.6), "3-3").change).toEqual({ from: "rock", label: "3-2" });
  });

  it("leaves what the player locked alone, and stays there when it is unlocked", () => {
    const locked = next(leaning, routes(0.9, 0.1), "4-2", "ocean");
    expect(locked).toMatchObject({ status: "locked", lineupId: "ocean", change: null });
    expect(next(locked, routes(0.6, 0.4), "4-3")).toMatchObject({ status: "settled", lineupId: "ocean" });
  });
});

describe("nextStep", () => {
  const at = (p: Partial<Position>, lineup = rock) =>
    nextStep(lineup, { label: "3-1", board: [], bench: [], gold: 30, level: 5, health: 80, matches: [], plan: null, ...p }, db, season);

  it("is the next level, then the carry, then the rest", () => {
    expect(at({})).toBe("3-2 升 7 级，搜艾斯两星");
    expect(at({ label: "3-5" })).toBe("尽快升 7 级，搜艾斯两星");
    expect(at({ level: 7 })).toBe("艾斯两星后升 8 级");
    expect(at({ level: 9 })).toBe("搜艾斯两星");
    expect(at({ level: 7, board: [piece("DA_Ace19", 2), piece("DA_Cora19")] })).toBe("补芬");
    expect(at({ level: 7, board: [piece("DA_Ace19", 2), piece("DA_Cora19"), piece("DA_Fen19")] })).toBeNull();
  });

  it("goes by the round where the level cannot be seen", () => {
    expect(at({ level: null })).toBe("3-2 升 7 级，搜艾斯两星");
    expect(at({ level: null, label: "4-2" })).toBe("搜艾斯两星");
  });

  it("goes for three stars where the lineup does", () => {
    expect(at({ level: 5 }, reroll)).toBe("达克斯三星后升 6 级");
  });

  it("is unknown without a tempo", () => {
    expect(at({}, { id: "plain", name: "", units: rock.units })).toBeNull();
  });
});

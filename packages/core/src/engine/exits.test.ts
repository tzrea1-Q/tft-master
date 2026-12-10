import { describe, expect, it } from "vitest";
import type { Piece } from "../state/index.ts";
import { exitsDue, exitText, holds, type ExitPlace } from "./exits.ts";
import type { EngineLineup } from "./lineups.ts";
import { nextPlan, NO_PLAN } from "./plan.ts";
import { lackingCarries } from "./shop.ts";
import { testDb as db } from "./test-db.ts";
import { testSeason as season } from "./test-season.ts";

const unit = (unitId: string, carry = false, star = 2) => ({ unitId, star, items: [], carry });
const piece = (unitId: string, star = 1, items: string[] = []): Piece => ({ unitId, star, items });
const rock: EngineLineup = {
  id: "rock", name: "摇滚", tempo: "fast8",
  units: [unit("DA_Ace19", true), unit("DA_Cora19"), unit("DA_Fen19")],
  needsAugment: ["DA_Aug"],
  exits: [
    { when: { kind: "short", by: "4-2", units: [], star: 2 }, to: "ocean", text: "搜不到就转" },
    { when: { kind: "health", below: 30 }, stabilize: true },
  ],
};
const ocean: EngineLineup = { id: "ocean", name: "海洋", tempo: "fast8", units: [unit("DA_Bolt19", true), unit("DA_Eve19")] };
const place = (p: Partial<ExitPlace> = {}): ExitPlace => ({ label: "4-2", board: [], bench: [], health: 60, augments: [], items: [], ...p });

describe("holds", () => {
  it("tells each case from what the player can see", () => {
    const short = rock.exits![0]!.when;
    expect(holds(short, rock, place({ label: "4-1" }))).toBe(false);
    expect(holds(short, rock, place())).toBe(true);
    expect(holds(short, rock, place({ board: [piece("DA_Ace19", 2)] }))).toBe(false);
    expect(holds(short, rock, place({ bench: [{ key: "b1", unitId: "DA_Ace19", star: 1, status: "confirmed" }], board: [piece("DA_Ace19"), piece("DA_Ace19")] }))).toBe(false);
    expect(holds({ kind: "short", by: "3-2", units: ["DA_Cora19"], copies: 2 }, rock, place({ board: [piece("DA_Cora19")] }))).toBe(true);
    expect(holds({ kind: "health", below: 30 }, rock, place({ health: 29 }))).toBe(true);
    expect(holds({ kind: "health", below: 30 }, rock, place({ health: null }))).toBeNull();
    expect(holds({ kind: "contested", rivals: 2 }, rock, place())).toBeNull();
    expect(holds({ kind: "contested", rivals: 2 }, rock, place({ rivals: 2 }))).toBe(true);
    expect(holds({ kind: "noAugment" }, rock, place())).toBe(false);
    expect(holds({ kind: "noAugment" }, rock, place({ label: "4-3" }))).toBe(true);
    expect(holds({ kind: "noAugment" }, rock, place({ label: "4-3", augments: ["DA_Aug"] }))).toBe(false);
    expect(holds({ kind: "got", items: ["DA_Edge"], augments: [] }, rock, place({ items: ["DA_Edge"] }))).toBe(true);
    expect(exitsDue(rock, place({ health: 20 })).map((e) => e.when.kind)).toEqual(["short", "health"]);
  });

  it("says what to do in words", () => {
    expect(exitText(rock.exits![0]!, [rock, ocean], db, season)).toBe("攻略的退路：4-2 了主C不到 2 星，转海洋（搜不到就转）");
    expect(exitText(rock.exits![1]!, [rock], db)).toBe("攻略的退路：血量低于 30，停手稳血");
    expect(exitText({ when: { kind: "contested", rivals: 2 }, tempo: "fast9" }, [rock], db, season)).toMatch(/^攻略的退路：有 2 家在玩，改成/);
  });
});

describe("the plan takes a way out", () => {
  const plan = { ...NO_PLAN, status: "settled" as const, lineupId: "rock" };
  const routes = [{ lineupId: "rock", score: 0.6 }, { lineupId: "ocean", score: 0.4 }];
  it("to the lineup the guide names, in any round", () => {
    expect(nextPlan(plan, routes, "4-2", null, [rock, ocean], season, null, [rock.exits![0]!]))
      .toMatchObject({ lineupId: "ocean", change: { from: "rock", label: "4-2" } });
    // Not to a lineup the library does not have, nor away from a lock.
    expect(nextPlan(plan, routes, "4-2", null, [rock], season, null, [rock.exits![0]!]).lineupId).toBe("rock");
    expect(nextPlan(plan, routes, "4-2", "rock", [rock, ocean], season, null, [rock.exits![0]!]).lineupId).toBe("rock");
  });
});

describe("the stop star", () => {
  it("is what the guide says to roll the carries to", () => {
    const board = [piece("DA_Ace19", 2), piece("DA_Ace19")];
    expect(lackingCarries(rock, { board, bench: [] }, season)).toEqual([]);
    expect(lackingCarries({ ...rock, pace: { levels: [], stopStar: 3 } }, { board, bench: [] }, season)).toEqual(["DA_Ace19"]);
  });
});

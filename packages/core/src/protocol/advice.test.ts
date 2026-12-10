import { describe, expect, it } from "vitest";
import type { BenchUnit, StateView } from "../state/index.ts";
import { initialState, view } from "../state/index.ts";
import { NO_PLAN, type EngineLineup, type EngineSeason } from "../engine/index.ts";
import { testDb } from "../engine/test-db.ts";
import { testSeason as season } from "../engine/test-season.ts";
import { advise, NO_ADVICE, uncertainTarget, updatePlan } from "./index.ts";

const unit = (key: string, unitId: string, status: BenchUnit["status"]): BenchUnit => ({ key, unitId, star: 1, status });
const advice = {
  ...NO_ADVICE,
  plan: { ...NO_ADVICE.plan, lineupId: "1" },
  matches: [
    { lineupId: "1", name: "甲", ratio: 0.5, have: ["DA_Have"], missing: ["DA_Miss", "DA_Other"] },
    { lineupId: "2", name: "乙", ratio: 0.4, have: [], missing: ["DA_Second"] },
  ],
};

describe("uncertainTarget", () => {
  it("picks the newest unconfirmed bench unit the target lineup still needs", () => {
    const bench = [
      unit("b1", "DA_Miss", "inferred"),
      unit("b2", "DA_Other", "unknown"),
      unit("b3", "DA_Second", "inferred"),
      unit("b4", "DA_Have", "inferred"),
    ];
    expect(uncertainTarget(bench, advice)).toMatchObject({ key: "b2" });
  });

  it("asks nothing once the user confirmed one copy, or when nothing is needed", () => {
    expect(uncertainTarget([unit("b1", "DA_Miss", "confirmed"), unit("b2", "DA_Miss", "inferred")], advice)).toBeNull();
    expect(uncertainTarget([unit("b1", "DA_X", "inferred")], advice)).toBeNull();
    expect(uncertainTarget([unit("b1", "DA_Miss", "inferred")], NO_ADVICE)).toBeNull();
  });
});

describe("advise", () => {
  const db = { units: [], traits: [], items: [] };
  const lineups = ["1", "2", "3", "4"].map((id) => ({
    id, name: id, units: [{ unitId: `DA_${id}`, star: 1, items: [], carry: false }],
  }));
  const now = { ...view(initialState(), 0), board: { units: [{ unitId: "DA_1", star: 1, items: [] }], source: "file" as const, round: 1, current: true } };

  const lock = (id: string, at: StateView = now, library: readonly EngineLineup[] = lineups) => {
    const v = { ...at, lockedLineup: id };
    return advise(v, db, library, null, updatePlan(NO_PLAN, v, db, library, null));
  };

  it("says a way out the guide gives that holds now; one to another lineup only for a locked plan (issue 28)", () => {
    const guarded = lineups.map((l) => (l.id !== "1" ? l : {
      ...l, exits: [{ when: { kind: "health" as const, below: 30 }, stabilize: true }, { when: { kind: "health" as const, below: 30 }, to: "2" }],
    }));
    const hurt = { ...now, health: 20 };
    expect(lock("1", hurt, guarded).todo.filter((t) => t.kind === "exit").map((t) => t.text))
      .toEqual(["攻略的退路：血量低于 30，停手稳血", "攻略的退路：血量低于 30，转2"]);
    expect(lock("1", now, guarded).todo.filter((t) => t.kind === "exit")).toEqual([]);
  });

  it("keeps a lineup that needs an augment out of the matches until it is locked", () => {
    const needy = lineups.map((l) => (l.id === "1" ? { ...l, needsAugment: ["DA_Aug"] } : l));
    const without = advise(now, db, needy);
    expect(without.matches.map((m) => m.lineupId)).not.toContain("1");
    expect(without.withAugment).toEqual([{ lineupId: "1", name: "1", augmentIds: ["DA_Aug"] }]);
    const locked = lock("1", now, needy);
    expect(locked.matches[0]?.lineupId).toBe("1");
    expect(locked.withAugment).toEqual([]);
  });

  it("goes by the items on the item bench as by the items units wear", () => {
    const at = { ...now, round: { index: 2, label: "2-1", phase: "planning" as const, phaseAt: 0 } };
    expect(advise(at, testDb, [], season).recommend.direction).toMatchObject({ kind: null, ap: 0 });
    const held = { ...at, items: ["DA_Component_NeedlesslyLargeRod", "DA_Component_NeedlesslyLargeRod", "DA_Cap"] };
    expect(advise(held, testDb, [], season).recommend.direction).toEqual({ kind: "ap", ad: 0, ap: 3 });
  });

  it("puts the locked lineup before better matches", () => {
    expect(advise(now, db, lineups).matches[0]).toMatchObject({ lineupId: "1", ratio: 1 });
    const locked = lock("4");
    expect(locked.matches.map((m) => m.lineupId).slice(0, 2)).toEqual(["4", "1"]);
    expect(locked.matches).toHaveLength(3);
    expect(locked.targetUnitIds).toEqual(["DA_4"]);
  });

  it("goes by the locked lineup before there is a board, and by nothing without either", () => {
    expect(lock("4", { ...now, board: null }).matches).toMatchObject([{ lineupId: "4" }]);
    expect(advise({ ...now, board: null }, db, lineups)).toEqual(NO_ADVICE);
    expect(lock("gone", { ...now, board: null })).toEqual(NO_ADVICE);
  });
});

describe("the plan", () => {
  const u = (unitId: string, carry = false) => ({ unitId, star: 2, items: [], carry });
  const lineups: EngineLineup[] = [
    { id: "rock", name: "摇滚", tempo: "fast8", units: [u("DA_Ace19", true), u("DA_Cora19")], boards: { early: ["DA_Cora19"], middle: ["DA_Cora19"] } },
    { id: "ocean", name: "海洋", tempo: "fast8", units: [u("DA_Bolt19", true), u("DA_Eve19")], boards: { early: ["DA_Eve19"], middle: ["DA_Eve19"] } },
  ];
  const at = (label: string, v: Partial<StateView> = {}): StateView => ({
    ...view(initialState(), 0),
    round: { label, index: 9, phase: "planning", phaseAt: 0 },
    board: { units: [{ unitId: "DA_Cora19", star: 1, items: [] }], source: "file", round: 8, current: true },
    ...v,
  });
  const seen = (value: number) => ({ value, source: "screen" as const });
  const play = (v: StateView, plan = NO_PLAN, s = season) => {
    const next = updatePlan(plan, v, testDb, lineups, s);
    return advise(v, testDb, lineups, s, next);
  };

  it("offers nothing in the first stage, routes in the second, and a target once it leans", () => {
    expect(play(at("1-4"))).toMatchObject({ matches: [], targetUnitIds: [], plan: { status: "open" } });
    const open = play(at("2-2"));
    expect(open).toMatchObject({ targetUnitIds: [], needs: [], plan: { status: "open", lineupId: null } });
    expect(open.matches[0]!.lineupId).toBe("rock");
    const leaning = play(at("2-5"));
    expect(leaning.plan).toMatchObject({ status: "leaning", lineupId: "rock", name: "摇滚", changedFrom: null });
    expect(leaning.targetUnitIds).toEqual(["DA_Cora19", "DA_Ace19"]);
  });

  it("recommends a lineup that hangs on an augment once the player says they took it", () => {
    const made: EngineLineup = { id: "made", name: "专属", tempo: "reroll5", units: [u("DA_Dax19", true)], needsAugment: ["DA_Made"] };
    const all = [...lineups, made];
    const ids = (v: StateView) => {
      const a = advise(v, testDb, all, season, updatePlan(NO_PLAN, v, testDb, all, season));
      return [...a.recommend.reroll, ...a.recommend.fast].map((r) => r.lineupId);
    };
    expect(ids(at("2-1"))).not.toContain("made");
    expect(ids(at("2-1", { augments: ["DA_Made"] }))[0]).toBe("made");
    expect(advise(at("2-1", { augments: ["DA_Made"] }), testDb, all, season).withAugment).toEqual([]);
  });

  it("names the route it changed from in that round only", () => {
    const changed = { ...NO_PLAN, status: "leaning" as const, lineupId: "rock", change: { from: "ocean", label: "3-2" } };
    expect(play(at("3-2"), changed).plan.changedFrom).toBe("海洋");
    expect(play(at("3-3"), changed).plan.changedFrom).toBeNull();
  });

  it("has nothing to say against what is urgent", () => {
    const hurt = play(at("3-5", { health: 20, gold: seen(40), level: seen(5) }));
    expect(hurt.todo.map((t) => t.kind)).toEqual(["survive"]);
    expect(hurt.plan.next).toBeNull();
    const well = play(at("3-5", { health: 80, gold: seen(40), level: seen(5) }));
    expect(well.todo.map((t) => t.kind)).toEqual(["level"]);
    expect(well.plan.next).toBe("尽快升 7 级，搜艾斯两星");
  });

  it("saves up the gold that unlocks a unit, until a combat has ended with it", () => {
    const locked: EngineSeason = { ...season, unlocks: { units: [{ unit: "DA_Ace19", level: 7, condition: "", check: { kind: "gold", amount: 85 } }] } };
    const rich = at("3-7", { health: 80, gold: seen(86), level: seen(7) });
    const plan = updatePlan(NO_PLAN, rich, testDb, lineups, locked);
    expect(advise(rich, testDb, lineups, locked, plan)).toMatchObject({ todo: [{ kind: "unlock" }], economy: { floor: 85 }, plan: { next: null } });
    const after = updatePlan(plan, rich, testDb, lineups, locked, 86);
    expect(after.unlocked).toEqual(["DA_Ace19"]);
    expect(advise(rich, testDb, lineups, locked, after).todo).toMatchObject([{ kind: "roll" }]);
    expect(updatePlan(after, rich, testDb, lineups, locked).unlocked).toEqual(["DA_Ace19"]);
  });
});

describe("moments", () => {
  const lineup: EngineLineup = {
    id: "rock", name: "摇滚", tempo: "fast8", units: [{ unitId: "DA_Ace19", star: 2, items: ["DA_Edge"], carry: true, at: { row: 4, col: 1 } }],
    augments: { recommended: ["A"], alternatives: [] },
  };
  const settled = { ...NO_PLAN, status: "settled" as const, lineupId: "rock" };
  const at = (label: string, v: Partial<StateView> = {}): StateView => ({
    ...view(initialState(), 0),
    round: { label, index: 9, phase: "planning", phaseAt: 0 },
    board: { units: [{ unitId: "DA_Ace19", star: 1, items: [] }], source: "file", round: 8, current: true },
    health: 80,
    ...v,
  });
  const kinds = (v: StateView) => advise(v, testDb, [lineup], season, settled).moments.map((m) => m.kind);

  it("are there before the screen has been read again, going by what was last seen", () => {
    expect(kinds(at("4-2"))).toEqual(["augment"]);
    const seen = { gold: 30, level: 7, xp: { have: 0, need: 60 }, rounds: 1 };
    expect(kinds(at("4-2", { seen }))).toEqual(["augment", "roll"]);
    expect(kinds(at("4-3", { seen }))).toEqual(["carousel", "roll"]);
    expect(kinds(at("4-3", { seen: { ...seen, gold: 0 } }))).toEqual(["carousel"]);
  });

  it("go by what is on the screen once it is there", () => {
    const now = { value: 4, source: "screen" as const };
    expect(kinds(at("4-5", { gold: now, level: { ...now, value: 7 }, seen: { gold: 60, level: 7, xp: null, rounds: 0 } }))).toEqual([]);
  });

  it("are none without a game, and the formation is the plan's", () => {
    expect(kinds(at("4-2", { round: null }))).toEqual([]);
    expect(advise(at("5-1"), testDb, [lineup], season, settled).formation).toEqual({ units: [{ unitId: "DA_Ace19", carry: true, row: 4, col: 1 }], now: true });
    expect(advise(at("5-1"), testDb, [lineup], season, NO_PLAN).formation).toBeNull();
  });
});

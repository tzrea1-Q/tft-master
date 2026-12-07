import { describe, expect, it } from "vitest";
import type { BenchUnit } from "../state/index.ts";
import { initialState, view } from "../state/index.ts";
import { advise, NO_ADVICE, uncertainTarget } from "./index.ts";

const unit = (key: string, unitId: string, status: BenchUnit["status"]): BenchUnit => ({ key, unitId, star: 1, status });
const advice = {
  ...NO_ADVICE,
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

  it("keeps a lineup that needs an augment out of the matches until it is locked", () => {
    const needy = lineups.map((l) => (l.id === "1" ? { ...l, needsAugment: ["DA_Aug"] } : l));
    const without = advise(now, db, needy);
    expect(without.matches.map((m) => m.lineupId)).not.toContain("1");
    expect(without.withAugment).toEqual([{ lineupId: "1", name: "1", augmentIds: ["DA_Aug"] }]);
    const locked = advise({ ...now, lockedLineup: "1" }, db, needy);
    expect(locked.matches[0]?.lineupId).toBe("1");
    expect(locked.withAugment).toEqual([]);
  });

  it("puts the locked lineup before better matches", () => {
    expect(advise(now, db, lineups).matches[0]).toMatchObject({ lineupId: "1", ratio: 1 });
    const locked = advise({ ...now, lockedLineup: "4" }, db, lineups);
    expect(locked.matches.map((m) => m.lineupId).slice(0, 2)).toEqual(["4", "1"]);
    expect(locked.matches).toHaveLength(3);
    expect(locked.targetUnitIds).toEqual(["DA_4"]);
  });

  it("goes by the locked lineup before there is a board, and by nothing without either", () => {
    expect(advise({ ...now, board: null, lockedLineup: "4" }, db, lineups).matches).toMatchObject([{ lineupId: "4" }]);
    expect(advise({ ...now, board: null }, db, lineups)).toEqual(NO_ADVICE);
    expect(advise({ ...now, board: null, lockedLineup: "gone" }, db, lineups)).toEqual(NO_ADVICE);
  });
});

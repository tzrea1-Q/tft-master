import { describe, expect, it } from "vitest";
import type { EngineLineup } from "./lineups.ts";
import { candidates, roadmap, type Hold } from "./roadmap.ts";
import { testDb } from "./test-db.ts";
import { testSeason } from "./test-season.ts";
import type { EngineSeason } from "./season.ts";

const season: EngineSeason = {
  ...testSeason,
  strategy: {
    ...testSeason.strategy,
    tempos: {
      ...testSeason.strategy.tempos,
      fast8: { name: "速升 8 级", rollAt: 8, levels: [{ round: "2-1", level: 4 }, { round: "3-2", level: 6 }, { round: "4-1", level: 7 }, { round: "4-2", level: 8 }] },
      reroll6: { name: "6 级慢搜", rollAt: 6, slow: true, levels: [{ round: "3-2", level: 6 }] },
    },
  },
};
const SWORD = "DA_Component_BFSword";
const fast: EngineLineup = {
  id: "fast", name: "快", tempo: "fast8",
  units: [
    { unitId: "DA_Ace19", star: 2, items: ["DA_Edge"], carry: true },
    { unitId: "DA_Bolt19", star: 2, items: [], carry: false },
    { unitId: "DA_Fen19", star: 1, items: [], carry: false },
  ],
  boards: { early: ["DA_Dax19", "DA_Cora19"], middle: ["DA_Cora19", "DA_Bolt19"] },
  enter: { units: ["DA_Dax19"], traits: ["DA_Rock19"], items: [], itemKinds: ["ad"], augments: [], augmentKinds: [] },
  exits: [{ when: { kind: "health", below: 40 }, stabilize: true }],
};
const hold = (h: Partial<Hold> = {}): Hold => ({ label: "3-3", board: [], bench: [], level: 6, items: [], augments: [], health: 80, ...h });

describe("roadmap", () => {
  it("lays the guide out by rounds and marks where the player is", () => {
    const map = roadmap(fast, hold({ board: [{ unitId: "DA_Cora19", star: 1, items: [] }] }), testDb, season)!;
    expect(map.steps.map((s) => `${s.key}@${s.from}:${s.state}`)).toEqual(["opening@1-1:done", "early@2-1:done", "middle@3-1:now", "roll@4-2:later", "formed@5-1:later"]);
    const middle = map.steps[2]!;
    expect(middle.units).toEqual([{ unitId: "DA_Cora19", owned: true }, { unitId: "DA_Bolt19", owned: false }]);
    expect(middle.levels).toEqual([{ round: "3-2", level: 6, reached: true }, { round: "4-1", level: 7, reached: null }]);
    expect(map.steps[3]!.checks).toEqual([{ text: "在 8 级大搜", met: false }, { text: "艾斯 2★（0/3 张）", met: false }]);
    expect(map.exits).toEqual([{ text: "血量低于 40，停手稳血", holds: false }]);
    expect(roadmap(fast, hold({ health: 30 }), testDb, season)!.exits[0]!.holds).toBe(true);
  });

  it("says what the opening asks for, and has a reroll roll before the middle", () => {
    const opening = roadmap(fast, hold({ label: "1-4", level: null, bench: [{ key: "b", unitId: "DA_Dax19", star: 2, status: "confirmed" }], items: [SWORD] }), testDb, season)!.steps[0]!;
    expect(opening.state).toBe("now");
    expect(opening.checks).toEqual([{ text: "达克斯对子", met: true }, { text: "0/3 个摇滚", met: false }, { text: "物理装", met: true }]);
    const reroll = roadmap({ ...fast, tempo: "reroll6" }, hold({ label: "3-2" }), testDb, season)!;
    expect(reroll.steps.map((s) => `${s.key}@${s.from}`)).toEqual(["opening@1-1", "early@2-1", "middle@3-1", "roll@3-2", "formed@5-1"]);
    expect(reroll.steps.find((s) => s.state === "now")!.key).toBe("roll");
  });

  it("is nothing without a tempo", () => {
    expect(roadmap({ ...fast, tempo: "nope" as "fast8" }, hold(), testDb, season)).toBeNull();
  });
});

describe("candidates", () => {
  it("puts what each needs side by side", () => {
    const [c] = candidates([{ lineupId: "fast", kind: "fast", score: 60, reasons: ["x"] }], [fast], hold({ board: [{ unitId: "DA_Ace19", star: 1, items: [] }], items: [SWORD] }), testDb, season);
    expect(c).toMatchObject({ lineupId: "fast", have: 1, total: 3, carries: [{ unitId: "DA_Ace19", have: 1, want: 3 }], damage: { kind: "ad", agrees: true } });
  });
});

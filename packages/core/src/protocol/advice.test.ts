import { describe, expect, it } from "vitest";
import type { BenchUnit } from "../state/index.ts";
import { NO_ADVICE, uncertainTarget } from "./index.ts";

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

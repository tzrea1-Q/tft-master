import { describe, expect, it } from "vitest";
import { extractUnlocks, parseLineupDetail } from "./unlocks.ts";

// Synthetic data in the shape of lineup_detail_total.json (made-up names).
const units = [
  { id: "DA_Alpha19", name: "阿尔法" },
  { id: "DA_Beta19", name: "贝塔" },
  { id: "DA_Gamma19", name: "伽马" },
];

function lineupJson(...lineups: { id: string; name: string; ids: string[]; note: string }[]): string {
  return JSON.stringify({
    lineup_list: lineups.map((l) => ({
      id: l.id,
      // The real detail strings carry raw control characters.
      detail: JSON.stringify({
        line_name: l.name,
        hero_task_id_list: l.ids,
        hero_task_info: l.note,
      }).replace("\\n", "\n"),
    })),
  });
}

describe("parseLineupDetail", () => {
  it("tolerates raw control characters", () => {
    expect(parseLineupDetail('{"hero_task_info":"a\nb\tc"}').hero_task_info).toBe("a\nb\tc");
  });
});

describe("extractUnlocks", () => {
  it("keeps the clauses that name each unit", () => {
    const json = lineupJson({
      id: "1",
      name: "测试阵容",
      ids: ["DA_Alpha19", "DA_Beta19"],
      note: "7级先解锁阿尔法。存钱解锁贝塔，上满5个某羁绊解锁阿尔法\n其他随意",
    });
    const result = extractUnlocks(json, units);
    expect(result.get("DA_Alpha19")).toEqual([
      {
        lineupId: "1",
        lineupName: "测试阵容",
        text: "7级先解锁阿尔法，上满5个某羁绊解锁阿尔法",
        scope: "unit",
      },
    ]);
    expect(result.get("DA_Beta19")?.[0]).toMatchObject({ text: "存钱解锁贝塔", scope: "unit" });
  });

  it("falls back to the whole note when the unit is never named, and dedupes", () => {
    const note = "留射手牌解锁vn";
    const json = lineupJson(
      { id: "1", name: "甲", ids: ["DA_Gamma19"], note },
      { id: "2", name: "乙", ids: ["DA_Gamma19"], note },
    );
    expect(extractUnlocks(json, units).get("DA_Gamma19")).toEqual([
      { lineupId: "1", lineupName: "甲", text: note, scope: "lineup" },
    ]);
  });

  it("skips lineups without unlockable units or notes", () => {
    const json = lineupJson(
      { id: "1", name: "甲", ids: [], note: "解锁阿尔法" },
      { id: "2", name: "乙", ids: ["DA_Alpha19"], note: "" },
    );
    expect(extractUnlocks(json, units).size).toBe(0);
  });
});

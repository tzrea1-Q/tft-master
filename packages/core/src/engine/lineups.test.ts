import { describe, expect, it } from "vitest";
import { matchLineups, type EngineLineup } from "./index.ts";

const lineup = (id: string, name: string, ...unitIds: string[]): EngineLineup => ({
  id,
  name,
  units: unitIds.map((unitId) => ({ unitId, star: 2, items: [], carry: false })),
});

const lineups = [
  lineup("101", "摇滚射手", "DA_Ace19", "DA_Cora19", "DA_Fen19", "DA_Dax19"),
  lineup("102", "海洋主宰", "DA_Bolt19", "DA_Dax19", "DA_Eve19"),
  lineup("103", "纯法师", "DA_Eve19"),
  lineup("104", "另一套", "DA_Bolt19", "DA_Eve19", "DA_Fen19"),
];

describe("matchLineups", () => {
  it("ranks lineups by the share of their units already on the board", () => {
    const top = matchLineups(["DA_Ace19", "DA_Cora19", "DA_Dax19", "DA_Ace19"], lineups, 2);
    expect(top).toEqual([
      { lineupId: "101", name: "摇滚射手", ratio: 0.75, have: ["DA_Ace19", "DA_Cora19", "DA_Dax19"], missing: ["DA_Fen19"] },
      { lineupId: "102", name: "海洋主宰", ratio: 1 / 3, have: ["DA_Dax19"], missing: ["DA_Bolt19", "DA_Eve19"] },
    ]);
  });

  it("breaks ties by the higher lineup id, like the 07 context packs", () => {
    const top = matchLineups(["DA_Eve19"], lineups, 3);
    expect(top.map((m) => m.lineupId)).toEqual(["103", "104", "102"]);
  });

  it("prefers the stronger of two that match equally", () => {
    const strength = { grade: "weak" as const, avgRank: 3, games: 1, date: "" };
    const top = matchLineups(["DA_Eve19"], lineups.map((l) => (l.id === "104" ? { ...l, strength } : l)), 3);
    expect(top.map((m) => m.lineupId)).toEqual(["103", "102", "104"]);
  });
});

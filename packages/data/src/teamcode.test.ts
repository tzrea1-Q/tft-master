import { describe, expect, it } from "vitest";
import type { GameDatabase } from "./model.ts";
import { codeUnits, findTeamCodes } from "./teamcode.ts";

const units = ["A", "B", "C", "D", "E", "F", "G"].map((id, i) => ({ id, chessId: String(100 + i) })) as unknown as GameDatabase["units"];
const of = (numbers: number[], anchors: Record<string, string>) =>
  codeUnits(numbers, { units }, { anchors, placeholders: [99] }).map((u) => [u.unitIds.join(""), u.sure]);

describe("findTeamCodes", () => {
  it("finds codes in text and puts OCR's look-alikes right", () => {
    const [code] = findTeamCodes("阵容码 024l1O3e900000000000000000000000TFTSet19 复制");
    expect(code).toEqual({ code: "0241103e900000000000000000000000TFTSet19", set: 19, numbers: [0x411, 0x03e, 0x900] });
    expect(findTeamCodes("##作者-名称##")).toEqual([]);
  });
});

describe("codeUnits", () => {
  it("knows anchors and what lies between two that step alike", () => {
    expect(of([1, 2, 3, 4], { 1: "A", 4: "D" })).toEqual([["A", true], ["B", true], ["C", true], ["D", true]]);
  });

  it("gives the few it could be where the steps differ", () => {
    // One of B, C and D has no number between 1 and 4.
    expect(of([2, 3], { 1: "A", 4: "E" })).toEqual([["BCD", false], ["DCB", false]]);
  });

  it("leaves units numbered late out of the order, and placeholders empty", () => {
    expect(of([2, 9, 99], { 1: "A", 3: "D", 9: "B" })).toEqual([["C", false], ["B", true], ["", false]]);
  });
});

import type { Pixels } from "@tft-master/vision";
import { describe, expect, it } from "vitest";
import { cellLooks } from "./cells.ts";
import { boardsOf, placeUnits, type Label } from "./lattice.ts";

const CELL = 60;
const ROW = 50;
const spot = (row: number, column: number) => ({ x: 120 + (column - 1) * CELL + (row % 2 ? 0 : CELL / 2), y: 100 + (row - 1) * ROW });

/** Seven cells in four rows, each with a ring where its hexagon is, on a plain wall; `taken` ones have a portrait. */
function picture(taken: readonly (readonly [number, number])[]): Pixels {
  const p = { width: 640, height: 340, data: new Uint8Array(640 * 340 * 4).fill(90) };
  for (let row = 1; row <= 4; row++) {
    for (let column = 1; column <= 7; column++) {
      const { x, y } = spot(row, column);
      const portrait = taken.some(([r, c]) => r === row && c === column);
      for (let dy = -22; dy <= 22; dy++) {
        for (let dx = -27; dx <= 27; dx++) {
          const far = Math.hypot(dx / 27, dy / 22);
          const value = portrait ? (dx * 7 + dy * 13 + column * 40) & 255 : far > 0.8 && far <= 1 ? 200 : far <= 0.8 ? 40 : 90;
          const i = ((Math.round(y - 0.35 * ROW) + dy) * 640 + Math.round(x) + dx) * 4;
          p.data.fill(value, i, i + 3);
        }
      }
    }
  }
  return p;
}

describe("the board's own cells", () => {
  const at: Record<string, [number, number]> = { 娜美: [1, 2], 慎: [4, 3], 盖伦: [3, 5], 阿狸: [1, 5], 烬: [2, 3] };
  const labels: Label[] = Object.entries(at).map(([unit, [r, c]]) => ({ unit, ...spot(r, c), size: 14 }));
  // Rows count from the front, which is on top here.
  const p = picture(Object.values(at));

  it("tells them from what is beside the board", () => {
    const [board] = boardsOf(labels);
    const looks = cellLooks(p, board!);
    const like = (row: number, column: number) => looks.find((l) => Math.hypot(l.x - spot(row, column).x, l.y - spot(row, column).y) < 5)?.like;
    expect(like(1, 1)).toBeGreaterThan(0.65);
    expect(like(3, 7)).toBeGreaterThan(0.65);
    expect(like(1, 8)).toBeLessThan(0.5);
  });

  it("puts the units where the cells say, not where the model counted", () => {
    const off = new Map(Object.entries(at).map(([unit, [r, c]]) => [unit, [r, c + 1]] as const));
    expect(placeUnits(labels, off)?.places.get("慎")).toEqual([4, 4]);
    const looks = boardsOf(labels).flatMap((l) => cellLooks(p, l));
    expect(Object.fromEntries(placeUnits(labels, off, [], undefined, looks)!.places)).toEqual(at);
  });
});

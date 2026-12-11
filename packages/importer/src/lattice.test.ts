import { describe, expect, it } from "vitest";
import { otherSpots, placeUnits, type Label } from "./lattice.ts";

/** Labels as a guide draws them: 114 px a column, 86 px a row. */
const board: Record<string, [number, number]> = { a: [1, 2], b: [1, 3], c: [1, 7], d: [2, 1], e: [2, 3], f: [3, 2], g: [4, 1], h: [4, 3] };
const labels: Label[] = Object.entries(board).map(([unit, [r, c]], i) => ({
  unit, x: 125 + (c - 1) * 114 + (r % 2 ? 0 : 57) + (i % 3) - 1, y: 153 + (r - 1) * 86 + (i % 2),
}));

describe("placeUnits", () => {
  it("places by the lattice what the model counted wrong for the most part", () => {
    // Names printed again in a list below do not upset it.
    const all = [...labels, { unit: "a", x: 130, y: 700 }, { unit: "d", x: 130, y: 823 }];
    const guesses = new Map<string, [number, number]>([["a", [1, 2]], ["b", [1, 3]], ["c", [1, 6]], ["d", [2, 2]], ["e", [2, 4]], ["g", [4, 1]], ["h", [4, 2]]]);
    expect(Object.fromEntries(placeUnits(all, guesses)!.places)).toEqual(board);
  });

  it("sees no board in a row of portraits, or in too few names", () => {
    const row = Object.keys(board).map((unit, i) => ({ unit, x: 100 + i * 110, y: 500 }));
    expect(placeUnits(row, new Map([["a", [1, 1]]]))).toBeNull();
    expect(placeUnits(labels.slice(0, 3), new Map([["a", [1, 2]]]))).toBeNull();
  });

  it("takes a board drawn with its rows far apart, and not the list beside it", () => {
    // As read from a video, names 25 px high; the list's are larger and line up with some of them.
    const at = (unit: string, x: number, y: number, size = 25): Label => ({ unit, x, y, size });
    const drawn = [at("a", 248, 255), at("b", 362, 255), at("c", 473, 256, 29), at("d", 588, 256), at("e", 418, 370), at("f", 192, 596), at("g", 532, 595), at("h", 871, 596, 21)];
    const list = [at("e", 1153, 181, 36), at("f", 1166, 303, 37), at("a", 1166, 424, 36), at("h", 1166, 546, 37)];
    const beside = [{ x: 1620, y: 180 }, { x: 903, y: 607 }, { x: 160, y: 695 }, { x: 480, y: 696 }];
    expect(Object.fromEntries(placeUnits([...list, ...drawn], new Map(), beside)!.places))
      .toEqual({ a: [1, 2], b: [1, 3], c: [1, 4], d: [1, 5], e: [2, 3], f: [4, 1], g: [4, 4], h: [4, 7] });
  });

  it("takes the lattice the names lie on, not a wider one that they are near", () => {
    // Only four of nine names read, rows far apart; a cell a third wider takes them in as well, each a bit off.
    const read: Label[] = [["a", 588, 255, 25], ["b", 248, 255, 26], ["c", 646, 594, 20], ["d", 192, 596, 25]].map(([unit, x, y, size]) => ({ unit, x, y, size }) as Label);
    const guesses = new Map<string, [number, number]>([["b", [1, 2]], ["d", [4, 1]]]);
    expect(Object.fromEntries(placeUnits(read, guesses)!.places)).toEqual({ a: [1, 5], b: [1, 2], c: [4, 5], d: [4, 1] });
  });

  it("does not take every other cell for all of them", () => {
    const read: Label[] = [["a", 248, 255], ["b", 474, 255], ["c", 701, 255], ["d", 814, 445]].map(([unit, x, y]) => ({ unit, x, y, size: 25 }) as Label);
    const guesses = new Map<string, [number, number]>([["a", [1, 2]]]);
    expect(placeUnits(read, guesses)?.places.get("d")).toEqual([3, 7]);
    expect(placeUnits(read.map(({ unit, x, y }) => ({ unit, x, y })), guesses)?.places.get("d")).toEqual([2, 4]);
  });

  it("sees no board in a row of portraits under the same names", () => {
    // Labels say who the carry and the tank are; three rows' height above the portraits, as it happens.
    const names = ["a", "b", "c", "d", "e", "f", "g", "h"];
    const row = names.map((unit, i) => ({ unit, x: 162 + i * 161, y: 1908, size: 43 }));
    const above = [{ unit: "b", x: 242, y: 1534, size: 43 }, { unit: "a", x: 702, y: 1530, size: 46 }, { unit: "c", x: 465, y: 1530, size: 47 }];
    expect(placeUnits([...row, ...above], new Map())).toBeNull();
  });

  it("tells where the board begins by what is written beside it, or leaves it open", () => {
    // Column 7 is empty, and so is row 2: nothing in the names themselves says which columns these are.
    const some = labels.filter((l) => ["a", "b", "g", "h"].includes(l.unit));
    const right = some.map((l) => ({ ...l, x: l.x + 400 }));
    expect(placeUnits(right, new Map())).toBeNull();
    const texts = [125 - 114, 125 + 7 * 114 + 20].flatMap((x) => Array.from({ length: 4 }, (_, i) => ({ x: x + 400, y: 150 + i * 80 })));
    const where = { a: [1, 2], b: [1, 3], g: [4, 1], h: [4, 3] };
    expect(Object.fromEntries(placeUnits(right, new Map(), texts)!.places)).toEqual(where);
    // At the edge of the picture there is no room for another column.
    expect(Object.fromEntries(placeUnits(some, new Map())!.places)).toEqual(where);
  });

  it("knows where other names may stand", () => {
    const board = otherSpots(labels);
    const near = (x: number, y: number) => board.some((s) => Math.abs(s.x - x) < 8 && Math.abs(s.y - y) < 8);
    expect(near(125 + 3 * 114, 153)).toBe(true);
    expect(near(125 + 57 + 1 * 114, 153 + 86)).toBe(true);
    // One that is read already, and one between two cells.
    expect(near(125 + 1 * 114, 153)).toBe(false);
    expect(near(125 + 57, 153)).toBe(false);
    expect(otherSpots(labels.slice(0, 3))).toEqual([]);
  });

  it("is not taken in by rows of portraits that name the same units", () => {
    // Four stages below the board, the same units in other orders, evenly apart.
    const strips = [["a", "b", "c", "d"], ["b", "a", "d", "e", "x"], ["c", "e", "a", "b", "f", "g"], ["a", "c", "b", "e", "g", "f", "h", "d"]]
      .flatMap((row, r) => row.map((unit, i) => ({ unit, x: 100 + i * 106, y: 620 + r * 230 })));
    expect(Object.fromEntries(placeUnits([...labels, ...strips], new Map(), [], new Set(Object.keys(board)))!.places)).toEqual(board);
    expect(placeUnits(strips, new Map(), [], new Set(Object.keys(board)))).toBeNull();
  });

  it("is not thrown off by names elsewhere that happen to line up", () => {
    // In a list left of the board, on its rows, but more than a board's width from its last column.
    const list = [{ unit: "c", x: 125 - 5 * 114, y: 153 }, { unit: "h", x: 125 - 4.5 * 114, y: 153 + 3 * 86 }, { unit: "z", x: 125 - 5 * 114, y: 153 + 2 * 86 }];
    expect(Object.fromEntries(placeUnits([...list, ...labels].map((l) => ({ ...l, x: l.x + 700 })), new Map([["a", [1, 2]]]), [], new Set(Object.keys(board)))!.places)).toEqual(board);
  });

  it("takes the board with the lineup's units, of two", () => {
    const early = ["p", "q", "r", "s", "t"].map((unit, i) => ({ unit, x: 900 + [0, 2, 4, 1, 3][i]! * 40, y: 153 + (i < 3 ? 0 : 60) }));
    expect(Object.fromEntries(placeUnits([...labels, ...early], new Map([["a", [1, 2]]]), [], new Set(Object.keys(board)))!.places)).toEqual(board);
  });
});

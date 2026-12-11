// Where a board begins, from the board itself (S38): guides draw the empty
// cells all alike, and beside the board there are none. Names alone often fit
// the board in two places, a column apart, and models count the cells wrong.

import type { Pixels } from "@tft-master/vision";
import { freeCells, type Lattice } from "./lattice.ts";

/** A place on a board's lattice without a name, and how much it looks like the board's empty cells, −1 to 1. */
export interface CellLook {
  x: number;
  y: number;
  like: number;
}

/** The part of a cell over its name is compared, drawn this small. */
const GRID = 14;
const PART = 0.9;
const ABOVE = 0.8;
const MIN_KNOWN = 4;

/** How the places look that may or may not be on the board, next to those that must be. */
export function cellLooks(p: Pixels, lattice: Lattice): CellLook[] {
  const width = 2 * lattice.half;
  const free = freeCells(lattice).flatMap((c) => {
    const look = patch(p, c.x - (PART * width) / 2, c.y - ABOVE * lattice.height, PART * width, PART * lattice.height);
    return look ? [{ ...c, look }] : [];
  });
  const rows = lattice.cells.map((c) => c.row);
  const halves = lattice.cells.map((c) => c.half);
  // Between the names there is nothing but board, wherever it begins.
  const known = free.filter((c) => c.row >= Math.min(...rows) && c.row <= Math.max(...rows) && c.half >= Math.min(...halves) && c.half <= Math.max(...halves));
  if (known.length < MIN_KNOWN) return [];
  return free.filter((c) => !known.includes(c)).map(({ x, y, look }) => {
    // Some of the known ones have a portrait or an arrow reaching into them.
    const like = known.map((k) => alike(look, k.look)).sort((a, b) => b - a)[Math.floor(known.length / 3)]!;
    return { x: Math.round(x), y: Math.round(y), like: Math.round(like * 100) / 100 };
  });
}

/** Brightness of a part of the picture on a small grid, less its mean; null when it is not all in the picture. */
function patch(p: Pixels, left: number, top: number, width: number, height: number): Float64Array | null {
  if (left < 0 || top < 0 || left + width > p.width || top + height > p.height) return null;
  const out = new Float64Array(GRID * GRID);
  for (let r = 0; r < GRID; r++) {
    for (let c = 0; c < GRID; c++) {
      const x1 = Math.floor(left + ((c + 1) * width) / GRID);
      const y1 = Math.floor(top + ((r + 1) * height) / GRID);
      let sum = 0;
      let n = 0;
      for (let y = Math.floor(top + (r * height) / GRID); y < y1; y++) {
        for (let x = Math.floor(left + (c * width) / GRID); x < x1; x++) {
          const i = (y * p.width + x) * 4;
          sum += 0.11 * p.data[i]! + 0.59 * p.data[i + 1]! + 0.3 * p.data[i + 2]!;
          n++;
        }
      }
      out[r * GRID + c] = sum / Math.max(1, n);
    }
  }
  const mean = out.reduce((a, v) => a + v, 0) / out.length;
  return out.map((v) => v - mean);
}

function alike(a: Float64Array, b: Float64Array): number {
  let ab = 0;
  let aa = 0;
  let bb = 0;
  for (let i = 0; i < a.length; i++) {
    ab += a[i]! * b[i]!;
    aa += a[i]! * a[i]!;
    bb += b[i]! * b[i]!;
  }
  return aa && bb ? ab / Math.sqrt(aa * bb) : 0;
}

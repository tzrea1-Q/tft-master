// Where the units stand, from where their names are drawn (S36). On a guide's
// board the names lie on a lattice: rows evenly apart, every other row half a
// cell over. Fitted to the names this machine read, it tells exactly how the
// units stand to one another. Which row and column that starts at is settled by
// the model's own guesses, or by what else is written around the board. Models
// count hexagons too badly to be believed by themselves.

export interface Label {
  unit: string;
  x: number;
  y: number;
  /** Of the text, in pixels: cells are never as close together as that. */
  size?: number;
}

/** Cells from some origin: rows down, half-columns to the right. */
interface Cell {
  unit: string;
  row: number;
  half: number;
}

export interface Lattice {
  cells: Cell[];
  /** Where row 0, half-column 0 is, and how far apart they are, in pixels. */
  x: number;
  y: number;
  half: number;
  height: number;
}

const MIN_UNITS = 4;
/** One of the four may be a unit the model left out, worth half. */
const MIN_SCORE = 3.5;
/** Rows of hexagons are this many columns apart, more or less, as guides draw them: some leave them room for the items. */
const ROWS = Array.from({ length: 17 }, (_, i) => 0.72 + i * 0.02);
/** Few are drawn that far apart: they have to explain one name more. */
const USUAL = 0.92;
/** How much larger or smaller than another a name on the same board may be read. */
const SIZES = 1.35;
/** A cell is four or five names' height wide; few names may also lie on every other cell of a board twice as large. */
const WIDEST = 7;
const TOLERANCE = 0.14;
/** What a name counts less for lying beside its cell: it may be as much as 0.28 off. */
const SLOPPY = 5;

/**
 * The lattice that explains the names best. Every unit on it counts for it, by
 * `worth`; every name that lies between its cells counts against it: on a real
 * board there are none, while in rows of portraits, as guides draw the stages of
 * a game, some names always happen to line up and the rest do not.
 */
function fit(labels: readonly Label[], worth: (unit: string) => number = () => 1): Lattice | null {
  let best: (Lattice & { score: number; off: number }) | null = null;
  const sizes = labels.map((l) => l.size ?? 0).sort((a, b) => a - b);
  const minHalf = 1.1 * (sizes[Math.floor(sizes.length / 2)] ?? 0);
  for (const a of labels) {
    for (const b of labels) {
      const dx = b.x - a.x;
      if (a.unit === b.unit || dx <= 0) continue;
      const size = ((a.size ?? 0) + (b.size ?? 0)) / 2;
      // A list beside the board is written in another size: its names are neither on the board nor between its cells.
      const like = (l: Label) => !size || !l.size || (l.size < size * SIZES && l.size > size / SIZES / 1.2);
      if (!like(a) || !like(b)) continue;
      for (let halves = 1; halves <= 13 && dx / halves >= minHalf; halves++) {
        const half = dx / halves;
        if (size && 2 * half > WIDEST * size) continue;
        for (const ratio of ROWS) {
          const height = 2 * half * ratio;
          const rows = (b.y - a.y) / height;
          // The pair itself has to lie on it; that settles the size.
          if (Math.abs(rows - Math.round(rows)) > TOLERANCE || Math.abs(Math.round(rows)) > 3 || (Math.round(rows) - halves) % 2 !== 0) continue;
          const on: (Cell & { off: number })[] = [];
          const between: { row: number; half: number }[] = [];
          for (const l of labels) {
            if (!like(l)) continue;
            const row = (l.y - a.y) / height;
            const at = (l.x - a.x) / half;
            if (Math.abs(row) > 3.5 || Math.abs(at) > 14) continue;
            const cell = { unit: l.unit, row: Math.round(row), half: Math.round(at), off: Math.abs(row - Math.round(row)) + Math.abs(at - Math.round(at)) / 2 };
            if (Math.abs(row - cell.row) > TOLERANCE || Math.abs(at - cell.half) > 2 * TOLERANCE || (cell.row - cell.half) % 2 !== 0) between.push({ row, half: at });
            else on.push(cell);
          }
          if (on.length < MIN_UNITS || on.length < (best?.score ?? 0)) continue;
          // Names elsewhere in the picture may line up by chance: a board is four rows of seven cells, wherever those have most.
          for (const row of new Set(on.map((c) => c.row))) {
            for (const left of new Set(on.map((c) => c.half))) {
              const found = new Map<string, Cell & { off: number }>();
              for (const c of on) {
                if (c.row < row || c.row > row + 3 || c.half < left || c.half > left + 13) continue;
                if ((found.get(c.unit)?.off ?? Infinity) > c.off) found.set(c.unit, c);
              }
              const cells = [...found.values()];
              if (cells.length < MIN_UNITS || new Set(cells.map((c) => `${c.row},${c.half}`)).size < cells.length) continue;
              // A row of portraits, even with a name that happens to be in line with it, is no board.
              const inRow = (r: number) => cells.filter((c) => c.row === r).length;
              const fullest = [0, 1, 2, 3].map((n) => row + n).reduce((a, b) => (inRow(b) > inRow(a) ? b : a));
              // Nor do names count that the row has as well: they are written above it, as the carry and the tank.
              const there = new Set(on.filter((c) => c.row === fullest).map((c) => c.unit));
              if (cells.filter((c) => c.row !== fullest && !there.has(c.unit)).length < (inRow(fullest) > 4 ? 2 : 1)) continue;
              const bottom = Math.max(...cells.map((c) => c.row));
              const right = Math.max(...cells.map((c) => c.half));
              const against = between.filter((n) => n.row > row - 0.5 && n.row < bottom + 0.5 && n.half > left - 1 && n.half < right + 1).length;
              const explained = cells.reduce((sum, c) => sum + worth(c.unit), 0) - against;
              if (explained < MIN_SCORE) continue;
              const score = explained - SLOPPY * cells.reduce((sum, c) => sum + c.off, 0) - (ratio > USUAL ? 1 : 0);
              // A finer lattice takes in anything: of two as good, the coarser one.
              const off = cells.reduce((sum, c) => sum + c.off, 0) / cells.length - half / 1e5;
              if (!best || score > best.score || (score === best.score && off < best.off)) best = { cells, score, off, x: a.x, y: a.y, half, height };
            }
          }
        }
      }
    }
  }
  return best;
}

export interface Spot {
  x: number;
  y: number;
}

const MAX_BOARDS = 3;
/** How much a place looks like the board's empty cells when it is one, and when it is none. */
const EMPTY = 0.65;
const BARE = 0.5;

/** The boards the names in a picture make. */
export function boardsOf(labels: readonly Label[]): Lattice[] {
  const boards: Lattice[] = [];
  let rest = [...labels];
  while (boards.length < MAX_BOARDS) {
    const lattice = fit(rest);
    if (!lattice) break;
    boards.push(lattice);
    const on = new Set(lattice.cells.map((c) => `${c.unit}:${c.row},${c.half}`));
    rest = rest.filter((l) => !on.has(`${l.unit}:${Math.round((l.y - lattice.y) / lattice.height)},${Math.round((l.x - lattice.x) / lattice.half)}`));
  }
  return boards;
}

/** Where on the boards of a picture other names may stand, between and around those read; `width` is a cell's. */
export const otherSpots = (labels: readonly Label[]): (Spot & { width: number })[] =>
  boardsOf(labels).flatMap((l) => freeCells(l).map(({ x, y }) => ({ x, y, width: 2 * l.half })));

/** The places without a name that may be on the board: all that are no further from the names than a board is large. */
export function freeCells({ cells, x, y, half, height }: Lattice): (Spot & { row: number; half: number })[] {
  const rows = cells.map((c) => c.row);
  const halves = cells.map((c) => c.half);
  const taken = new Set(cells.map((c) => `${c.row},${c.half}`));
  const spots: (Spot & { row: number; half: number })[] = [];
  for (let row = Math.max(...rows) - 3; row <= Math.min(...rows) + 3; row++) {
    for (let h = Math.max(...halves) - 13; h <= Math.min(...halves) + 13; h++) {
      if ((row - h) % 2 === 0 && !taken.has(`${row},${h}`)) spots.push({ x: x + h * half, y: y + row * height, row, half: h });
    }
  }
  return spots;
}

export interface Board {
  /** [row, column], rows from the front, both from 1. */
  places: Map<string, [number, number]>;
  /** The middle of each unit's name in the picture. */
  spots: Map<string, Spot>;
  /** How far apart cells are in the picture. */
  width: number;
  height: number;
}

/**
 * [row, column] of each unit whose name is on the board's lattice, rows from the
 * front, both from 1; null when the names do not make a board, or it cannot be
 * told where the board begins. Of several boards it is the one that has most of
 * `units`, the lineup's own. `others` is where the rest of the text is, `looks`
 * how the places look that may be the board's empty cells (cells.ts).
 */
export function placeUnits(
  labels: readonly Label[], guesses: ReadonlyMap<string, readonly [number, number]>, others: readonly Spot[] = [], units?: ReadonlySet<string>,
  looks: readonly (Spot & { like: number })[] = [],
): Board | null {
  const lattice = fit(labels, (unit) => (!units || units.has(unit) ? 1 : 0.5));
  if (!lattice) return null;
  const { cells } = lattice;
  const minRow = Math.min(...cells.map((c) => c.row));
  const minHalf = Math.min(...cells.map((c) => c.half));
  // The looks are of this lattice if they lie on it.
  const seen = looks.flatMap((l) => {
    const row = (l.y - lattice.y) / lattice.height;
    const half = (l.x - lattice.x) / lattice.half;
    if (Math.abs(row - Math.round(row)) > TOLERANCE || Math.abs(half - Math.round(half)) > TOLERANCE || (Math.round(row) - Math.round(half)) % 2 !== 0) return [];
    return [{ row: Math.round(row), half: Math.round(half), like: l.like }];
  });
  const ways: { places: Map<string, [number, number]>; wrong: number; agree: number; over: number }[] = [];
  for (let top = 1; top <= 4; top++) {
    for (let left = 0; left <= 13; left++) {
      const places = new Map<string, [number, number]>();
      for (const c of cells) {
        const row = c.row - minRow + top;
        const half = c.half - minHalf + left;
        // Rows 2 and 4 stand half a cell to the right.
        const column = (half - ((row - 1) % 2)) / 2 + 1;
        if (row > 4 || !Number.isInteger(column) || column < 1 || column > 7) break;
        places.set(c.unit, [row, column]);
      }
      if (places.size < cells.length) continue;
      const agree = [...guesses].filter(([unit, [r, c]]) => places.get(unit)?.[0] === r && places.get(unit)?.[1] === c).length;
      // Laid wrong, the board would reach over what is written beside it, or out of the picture.
      const x0 = lattice.x + (minHalf - left - 1) * lattice.half;
      const y0 = lattice.y + (minRow - top + 0.5) * lattice.height;
      const over = others.filter((o) => o.x > x0 && o.x < x0 + 15 * lattice.half && o.y > y0 && o.y < y0 + 4 * lattice.height).length + (x0 < -lattice.half / 2 ? 100 : 0);
      const inside = (c: { row: number; half: number }) => {
        const row = c.row - minRow + top;
        const column = (c.half - minHalf + left - ((row - 1) % 2)) / 2 + 1;
        return row >= 1 && row <= 4 && column >= 1 && column <= 7;
      };
      // An empty cell that would not be on the board, or a place on it with none; something may be drawn over a few.
      const wrong = seen.reduce((sum, c) => sum + (c.like >= EMPTY ? Number(!inside(c)) : c.like < BARE ? Number(inside(c)) / 2 : 0), 0);
      ways.push({ places, wrong: Math.floor(wrong), agree, over });
    }
  }
  ways.sort((a, b) => a.wrong - b.wrong || b.agree - a.agree || a.over - b.over);
  const [best, next] = ways;
  if (!best) return null;
  // Two ways just as good: it stays open.
  if (next && next.wrong === best.wrong && next.agree === best.agree && next.over === best.over) return null;
  const spots = new Map(cells.map((c) => [c.unit, { x: lattice.x + c.half * lattice.half, y: lattice.y + c.row * lattice.height }]));
  return { places: best.places, spots, width: 2 * lattice.half, height: lattice.height };
}

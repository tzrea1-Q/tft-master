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
}

/** Cells from some origin: rows down, half-columns to the right. */
interface Cell {
  unit: string;
  row: number;
  half: number;
}

interface Lattice {
  cells: Cell[];
  /** Where row 0, half-column 0 is, and how far apart they are, in pixels. */
  x: number;
  y: number;
  half: number;
  height: number;
}

const MIN_UNITS = 4;
/** Rows of hexagons are this many columns apart, more or less, as guides draw them. */
const ROWS = Array.from({ length: 11 }, (_, i) => 0.7 + i * 0.02);
const TOLERANCE = 0.14;

function fit(labels: readonly Label[]): Lattice | null {
  const units = new Set(labels.map((l) => l.unit)).size;
  let best: (Lattice & { off: number }) | null = null;
  for (const a of labels) {
    for (const b of labels) {
      const dx = b.x - a.x;
      if (a.unit === b.unit || dx <= 0) continue;
      for (let halves = 1; halves <= 12; halves++) {
        const half = dx / halves;
        for (const ratio of ROWS) {
          const height = 2 * half * ratio;
          const rows = (b.y - a.y) / height;
          // The pair itself has to lie on it; that settles the size.
          if (Math.abs(rows - Math.round(rows)) > TOLERANCE || Math.abs(Math.round(rows)) > 3 || (Math.round(rows) - halves) % 2 !== 0) continue;
          const found = new Map<string, Cell & { off: number }>();
          for (const l of labels) {
            const row = (l.y - a.y) / height;
            const at = (l.x - a.x) / half;
            const cell = { unit: l.unit, row: Math.round(row), half: Math.round(at), off: Math.abs(row - Math.round(row)) + Math.abs(at - Math.round(at)) / 2 };
            if (Math.abs(row - cell.row) > TOLERANCE || Math.abs(at - cell.half) > 2 * TOLERANCE || (cell.row - cell.half) % 2 !== 0) continue;
            if ((found.get(l.unit)?.off ?? Infinity) > cell.off) found.set(l.unit, cell);
          }
          const cells = [...found.values()];
          const span = (key: "row" | "half") => Math.max(...cells.map((c) => c[key])) - Math.min(...cells.map((c) => c[key]));
          if (span("row") > 3 || span("half") > 13 || new Set(cells.map((c) => `${c.row},${c.half}`)).size < cells.length) continue;
          // A finer lattice takes in anything: of two with as many units, the coarser one.
          const off = cells.reduce((s, c) => s + c.off, 0) / cells.length - half / 1e5;
          if (!best || cells.length > best.cells.length || (cells.length === best.cells.length && off < best.off)) best = { cells, off, x: a.x, y: a.y, half, height };
        }
      }
    }
  }
  // A row of portraits is no board.
  if (!best || best.cells.length < Math.max(MIN_UNITS, 0.6 * units) || new Set(best.cells.map((c) => c.row)).size < 2) return null;
  return best;
}

export interface Spot {
  x: number;
  y: number;
}

/** Where on the board other names may stand, between and around those read. */
export function otherSpots(labels: readonly Label[]): { spots: Spot[]; width: number; height: number } | null {
  const lattice = fit(labels);
  if (!lattice) return null;
  const { cells, x, y, half, height } = lattice;
  const rows = cells.map((c) => c.row);
  const halves = cells.map((c) => c.half);
  const taken = new Set(cells.map((c) => `${c.row},${c.half}`));
  const spots: Spot[] = [];
  for (let row = Math.max(...rows) - 3; row <= Math.min(...rows) + 3; row++) {
    for (let h = Math.max(...halves) - 13; h <= Math.min(...halves) + 13; h++) {
      if ((row - h) % 2 === 0 && !taken.has(`${row},${h}`)) spots.push({ x: x + h * half, y: y + row * height });
    }
  }
  return { spots, width: 2 * half, height };
}

/**
 * [row, column] of each unit whose name is on the board's lattice, rows from the
 * front, both from 1; null when the names do not make a board, or it cannot be
 * told where the board begins. `others` is where the rest of the text is.
 */
export function placeUnits(labels: readonly Label[], guesses: ReadonlyMap<string, readonly [number, number]>, others: readonly Spot[] = []): Map<string, [number, number]> | null {
  const lattice = fit(labels);
  if (!lattice) return null;
  const { cells } = lattice;
  const minRow = Math.min(...cells.map((c) => c.row));
  const minHalf = Math.min(...cells.map((c) => c.half));
  const ways: { places: Map<string, [number, number]>; agree: number; over: number }[] = [];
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
      ways.push({ places, agree, over });
    }
  }
  ways.sort((a, b) => b.agree - a.agree || a.over - b.over);
  const [best, next] = ways;
  if (!best) return null;
  // Two ways just as good: it stays open.
  return next && next.agree === best.agree && next.over === best.over ? null : best.places;
}

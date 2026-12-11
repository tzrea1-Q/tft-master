// What this machine can tell of a guide's picture without a model: its text,
// the item icons in it and the team codes printed on it, each with its place.

import { codeUnits, findTeamCodes, type GameDatabase, type TeamCodeTable } from "@tft-master/data";
import { crop, findIcons, readBox, readText, type Box, type Detector, type IconLibrary, type Pixels, type Reader } from "@tft-master/vision";
import { cellLooks, type CellLook } from "./cells.ts";
import { boardsOf, otherSpots, type Label } from "./lattice.ts";
import { namesOf, type Names } from "./names.ts";

export interface PictureFacts {
  width: number;
  height: number;
  lines: { text: string; score: number; box: Box }[];
  icons: { itemId: string; box: Box }[];
  /** Units of each code; `maybe` when the number could be several. */
  codes: { code: string; units: string[]; maybe: string[][] }[];
  /** How the places around the boards' names look: they tell where a board begins. */
  cells?: CellLook[];
}

export interface PictureTools {
  detector: Detector;
  reader: Reader;
  icons: IconLibrary;
}

/** Readings below this are noise from the artwork. */
const MIN_SCORE = 0.6;
/** Enough when it only has to tell which of the expected units it is. */
const MIN_GUESS = 0.4;

export async function pictureFacts(p: Pixels, tools: PictureTools, db: GameDatabase, table: TeamCodeTable | null): Promise<PictureFacts> {
  const names = namesOf(db);
  const all = await readText(p, tools.detector, tools.reader);
  const codes = decodeCodes(all.map((l) => l.text).join("\n"), db, table);
  // A code tells which units to expect: a name read badly is the one of them it looks like.
  const expected = [...new Set(codes.flatMap((c) => [...c.units, ...c.maybe.flat()]))];
  const lines = all.flatMap((l) => {
    if (names.resolve("unit", l.text)) return l.score >= MIN_SCORE ? [l] : [];
    const id = l.text.length > 1 && l.text.length <= 5 && l.score >= MIN_GUESS ? names.closest(l.text, expected) : null;
    if (id) return [{ ...l, text: names.nameOf(id) }];
    return l.score >= MIN_SCORE ? [l] : [];
  });
  lines.push(...await namesOnBoard(p, lines, tools.reader, names, expected));
  // Icons are drawn from about the height of small print to a tenth of the picture.
  const side = Math.min(p.width, p.height);
  const icons = withoutRecipes(findIcons(p, tools.icons, { minSize: Math.max(16, Math.round(side * 0.018)), maxSize: Math.round(side * 0.1) }))
    .map(({ id, box }) => ({ itemId: id, box }));
  lines.push(...await namesOverIcons(p, lines, icons, tools.reader, names, expected));
  return {
    width: p.width,
    height: p.height,
    lines: lines.map(({ text, score, box }) => ({ text, score, box })),
    icons,
    codes,
    cells: boardsOf(unitLabels(lines, names)).flatMap((l) => cellLooks(p, l)),
  };
}

/** The names written level, as on a board. */
const unitLabels = (lines: PictureFacts["lines"], names: Names): Label[] =>
  lines.flatMap((l) => {
    const unit = l.box.width > l.box.height ? names.resolve("unit", l.text) : null;
    return unit ? [{ unit, x: l.box.left + l.box.width / 2, y: l.box.top + l.box.height / 2, size: l.box.height }] : [];
  });

/** Names are small on a board, over the portraits, and easily missed: where there may be more of them, look again. */
async function namesOnBoard(p: Pixels, lines: PictureFacts["lines"], reader: Reader, names: Names, expected: readonly string[]): Promise<PictureFacts["lines"]> {
  const read = unitLabels(lines, names);
  const free = otherSpots(read);
  if (!free.length) return [];
  const tall = read.map((l) => l.size!).sort((a, b) => a - b)[Math.floor(read.length / 2)]!;
  const spots = free.map((s) => {
    const width = Math.round(0.72 * s.width);
    return { left: Math.round(s.x - width / 2), top: Math.round(s.y - tall / 2), width, height: Math.round(tall) };
  }).filter((b) => b.left >= 0 && b.top >= 0 && b.left + b.width <= p.width && b.top + b.height <= p.height);
  const found: PictureFacts["lines"] = [];
  for (let i = 0; i < spots.length; i += 8) {
    const part = spots.slice(i, i + 8);
    const texts = await reader.read(part.map((b) => crop(p, b.left, b.top, b.width, b.height)));
    texts.forEach(({ text, score }, n) => {
      const id = names.resolve("unit", text) ?? (score >= MIN_GUESS && text.length > 1 ? names.closest(text, expected) : null);
      if (id) found.push({ text: names.nameOf(id), score, box: part[n]! });
    });
  }
  return found;
}

/**
 * Units in a row, each with its name written downwards and its items below: a
 * name that was missed is where the others' are, as seen from their items.
 */
async function namesOverIcons(
  p: Pixels, lines: PictureFacts["lines"], icons: PictureFacts["icons"], reader: Reader, names: Names, expected: readonly string[],
): Promise<PictureFacts["lines"]> {
  const groups = iconGroups(icons).map(({ box }) => ({ box, name: lineBy(box, box.height, lines, names) }));
  const found: PictureFacts["lines"] = [];
  for (const g of groups) {
    if (g.name) continue;
    const others = groups.filter((o) => o.name && o.name.box.height > o.name.box.width && o.name.box.top < o.box.top && Math.abs(o.box.top - g.box.top) < 0.4 * g.box.height);
    if (!others.length) continue;
    const middle = (of: (o: (typeof others)[number]) => number) => others.map(of).sort((a, b) => a - b)[Math.floor(others.length / 2)]!;
    const top = Math.min(...others.map((o) => o.name!.box.top));
    const box = { left: Math.round(g.box.left + middle((o) => o.name!.box.left - o.box.left)), top, width: middle((o) => o.name!.box.width), height: 0 };
    // However many characters it has: those that fit above the items.
    let best: PictureFacts["lines"][number] | null = null;
    for (let height = g.box.top - top; height >= 1.4 * box.width; height -= Math.round(box.width / 3)) {
      const { text, score } = await readBox(p, { ...box, height }, reader);
      const id = text.length < 2 ? null : names.resolve("unit", text) ?? (score >= MIN_GUESS ? names.closest(text, expected) : null);
      if (id && score > (best?.score ?? 0)) best = { text: names.nameOf(id), score, box: { ...box, height } };
    }
    if (best) found.push(best);
  }
  return found;
}

/** The unit's name that a group of icons stands over or under, if one does. */
export function nameBy(group: Box, size: number, lines: PictureFacts["lines"], names: Names): string | null {
  return lineBy(group, size, lines, names)?.name ?? null;
}

/**
 * The unit whose portrait is left of a group of icons, as lists of items are
 * drawn: its name is on the portrait's lower edge, level with the icons or a
 * little below them.
 */
export function nameLeftOf(group: Box, size: number, lines: PictureFacts["lines"], names: Names): string | null {
  const near = lines.flatMap(({ text, box: b }) => {
    const gap = group.left - (b.left + b.width);
    const below = b.top + b.height / 2 - group.top;
    if (gap < 0 || gap > 8 * size || below < -0.6 * size || below > 4 * size || text.length > 8) return [];
    const within = names.within("unit", text);
    const exact = names.resolve("unit", text);
    // "永恩主C": less sure, as it may also be a remark.
    const id = exact ?? (within.length === 1 ? names.resolve("unit", within[0]!) : null);
    return id ? [{ name: names.nameOf(id), far: gap + Math.abs(below) + (exact ? 0 : 1000) }] : [];
  }).sort((a, b) => a.far - b.far);
  return near[0]?.name ?? null;
}

function lineBy(group: Box, size: number, lines: PictureFacts["lines"], names: Names): { name: string; box: Box } | null {
  const near = lines.flatMap((l) => {
    const b = l.box;
    const beside = Math.min(group.left + group.width, b.left + b.width) - Math.max(group.left, b.left);
    const gap = Math.max(b.top - (group.top + group.height), group.top - (b.top + b.height));
    if (beside <= 0 || gap > 1.5 * size) return [];
    const id = names.resolve("unit", l.text);
    return id ? [{ name: names.nameOf(id), box: b, gap }] : [];
  }).sort((a, b) => a.gap - b.gap);
  return near[0] ?? null;
}

/** Some guides draw an item's two components small under it: they are not items of their own. */
export function withoutRecipes<T extends { box: Box }>(icons: readonly T[]): T[] {
  return icons.filter(({ box: b }) => !icons.some(({ box: a }) =>
    b.width < 0.65 * a.width && b.left >= a.left - 0.3 * a.width && b.left + b.width <= a.left + 1.3 * a.width
    && b.top >= a.top + 0.5 * a.height && b.top <= a.top + 1.4 * a.height));
}

/** Icons side by side, as the items of one unit are drawn: rows from the top, left to right. */
export function iconGroups(icons: PictureFacts["icons"]): { items: string[]; box: Box }[] {
  const left = [...icons].sort((a, b) => a.box.left - b.box.left);
  const groups: PictureFacts["icons"][] = [];
  for (const icon of left) {
    const near = groups.find((g) => {
      const last = g.at(-1)!.box;
      const gap = icon.box.left - (last.left + last.width);
      // The items of the next unit may follow closely, but not as closely as these to one another.
      const before = g.length > 1 ? last.left - (g.at(-2)!.box.left + g.at(-2)!.box.width) : gap;
      return Math.abs(last.top - icon.box.top) < 0.35 * last.height && Math.abs(last.width - icon.box.width) < 0.3 * last.width
        && gap < 0.3 * last.width && gap < before + 0.15 * last.width;
    });
    if (near) near.push(icon);
    else groups.push([icon]);
  }
  return groups.map((g) => {
    const [first, last] = [g[0]!.box, g.at(-1)!.box];
    return { items: g.map((i) => i.itemId), box: { left: first.left, top: first.top, width: last.left + last.width - first.left, height: first.height } };
  }).sort((a, b) => a.box.top - b.box.top || a.box.left - b.box.left);
}

/** The codes in a text with the units they stand for. Codes of another season are left out. */
export function decodeCodes(text: string, db: GameDatabase, table: TeamCodeTable | null): PictureFacts["codes"] {
  const set = Number(/S(\d+)/.exec(db.version.season)?.[1]);
  return findTeamCodes(text).filter((c) => c.set === set).map((c) => {
    const units = table ? codeUnits(c.numbers, db, table) : [];
    return {
      code: c.code,
      units: units.filter((u) => u.sure).map((u) => u.unitIds[0]!),
      maybe: units.filter((u) => !u.sure && u.unitIds.length).map((u) => u.unitIds),
    };
  });
}

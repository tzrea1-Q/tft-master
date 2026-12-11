// Team codes (issue 09, S36): the game's team planner shares a board as
// "02" + ten 3-digit hex numbers + "TFTSet<N>". The numbers are the planner's own
// unit numbers, which nobody publishes for this season; they rise in the order of
// Tencent's chess.js, a few apart from it (research/29 §2.4). Codes whose units
// are known (anchors, in the season config) pin the numbers down between them:
// where the numbers and the order step alike between two anchors, the unit is
// known; elsewhere it is a guess between the few it could be.

import type { GameDatabase } from "./model.ts";

/** A code as printed: OCR may read 0 as O and 1 as l. */
const CODE = /02([0-9a-fA-FoOlI|]{30})\s*TFTSet\s*(\d+)/g;

export interface TeamCode {
  code: string;
  set: number;
  /** The planner's unit numbers, empty slots left out. */
  numbers: number[];
}

/** The team codes in some text, OCR's look-alike characters put right. */
export function findTeamCodes(text: string): TeamCode[] {
  return [...text.matchAll(CODE)].map((m) => {
    const hex = m[1]!.replace(/[oO]/g, "0").replace(/[lI|]/g, "1").toLowerCase();
    const numbers = Array.from({ length: 10 }, (_, i) => parseInt(hex.slice(i * 3, i * 3 + 3), 16)).filter((n) => n > 0);
    return { code: `02${hex}TFTSet${m[2]}`, set: Number(m[2]), numbers };
  });
}

export interface TeamCodeTable {
  /** Numbers whose unit is known. */
  anchors: Readonly<Record<string, string>>;
  /** Numbers that sites print for units they do not know: no unit at all. */
  placeholders: readonly number[];
}

export interface CodeUnit {
  number: number;
  /** The units it can be, likeliest first; one when it is known, none for a placeholder. */
  unitIds: string[];
  /** It is an anchor, or lies between two that step alike. */
  sure: boolean;
}

/** Each number's unit: by the anchors and the order of the season's units. */
export function codeUnits(numbers: readonly number[], db: Pick<GameDatabase, "units">, table: TeamCodeTable): CodeUnit[] {
  const order = [...db.units].sort((a, b) => Number(a.chessId) - Number(b.chessId)).map((u) => u.id);
  const known = new Map(Object.entries(table.anchors).map(([n, id]) => [Number(n), id]));
  // Units added late have numbers after all others: they say nothing about the order.
  const pinned: { number: number; at: number }[] = [];
  for (const [number, id] of [...known].sort((a, b) => a[0] - b[0])) {
    const at = order.indexOf(id);
    if (at > (pinned.at(-1)?.at ?? -1)) pinned.push({ number, at });
  }
  const taken = new Set(known.values());
  return numbers.map((number) => {
    const exact = known.get(number);
    if (exact) return { number, unitIds: [exact], sure: true };
    if (table.placeholders.includes(number)) return { number, unitIds: [], sure: false };
    const below = pinned.filter((p) => p.number < number).at(-1);
    const above = pinned.find((p) => p.number > number);
    const guesses = [
      ...(below ? [{ at: below.at + (number - below.number), far: number - below.number }] : []),
      ...(above ? [{ at: above.at - (above.number - number), far: above.number - number }] : []),
    ].sort((a, b) => a.far - b.far);
    const sure = guesses.length === 2 && guesses[0]!.at === guesses[1]!.at;
    // Every unit between the anchors that no other number stands for; the one the nearer anchor points at first.
    const near = guesses[0]?.at ?? -1;
    const between = order
      .map((id, at) => ({ id, at }))
      .filter(({ id, at }) => at > (below?.at ?? -1) && at < (above?.at ?? Math.min(order.length, near + 1)) && !taken.has(id))
      .sort((a, b) => Math.abs(a.at - near) - Math.abs(b.at - near))
      .map(({ id }) => id);
    return { number, unitIds: sure ? between.slice(0, 1) : between, sure: sure && between.length > 0 };
  });
}

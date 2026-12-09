// Lineup matching (issue 18): rank strategy-library lineups by how much of their
// final board the player already fields.

import type { LevelGoal } from "./season.ts";

export interface EngineLineupUnit {
  unitId: string;
  star: number;
  items: string[];
  carry: boolean;
  /** Where it stands: rows 1 (the front) to 4, columns 1 to 7. */
  at?: { row: number; col: number };
}

/** When to level and roll: go for three stars at a low level, or level first (issue 23). */
export type Tempo = "reroll5" | "reroll6" | "reroll7" | "fast8" | "fast9";

/** How good its guide says a lineup is, the best first. */
export const GRADES = ["S", "A", "B", "C", "D"] as const;
export type Grade = (typeof GRADES)[number];

/** What a unit may wear: whole sets, the usual first, and good single items of the rarer kinds. */
export interface Gear {
  unitId: string;
  sets: string[][];
  artifacts: string[];
  radiants: string[];
  emblems: string[];
}

/** Structurally compatible with @tft-master/data's Lineup. */
export interface EngineLineup {
  id: string;
  name: string;
  units: EngineLineupUnit[];
  /** Units fielded on the way there. */
  boards?: { early: string[]; middle: string[] };
  tempo?: Tempo;
  /** Where the guide departs from the tempo. */
  pace?: { levels: LevelGoal[]; rollAt?: number };
  gear?: Gear[];
  /** Augments the lineup is not worth playing without; one of them will do. */
  needsAugment?: string[];
  augments?: { recommended: string[]; alternatives: string[] };
  /** To take from the carousel, the most wanted first. */
  components?: string[];
  grade?: Grade;
}

/** Where a grade is among all; lineups without one are in the middle. */
const rankOf = (l: EngineLineup) => GRADES.indexOf(l.grade ?? "B");

export interface LineupMatch {
  lineupId: string;
  name: string;
  /** |board ∩ lineup| / |lineup|, over distinct units. */
  ratio: number;
  have: string[];
  missing: string[];
}

export function matchLineups(
  boardUnitIds: readonly string[],
  lineups: readonly EngineLineup[],
  limit = 3,
): LineupMatch[] {
  const board = new Set(boardUnitIds);
  const grades = new Map(lineups.map((l) => [l.id, rankOf(l)]));
  return lineups
    .map((l) => {
      const core = [...new Set(l.units.map((u) => u.unitId))];
      const have = core.filter((id) => board.has(id));
      return {
        lineupId: l.id,
        name: l.name,
        ratio: core.length ? have.length / core.length : 0,
        have,
        missing: core.filter((id) => !board.has(id)),
      };
    })
    .sort((a, b) => b.ratio - a.ratio || grades.get(a.lineupId)! - grades.get(b.lineupId)! || (a.lineupId < b.lineupId ? 1 : a.lineupId > b.lineupId ? -1 : 0))
    .slice(0, limit);
}

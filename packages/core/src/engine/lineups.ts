// Lineup matching (issue 18): rank strategy-library lineups by how much of their
// final board the player already fields.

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

/** How a lineup did once it was built, among those of its tempo. */
export interface Strength {
  grade: "strong" | "even" | "weak";
  /** Only comparable with other lineups': the boards that never got there are not counted. */
  avgRank: number;
  games: number;
  /** E.g. "2026-12-07". */
  date: string;
}

/** Structurally compatible with @tft-master/data's Lineup. */
export interface EngineLineup {
  id: string;
  name: string;
  units: EngineLineupUnit[];
  /** Units fielded on the way there. */
  boards?: { early: string[]; middle: string[] };
  /** Player level at each point, e.g. "8". */
  levels?: { early?: string; middle?: string; final?: string };
  tempo?: Tempo;
  /** Augments the lineup is not worth playing without; one of them will do. */
  needsAugment?: string[];
  augments?: { recommended: string[]; alternatives: string[] };
  /** To take from the carousel, the most wanted first. */
  components?: string[];
  strength?: Strength | null;
}

const GRADES = { strong: 2, even: 1, weak: 0 };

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
  const grades = new Map(lineups.map((l) => [l.id, GRADES[l.strength?.grade ?? "even"]]));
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
    .sort((a, b) => b.ratio - a.ratio || grades.get(b.lineupId)! - grades.get(a.lineupId)! || (a.lineupId < b.lineupId ? 1 : a.lineupId > b.lineupId ? -1 : 0))
    .slice(0, limit);
}

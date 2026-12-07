// Lineup matching (issue 18): rank strategy-library lineups by how much of their
// final board the player already fields.

export interface EngineLineupUnit {
  unitId: string;
  star: number;
  items: string[];
  carry: boolean;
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
}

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
    .sort((a, b) => b.ratio - a.ratio || (a.lineupId < b.lineupId ? 1 : a.lineupId > b.lineupId ? -1 : 0))
    .slice(0, limit);
}

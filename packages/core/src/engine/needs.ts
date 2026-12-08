// What the lineup being built still needs, and how hard that is to find.

import type { EngineDb } from "./db.ts";
import type { EngineLineup } from "./lineups.ts";
import { unitOdds, type UnitOdds } from "./odds.ts";
import type { EngineSeason } from "./season.ts";
import { ownedCopies, wantedStar, type Position } from "./shop.ts";

export interface UnitNeed {
  unitId: string;
  /** The next goal: 1 is to have it at all. */
  star: number;
  /** Copies short of that. */
  missing: number;
  odds: UnitOdds | null;
  /** How to get it into the shop, for a unit that has to be unlocked and has not been owned yet. */
  unlock: string | null;
}

export function lineupNeeds(lineup: EngineLineup, p: Position, db: EngineDb, season: EngineSeason): UnitNeed[] {
  const owned = ownedCopies(p.board, p.bench);
  const names = new Map([...db.units, ...db.traits].map((x) => [x.id, x.name]));
  return [...new Set(lineup.units.map((u) => u.unitId))].flatMap((unitId) => {
    const have = owned.get(unitId) ?? 0;
    const star = [1, 2, 3].find((s) => have < 3 ** (s - 1));
    if (!star || star > wantedStar(unitId, have, [lineup], db)) return [];
    const missing = 3 ** (star - 1) - have;
    const condition = have || p.unlocked?.includes(unitId) ? undefined : season.unlocks.units.find((u) => u.unit === unitId)?.condition;
    return [{
      unitId, star, missing,
      odds: p.level === null ? null : unitOdds({ unitId, want: missing, level: p.level, gold: p.gold, owned }, db, season),
      unlock: condition?.replace(/\{([A-Za-z0-9_]+)\}/g, (whole, id: string) => names.get(id) ?? whole) ?? null,
    }];
  });
}

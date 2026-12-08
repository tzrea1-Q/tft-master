// Units that have to be unlocked: what is still missing (issue 23).

import type { EngineDb } from "./db.ts";
import type { EngineSeason, UnlockCheck } from "./season.ts";
import { ownedCopies, type Position } from "./shop.ts";

export interface UnlockGoal {
  unitId: string;
  name: string;
  /** For the UI. */
  text: string;
  /** Where that can be told from here. */
  progress: { have: number; need: number } | null;
  /** Gold to have when a combat ends. */
  gold: number | null;
  /** Player level it takes. */
  level: number | null;
}

type Seen = Pick<Position, "board" | "gold" | "level">;

function progress(check: UnlockCheck, p: Seen, db: EngineDb): { have: number; need: number } | null {
  const traits = new Map(db.units.map((u) => [u.id, u.traitIds]));
  // Of copies, the best one.
  const board = [...new Map([...p.board].sort((a, b) => a.star - b.star || a.items.length - b.items.length).map((u) => [u.unitId, u])).values()];
  const of = (ids: readonly string[]) => board.filter((u) => traits.get(u.unitId)?.some((t) => ids.includes(t)));
  switch (check.kind) {
    case "gold":
      return p.gold === null ? null : { have: p.gold, need: check.amount };
    case "field":
      return { have: of(check.traits).length, need: check.count };
    case "stars":
      return { have: of(check.traits).reduce((sum, u) => sum + u.star, 0), need: check.sum };
    case "items":
      return { have: Math.max(0, ...of(check.traits).map((u) => u.items.length)), need: check.count };
  }
}

const named = (condition: string, db: EngineDb) =>
  condition.replace(/\{([A-Za-z0-9_]+)\}/g, (whole, id: string) => [...db.units, ...db.traits].find((x) => x.id === id)?.name ?? whole);

/** How to get a unit into the shop; null when it is already, or always is. */
export function unlockCondition(unitId: string, p: Position, db: EngineDb, season: EngineSeason): string | null {
  const entry = season.unlocks.units.find((u) => u.unit === unitId);
  return !entry || p.unlocked?.includes(unitId) || ownedCopies(p.board, p.bench).has(unitId) ? null : named(entry.condition, db);
}

/** Units that must have been unlocked, going by what there is now; `gold` is what a combat just ended with. */
export function unlockedNow(p: Seen & Pick<Position, "bench">, shop: readonly string[], db: EngineDb, season: EngineSeason): string[] {
  const seen = new Set([...p.board, ...p.bench].map((u) => u.unitId).concat(shop));
  return season.unlocks.units.flatMap(({ unit, level, check }) => {
    if (seen.has(unit)) return [unit];
    const now = check && (level === null || (p.level ?? 0) >= level) && progress(check, p, db);
    return now && now.have >= now.need ? [unit] : [];
  });
}

/** What a lineup's units still wait for. */
export function unlockGoals(unitIds: readonly string[], unlocked: readonly string[], p: Seen, db: EngineDb, season: EngineSeason): UnlockGoal[] {
  return [...new Set(unitIds)].flatMap((id) => {
    const entry = season.unlocks.units.find((u) => u.unit === id);
    if (!entry || unlocked.includes(id)) return [];
    const now = entry.check ? progress(entry.check, p, db) : null;
    const name = db.units.find((u) => u.id === id)?.name ?? id;
    return [{
      unitId: id,
      name,
      text: `解锁${name}：${entry.level === null || (p.level ?? 0) >= entry.level ? "" : `${entry.level} 级起，`}${named(entry.condition, db)}${now ? `（现在 ${now.have}/${now.need}）` : ""}`,
      progress: now,
      gold: entry.check?.kind === "gold" ? entry.check.amount : null,
      level: entry.level,
    }];
  });
}

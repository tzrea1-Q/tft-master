// How likely the shop is to show a unit, and what finding it costs (issue 18).
// Only the player's own copies are taken out of the pool: nobody else's are
// known, so this is the best case.

import type { EngineDb } from "./db.ts";
import type { EngineSeason } from "./season.ts";

/** One-star copies of each unit the player owns. */
export type Copies = ReadonlyMap<string, number>;

export interface UnitOdds {
  /** Chance that one refresh shows at least one copy. */
  perRefresh: number;
  /** Gold it takes on average, buying the copies included. */
  expectedGold: number;
  /** Chance to get there with the gold there is; null if that is unknown. */
  withGold: number | null;
}

interface Question {
  unitId: string;
  /** Copies still wanted. */
  want: number;
  level: number;
  gold: number | null;
  owned: Copies;
}

/** Null when the unit cannot come up at this level, or the season's numbers do not cover it. */
export function unitOdds({ unitId, want, level, gold, owned }: Question, db: EngineDb, season: EngineSeason): UnitOdds | null {
  const unit = db.units.find((u) => u.id === unitId);
  const perSlot = (season.shopOdds.byLevel[String(level)]?.[(unit?.cost ?? 0) - 1] ?? 0) / 100;
  const each = season.poolCopies.byCost[String(unit?.cost)]?.copies;
  if (!unit || !perSlot || !each || want < 1) return null;

  // Units not unlocked yet are not in the shop. Which ones are cannot be seen, but the player's own must be.
  const locked = new Set(season.unlocks.units.map((u) => u.unit).filter((id) => id !== unitId && !owned.has(id)));
  // Units of one name are versions of one unit.
  const rivals = new Map(db.units.filter((u) => u.cost === unit.cost && !locked.has(u.id)).map((u) => [u.name, u.id]));
  const mine = owned.get(unitId) ?? 0;
  const others = [...rivals].reduce((n, [name, id]) => (name === unit.name ? n : n + Math.max(0, each - (owned.get(id) ?? 0))), 0);
  const left = each - mine;
  if (left < want) return null;

  /** Chance of one slot once `got` more copies have been bought. */
  const hit = (got: number) => (perSlot * (left - got)) / (left - got + others);
  const { shopSlots, rerollCost } = season.economy;
  let slots = 0;
  for (let got = 0; got < want; got++) slots += 1 / hit(got);

  const bought = want * unit.cost;
  const refreshes = gold === null ? 0 : Math.floor((gold - bought) / rerollCost);
  return {
    perRefresh: 1 - (1 - hit(0)) ** shopSlots,
    expectedGold: (slots / shopSlots) * rerollCost + bought,
    withGold: gold === null ? null : gold < bought ? 0 : chance(refreshes * shopSlots, want, hit),
  };
}

/** Chance of at least `want` hits in that many slots. */
function chance(slots: number, want: number, hit: (got: number) => number): number {
  let got = Array.from({ length: want + 1 }, (_, i) => Number(i === 0));
  for (let slot = 0; slot < slots; slot++) {
    got = got.map((p, i) => p * (i === want ? 1 : 1 - hit(i)) + (i > 0 ? got[i - 1]! * hit(i - 1) : 0));
  }
  return got[want]!;
}

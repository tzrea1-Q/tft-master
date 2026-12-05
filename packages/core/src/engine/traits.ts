import type { EngineDb } from "./db.ts";

export interface TraitCount {
  traitId: string;
  name: string;
  /** Distinct units with this trait. */
  count: number;
  /** Unit counts at which the trait has a tier. */
  tiers: number[];
  /** Highest tier reached, 0 if none. */
  active: number;
}

/** Trait counts over the distinct units given, most units first (ties keep first-seen order). */
export function countTraits(unitIds: readonly string[], db: EngineDb): TraitCount[] {
  const counts = new Map<string, number>();
  for (const id of new Set(unitIds)) {
    const unit = db.units.find((u) => u.id === id);
    for (const t of unit?.traitIds ?? []) counts.set(t, (counts.get(t) ?? 0) + 1);
  }
  const result: TraitCount[] = [];
  for (const [traitId, count] of counts) {
    const trait = db.traits.find((t) => t.id === traitId);
    if (!trait) continue;
    const tiers = trait.levels.map((l) => l.count).sort((a, b) => a - b);
    const active = tiers.filter((n) => n <= count).at(-1) ?? 0;
    result.push({ traitId, name: trait.name, count, tiers, active });
  }
  return result.sort((a, b) => b.count - a.count);
}

import { countTraits, matchLineups, type EngineDb, type EngineLineup } from "../engine/index.ts";
import type { BenchUnit, StateView } from "../state/index.ts";
import type { Advice } from "./messages.ts";

export const NO_ADVICE: Advice = { matches: [], traits: [], targetUnitIds: [] };

/** Engine summary of the board in a state view. */
export function advise(view: StateView, db: EngineDb, lineups: readonly EngineLineup[]): Advice {
  const unitIds = view.board?.units.map((p) => p.unitId) ?? [];
  if (unitIds.length === 0) return NO_ADVICE;
  const matches = matchLineups(unitIds, lineups, 3);
  const best = matches[0];
  return {
    matches,
    traits: countTraits(unitIds, db),
    targetUnitIds: best ? [...best.have, ...best.missing] : [],
  };
}

/**
 * The one bench unit worth asking the user about: the target lineup still needs
 * it, and it was bought or fielded earlier but may have been sold since (issue 21).
 */
export function uncertainTarget(bench: readonly BenchUnit[], advice: Advice): BenchUnit | null {
  const missing = advice.matches[0]?.missing ?? [];
  const confirmed = new Set(bench.filter((u) => u.status === "confirmed").map((u) => u.unitId));
  return bench.findLast((u) => u.status !== "confirmed" && missing.includes(u.unitId) && !confirmed.has(u.unitId)) ?? null;
}

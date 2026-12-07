import { countTraits, matchLineups, type EngineDb, type EngineLineup } from "../engine/index.ts";
import type { StateView } from "../state/index.ts";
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

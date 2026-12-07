import {
  countTraits, economyAdvice, lineupNeeds, matchLineups, shopAdvice,
  type EngineDb, type EngineLineup, type EngineSeason, type LineupMatch, type Position,
} from "../engine/index.ts";
import type { BenchUnit, StateView } from "../state/index.ts";
import type { Advice } from "./messages.ts";

export const NO_ADVICE: Advice = { matches: [], traits: [], targetUnitIds: [], shop: null, economy: null, needs: [], withAugment: [] };

const CANDIDATES = 3;

/** The locked lineup first, whatever the board looks like. */
function candidates(unitIds: string[], lineups: readonly EngineLineup[], lockedId: string | null): LineupMatch[] {
  const locked = matchLineups(unitIds, lineups.filter((l) => l.id === lockedId));
  // With no board every lineup matches equally badly.
  const best = unitIds.length ? matchLineups(unitIds, lineups.filter((l) => l.id !== lockedId), CANDIDATES) : [];
  return [...locked, ...best].slice(0, CANDIDATES);
}

/** What the engine makes of a state view. Without the season's numbers it says nothing about gold. */
export function advise(view: StateView, db: EngineDb, library: readonly EngineLineup[], season: EngineSeason | null = null): Advice {
  // Nothing shows which augments the player took, so those that hang on one wait to be locked.
  const gated = (l: EngineLineup) => l.id !== view.lockedLineup && !!l.needsAugment?.length;
  const lineups = library.filter((l) => !gated(l));
  const board = view.board?.units ?? [];
  const unitIds = board.map((p) => p.unitId);
  const matches = candidates(unitIds, lineups, view.lockedLineup);
  const best = matches[0];
  const lineup = lineups.find((l) => l.id === best?.lineupId);
  const position: Position = {
    label: view.round?.label ?? null,
    board,
    bench: view.bench,
    gold: view.gold?.value ?? null,
    level: view.level?.value ?? null,
    health: view.health,
    matches,
    lockedId: best && best.lineupId === view.lockedLineup ? view.lockedLineup : null,
  };
  const economy = season && economyAdvice(position, view.xp, lineups, season);
  return {
    matches,
    traits: countTraits(unitIds, db),
    targetUnitIds: best ? [...best.have, ...best.missing] : [],
    shop: season && view.shop && shopAdvice(view.shop, { ...position, reserve: economy?.price ?? 0 }, db, lineups, season),
    economy,
    needs: season && lineup ? lineupNeeds(lineup, position, db, season) : [],
    withAugment: library.filter(gated).map((l) => ({ lineupId: l.id, name: l.name, augmentIds: l.needsAugment! })),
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

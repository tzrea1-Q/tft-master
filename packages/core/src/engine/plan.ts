// One plan for the whole game (issue 23): which lineup to build, kept until
// there is good reason to change. The routes come ranked by how much each is worth
// heading for (recommend.ts, issue 24).

import type { EngineDb } from "./db.ts";
import type { EngineLineup, Exit } from "./lineups.ts";
import { orderOf, type EngineSeason } from "./season.ts";
import { lackingCarries, ownedCopies, tempoOf, type Position } from "./shop.ts";

export type PlanStatus =
  /** Too early to say. */
  | "open"
  /** The likeliest, still easily changed. */
  | "leaning"
  | "settled"
  /** The player's own decision: never changed for them. */
  | "locked";

export interface PlanState {
  status: PlanStatus;
  lineupId: string | null;
  /** The last change of route, and the round it came in. */
  change: { from: string; label: string } | null;
  /** Units known to have been unlocked this game. */
  unlocked: readonly string[];
  /** The lineup the player last picked, once it has been taken. */
  picked?: string | null;
}

export const NO_PLAN: PlanState = { status: "open", lineupId: null, change: null, unlocked: [], picked: null };

export interface Route {
  lineupId: string;
  /** Up to about 1. */
  score: number;
}

const unique = (ids: readonly string[]) => [...new Set(ids)];

/** The first round to lean towards a route, and by when it is settled. */
const LEAN_AT = "2-5";
const SETTLE_AT = { reroll: "3-2", fast: "4-2" };
/** Rounds to think again in: after an augment, and once the big roll is over. */
const WINDOWS = ["3-2", "4-2", "4-5"];
export const canChangeRoute = (label: string | null) => label !== null && WINDOWS.includes(label);
/** How much better another route must be in those, and in others. */
const MARGIN = 0.12;
const MARGIN_OUTSIDE = 0.3;
/** Less than this is no route. */
const ENOUGH = 0.15;

export function nextPlan(
  plan: PlanState, routes: readonly Route[], label: string | null, lockedId: string | null, lineups: readonly EngineLineup[], season: EngineSeason,
  /** What the player picked: the plan until another is clearly better. */
  pickedId: string | null = null,
  /** The guide's ways out of the plan's lineup that hold now (issue 28): one to another lineup is taken, in any round. */
  due: readonly Exit[] = [],
): PlanState {
  if (lockedId) return { ...plan, status: "locked", lineupId: lockedId, change: null };
  const at = label ? orderOf(label) : 0;
  const status = (lineupId: string): PlanStatus => {
    const tempo = lineups.find((l) => l.id === lineupId)?.tempo;
    const settled = tempo && season.strategy.tempos[tempo].slow ? SETTLE_AT.reroll : SETTLE_AT.fast;
    return at >= orderOf(settled) ? "settled" : "leaning";
  };
  const take = (lineupId: string, change: PlanState["change"]): PlanState => ({ ...plan, status: status(lineupId), lineupId, change });

  if (pickedId && pickedId !== plan.picked) return { ...take(pickedId, null), picked: pickedId };
  // Taking the lock off leaves the route as it is.
  const keep = plan.lineupId ? take(plan.lineupId, plan.change) : plan;
  const out = due.find((e) => e.to && e.to !== plan.lineupId && lineups.some((l) => l.id === e.to));
  if (plan.lineupId && out && label) return take(out.to!, { from: plan.lineupId, label });
  const best = routes[0];
  if (!best || !label || at < orderOf(LEAN_AT)) return keep;
  if (!plan.lineupId) return best.score >= ENOUGH ? take(best.lineupId, null) : plan;
  const current = routes.find((r) => r.lineupId === plan.lineupId)?.score ?? 0;
  const margin = canChangeRoute(label) || current < ENOUGH ? MARGIN : MARGIN_OUTSIDE;
  return best.score - current > margin ? take(best.lineupId, { from: plan.lineupId, label }) : keep;
}

/** What to head for next with this lineup, for the UI. */
export function nextStep(lineup: EngineLineup, p: Position, db: EngineDb, season: EngineSeason): string | null {
  const rule = tempoOf(lineup, season);
  if (!rule) return null;
  const names = (ids: readonly string[]) => ids.slice(0, 3).map((id) => db.units.find((u) => u.id === id)?.name ?? id).join("、");
  const lacking = lackingCarries(lineup, p, season);
  const done = `${names(lacking)}${rule.slow ? "三星" : "两星"}`;
  const roll = lacking.length ? `搜${done}` : null;
  const now = p.label === null ? 0 : orderOf(p.label);
  // Without the screen the level is unknown: then go by the rounds.
  const goal = rule.levels.find((g) => (p.level === null ? orderOf(g.round) > now : g.level > p.level));
  if (goal && (p.level === null || p.level < rule.rollAt)) {
    const level = `${orderOf(goal.round) <= now ? "尽快" : `${goal.round} `}升 ${goal.level} 级`;
    return goal.level === rule.rollAt && roll ? `${level}，${roll}` : level;
  }
  if (roll) return p.level === null || p.level >= 9 ? roll : `${done}后升 ${p.level + 1} 级`;
  const owned = ownedCopies(p.board, p.bench);
  const missing = unique(lineup.units.map((u) => u.unitId)).filter((id) => !owned.has(id));
  return missing.length ? `补${names(missing)}` : null;
}

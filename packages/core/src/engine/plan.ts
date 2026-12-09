// One plan for the whole game (issue 23): which lineup to build, kept until
// there is good reason to change. Routes are ranked by everything that points to
// them, not only by how much of the final board is there: early on, none is.

import type { EngineDb } from "./db.ts";
import type { EngineLineup, Grade } from "./lineups.ts";
import { orderOf, stageOf, type EngineSeason } from "./season.ts";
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
}

export const NO_PLAN: PlanState = { status: "open", lineupId: null, change: null, unlocked: [] };

export interface Route {
  lineupId: string;
  /** Up to about 1. */
  score: number;
}

/** How much of the score the board to have by now makes up, by stage; the rest is the final one. */
const BOARD_NOW = [0, 0.6, 0.6, 0.4];
/** What else counts: having the carry, its items, and how the lineup does in general. */
const CARRY = 0.2;
const ITEMS = 0.15;
const STRENGTH: Record<Grade, number> = { S: 0.06, A: 0.04, B: 0, C: -0.04, D: -0.06 };
/** Going for three stars is for when the copies come, not a direction to take without. */
const REROLL_FROM = 4;
/** Copies of a carry that leave no doubt. */
const SURE = { reroll: 6, fast: 2 };

const unique = (ids: readonly string[]) => [...new Set(ids)];

/** The lineups in reach, best first. */
export function rankRoutes(p: Pick<Position, "label" | "board" | "bench">, lineups: readonly EngineLineup[], season: EngineSeason): Route[] {
  const stage = stageOf(p.label) ?? 1;
  const owned = ownedCopies(p.board, p.bench);
  const worn = p.board.flatMap((u) => u.items);
  const final = (l: EngineLineup) => unique(l.units.map((u) => u.unitId));

  // A unit that is in every lineup points to none.
  const uses = new Map<string, number>();
  for (const l of lineups) {
    for (const id of unique([...final(l), ...(l.boards?.early ?? []), ...(l.boards?.middle ?? [])])) uses.set(id, (uses.get(id) ?? 0) + 1);
  }
  const weigh = (ids: readonly string[]) => ids.reduce((sum, id) => sum + Math.log(1 + lineups.length / uses.get(id)!), 0);
  const share = (ids: readonly string[]) => (ids.length ? weigh(ids.filter((id) => owned.has(id))) / weigh(ids) : 0);

  return lineups.flatMap((l) => {
    const reroll = !!l.tempo && !!season.strategy.tempos[l.tempo].slow;
    const carries = l.units.filter((u) => u.carry && (!reroll || u.star === 3));
    const copies = Math.max(0, ...carries.map((u) => owned.get(u.unitId) ?? 0));
    if (reroll && copies < REROLL_FROM) return [];
    // Not every guide says what to field in between.
    const now = unique((stage >= 3 && l.boards?.middle.length ? l.boards.middle : l.boards?.early) ?? []);
    const part = now.length ? (BOARD_NOW[stage] ?? 0) : 0;
    const wanted = new Set(l.units.filter((u) => u.carry).flatMap((u) => [
      ...u.items, ...(l.gear ?? []).filter((g) => g.unitId === u.unitId).flatMap((g) => g.sets.flat()),
    ]));
    // One item alone proves little.
    const items = worn.filter((id) => wanted.has(id)).length / Math.max(2, worn.length);
    return [{
      lineupId: l.id,
      score: part * share(now) + (1 - part) * share(final(l))
        + CARRY * Math.min(1, copies / (reroll ? SURE.reroll : SURE.fast))
        + ITEMS * items
        + STRENGTH[l.grade ?? "B"],
    }];
  }).sort((a, b) => b.score - a.score || (a.lineupId < b.lineupId ? 1 : -1));
}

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
const ENOUGH = 0.25;

export function nextPlan(
  plan: PlanState, routes: readonly Route[], label: string | null, lockedId: string | null, lineups: readonly EngineLineup[], season: EngineSeason,
): PlanState {
  if (lockedId) return { ...plan, status: "locked", lineupId: lockedId, change: null };
  const at = label ? orderOf(label) : 0;
  const status = (lineupId: string): PlanStatus => {
    const tempo = lineups.find((l) => l.id === lineupId)?.tempo;
    const settled = tempo && season.strategy.tempos[tempo].slow ? SETTLE_AT.reroll : SETTLE_AT.fast;
    return at >= orderOf(settled) ? "settled" : "leaning";
  };
  const take = (lineupId: string, change: PlanState["change"]): PlanState => ({ ...plan, status: status(lineupId), lineupId, change });

  // Taking the lock off leaves the route as it is.
  const keep = plan.lineupId ? take(plan.lineupId, plan.change) : plan;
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

// Cards for the moments of a game (issue 23): augments, the carousel and the big
// roll. They go by what is known when planning begins, before the screen has
// been read again, so that they are there at once. Also where to put everybody.

import { AUGMENT_ROUNDS, type Phase, type Piece, type Seen } from "../state/index.ts";
import type { EngineDb } from "./db.ts";
import type { EconomyAdvice } from "./economy.ts";
import type { EngineLineup } from "./lineups.ts";
import { unitOdds, type UnitOdds } from "./odds.ts";
import { orderOf, type EngineSeason } from "./season.ts";
import { interest, lackingCarries, ownedCopies, stopStarOf, tempoOf, type Position } from "./shop.ts";
import { unlockCondition } from "./unlocks.ts";

export interface AugmentMoment {
  kind: "augment";
  /** What each lineup wants: the plan's, or those in reach. */
  routes: { lineupId: string; name: string; first: string[]; others: string[] }[];
}

export interface CarouselMoment {
  kind: "carousel";
  /** Components to take, the most wanted first, and an item they go into. */
  components: { itemId: string; makes: { itemId: string; unitId: string } | null }[];
}

export interface RollMoment {
  kind: "roll";
  /** The level to roll at, and whether the player is yet to reach it. */
  level: number;
  levelFirst: boolean;
  /** What to roll for; stop once what is in the shop is there. */
  units: RollGoal[];
  /** The lineup to turn to if it does not come. */
  fallback: string | null;
}

export interface RollGoal {
  unitId: string;
  star: number;
  /** Copies short of that. */
  missing: number;
  odds: UnitOdds | null;
  /** How to get it into the shop, if it has to be unlocked. */
  unlock: string | null;
}

export type Moment = AugmentMoment | CarouselMoment | RollMoment;

/** Where the units of the plan's lineup stand: rows 1 (the front) to 4, columns 1 to 7. */
export interface Formation {
  units: { unitId: string; row: number; col: number; carry: boolean }[];
  /** The game has come to where it matters. */
  now: boolean;
}

const AT_MOST = 3;

export function augmentMoment(label: string | null, phase: Phase, lineups: readonly EngineLineup[], planned: boolean): AugmentMoment | null {
  if (phase !== "planning" || !label || !AUGMENT_ROUNDS.includes(label)) return null;
  const routes = lineups.flatMap(({ id, name, augments }) => {
    const first = augments?.recommended ?? [];
    return first.length ? [{ lineupId: id, name, first, others: planned ? augments!.alternatives.filter((a) => !first.includes(a)) : [] }] : [];
  });
  return routes.length ? { kind: "augment", routes } : null;
}

/** The components a lineup wants, the most wanted first. */
function wanted(lineup: EngineLineup, board: readonly Piece[], db: EngineDb): CarouselMoment["components"] {
  const recipe = (id: string) => db.items.find((i) => i.id === id)?.recipe ?? [];
  const items = [...lineup.units].sort((a, b) => Number(b.carry) - Number(a.carry))
    .flatMap((u) => u.items.map((itemId) => ({ itemId, unitId: u.unitId, carry: u.carry })));
  // Whoever wears an item now can hand it on.
  const worn = board.flatMap((p) => p.items);
  const take = (id: string) => {
    const i = worn.indexOf(id);
    return i >= 0 && worn.splice(i, 1).length > 0;
  };
  const lacking = items.filter(({ itemId }) => !take(itemId));
  const uses = (of: typeof items) => of.flatMap((makes) => recipe(makes.itemId).map((itemId) => ({ itemId, makes })));
  // The rest of what is worn may be a component of these.
  const needed = uses(lacking).filter(({ itemId }) => !take(itemId));
  const inItems = new Set(uses(items).map((u) => u.itemId));
  // The guide may have something in mind that is in none of its items.
  const listed = (lineup.components ?? []).filter((id) => needed.some((n) => n.itemId === id) || !inItems.has(id));
  const order = [...new Set([...listed, ...needed.map((n) => n.itemId)])];
  return (order.length ? order : [...new Set(lineup.components)])
    .map((itemId) => {
      const makes = needed.find((n) => n.itemId === itemId)?.makes;
      return { itemId, makes: makes ? { itemId: makes.itemId, unitId: makes.unitId } : null, carry: makes?.carry ?? true };
    })
    // The carries' items come first.
    .sort((a, b) => Number(b.carry) - Number(a.carry))
    .map(({ itemId, makes }) => ({ itemId, makes }));
}

/** From the planning phase before the carousel on. */
export function carouselMoment(
  label: string | null, phase: Phase, lineups: readonly EngineLineup[], board: readonly Piece[], db: EngineDb,
): CarouselMoment | null {
  if (phase !== "draft" && !(label && orderOf(label) > 200 && label.endsWith("-3"))) return null;
  const all = new Map<string, CarouselMoment["components"][number] & { score: number }>();
  lineups.forEach((lineup, rank) => {
    wanted(lineup, board, db).slice(0, AT_MOST).forEach((c, i) => {
      const score = (AT_MOST - i) / (rank + 1) + (all.get(c.itemId)?.score ?? 0);
      all.set(c.itemId, { ...c, makes: all.get(c.itemId)?.makes ?? c.makes, score });
    });
  });
  const components = [...all.values()].sort((a, b) => b.score - a.score).slice(0, AT_MOST).map(({ itemId, makes }) => ({ itemId, makes }));
  return components.length ? { kind: "carousel", components } : null;
}

/** Fallbacks are for before the last chance to change the route. */
const FALLBACK_UNTIL = "4-5";

/**
 * `p` has the gold and level last seen where they are not known now, `economy`
 * goes by those, and `gold` is what there is now.
 */
export function rollMoment(
  phase: Phase, p: Position, gold: number | null, economy: EconomyAdvice | null, target: EngineLineup, fallback: string | null, db: EngineDb, season: EngineSeason,
): RollMoment | null {
  const rule = tempoOf(target, season);
  if (phase !== "planning" || !rule || p.level === null || !economy) return null;
  const levelFirst = economy.action === "level" && !rule.slow && p.level + 1 === rule.rollAt
    && economy.price !== undefined && (p.gold ?? 0) - economy.price >= season.economy.interest.perGold;
  const rolling = economy.action === "roll" || (economy.action === "survive" && p.level >= rule.rollAt);
  if (!levelFirst && !rolling) return null;

  const level = p.level + Number(levelFirst);
  const left = gold === null ? null : gold - (levelFirst ? economy.price! : 0);
  const owned = ownedCopies(p.board, p.bench);
  const star = stopStarOf(target, season);
  const units = lackingCarries(target, p, season).map((unitId): RollGoal => {
    const missing = 3 ** (star - 1) - (owned.get(unitId) ?? 0);
    return {
      unitId, star, missing,
      odds: unitOdds({ unitId, want: missing, level, gold: left, owned }, db, season),
      unlock: unlockCondition(unitId, p, db, season),
    };
  });
  if (!units.some((u) => u.odds && !u.unlock)) return null;
  const early = p.label !== null && orderOf(p.label) < orderOf(FALLBACK_UNTIL);
  return { kind: "roll", level, levelFirst, units, fallback: early && !rule.slow ? fallback : null };
}

/** What every round brings, besides interest. */
const PER_ROUND = { gold: 5, xp: 2 };

/** About what the gold and level last seen have become, a round having begun since. */
export function sinceSeen(seen: Seen, season: EngineSeason): Pick<Seen, "gold" | "level" | "xp"> {
  if (!seen.rounds) return seen;
  const gold = seen.gold === null ? null : seen.gold + PER_ROUND.gold + interest(seen.gold, season);
  if (seen.level === null || !seen.xp) return { gold, level: seen.level, xp: null };
  const { have, need } = { ...seen.xp, have: seen.xp.have + PER_ROUND.xp };
  if (have < need) return { gold, level: seen.level, xp: { have, need } };
  const next = season.xpToNextLevel.byLevel[String(seen.level + 1)];
  return { gold, level: seen.level + 1, xp: next ? { have: have - need, need: next } : null };
}

/** Positions matter once the lineup is mostly there, late in the game. */
const FORMATION = { stage: 5, ratio: 0.6 };

export function formationOf(lineup: EngineLineup, stage: number, ratio: number): Formation | null {
  const units = lineup.units.flatMap(({ unitId, carry, at }) => (at ? [{ unitId, carry, ...at }] : []));
  return units.length ? { units, now: stage >= FORMATION.stage && ratio >= FORMATION.ratio } : null;
}

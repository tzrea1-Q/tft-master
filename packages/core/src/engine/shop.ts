// What to buy, slot by slot (issue 18): facts about each slot are worked out
// here, the rules that turn them into buy or skip are in the season's config.

import type { BenchUnit, Piece, ShopSlot } from "../state/index.ts";
import type { EngineDb } from "./db.ts";
import type { EngineLineup, LineupMatch } from "./lineups.ts";
import { matchLineups } from "./lineups.ts";
import { unitOdds, type UnitOdds } from "./odds.ts";
import type { EngineSeason, SlotFact, SlotRule, TempoRule } from "./season.ts";
import { countTraits } from "./traits.ts";

export interface Position {
  /** Round label, e.g. "3-2". */
  label: string | null;
  board: readonly Piece[];
  bench: readonly BenchUnit[];
  gold: number | null;
  level: number | null;
  health: number | null;
  /** Candidate lineups, best first. */
  matches: readonly LineupMatch[];
  /** The lineup the player locked. */
  lockedId: string | null;
  /** Gold to be spent on something else this round, i.e. levelling. */
  reserve?: number;
}

export interface SlotAdvice {
  unitId: string;
  buy: boolean;
  /** The reason, in a word. */
  word: string;
  /** One-star copies owned. */
  owned: number;
  /** Copies short of the star that is wanted, this one included; 0 when there are enough. */
  missing: number;
  /** The star that is wanted. */
  star: number;
  /** Interest lost by buying, in gold a round; null if the gold is unknown. */
  interest: number | null;
  odds: UnitOdds | null;
}

const copies = (star: number) => 3 ** (star - 1);

/**
 * One-star copies owned, by unit. Those that left the board and may have been
 * sold are not counted.
 */
export function ownedCopies(board: readonly Piece[], bench: readonly BenchUnit[]): Map<string, number> {
  const owned = new Map<string, number>();
  for (const u of [...board, ...bench.filter((b) => b.status !== "unknown")]) {
    owned.set(u.unitId, (owned.get(u.unitId) ?? 0) + copies(u.star));
  }
  return owned;
}

export const stageOf = (label: string | null) => (label ? Number(label.split("-")[0]) : null);

/** The lineup being built: the locked one or, failing that, the best match once this much of it is there. */
export function targetLineup(p: Position, lineups: readonly EngineLineup[], from: number): EngineLineup | null {
  const best = p.matches[0];
  const id = p.lockedId ?? (best && best.ratio >= from ? best.lineupId : null);
  return lineups.find((l) => l.id === id) ?? null;
}

/** How to level and roll for the lineup being built; null while none is, or once its cheap carries have three stars. */
export function tempoRule(p: Position, lineups: readonly EngineLineup[], season: EngineSeason): TempoRule | null {
  const target = targetLineup(p, lineups, season.strategy.rollFrom);
  const rule = target?.tempo && season.strategy.tempos[target.tempo];
  if (!rule) return null;
  const owned = ownedCopies(p.board, p.bench);
  const done = rule.slow && target.units.every((u) => !u.carry || u.star < 3 || (owned.get(u.unitId) ?? 0) >= copies(3));
  return done ? null : rule;
}

/** Whether to spend rather than save: the lineup's level is reached, or the player is about to lose. */
export function isRolling(p: Position, lineups: readonly EngineLineup[], season: EngineSeason): boolean {
  if (p.health !== null && p.health <= season.strategy.lowHealth) return true;
  const rule = tempoRule(p, lineups, season);
  return rule !== null && !rule.slow && p.level !== null && p.level >= rule.rollAt;
}

export function interest(gold: number, season: EngineSeason): number {
  const { perGold, max } = season.economy.interest;
  return Math.min(max, Math.floor(gold / perGold));
}

/** Copies of a cheap unit beyond its second star that show the player is after the third. */
const THIRD_STAR_FROM = 5;

/** The star to go for. Official lineups mark expensive carries three-star too, which nobody gets. */
export function wantedStar(unitId: string, owned: number, lineups: readonly EngineLineup[], db: EngineDb): number {
  const cost = db.units.find((u) => u.id === unitId)?.cost ?? 0;
  if (cost > 3) return 2;
  return owned >= THIRD_STAR_FROM || lineups.some((l) => l.units.some((u) => u.unitId === unitId && u.star === 3)) ? 3 : 2;
}

/** A verdict for each slot with a unit in it; null for the others. */
export function shopAdvice(
  shop: readonly ShopSlot[], p: Position, db: EngineDb, lineups: readonly EngineLineup[], season: EngineSeason,
): (SlotAdvice | null)[] {
  const stage = stageOf(p.label);
  const target = targetLineup(p, lineups, season.strategy.targetFrom);
  const owned = ownedCopies(p.board, p.bench);
  const byId = new Map(db.units.map((u) => [u.id, u]));
  // Versions of one unit share their name, and the shop only shows that.
  const name = (id: string) => byId.get(id)?.name ?? id;
  const names = (ids: Iterable<string>) => new Set([...ids].map(name));

  const boardsOf = (l: EngineLineup) => [
    ...l.units.map((u) => u.unitId),
    ...(stage !== null && stage <= 2 ? (l.boards?.early ?? []) : []),
    ...(stage !== null && stage <= 4 ? (l.boards?.middle ?? []) : []),
  ];
  // A final board says little early on: there, look at what the lineups start with.
  const starts = stage !== null && stage <= 3
    ? matchLineups([...owned.keys()], lineups.map((l) => ({ ...l, units: (l.boards?.early ?? []).map(asUnit) })))
    : [];
  const candidateIds = p.lockedId ? [p.lockedId] : [...p.matches, ...starts].filter((m) => m.ratio > 0).map((m) => m.lineupId);
  const candidates = lineups.filter((l) => candidateIds.includes(l.id));
  const inCandidates = names(candidates.flatMap(boardsOf));
  const inTarget = names(target?.units.map((u) => u.unitId) ?? []);
  const fielded = names(p.board.map((u) => u.unitId));
  const early = lineups.map((l) => names(l.boards?.early ?? []));
  const ownedByName = new Map<string, number>();
  for (const [id, n] of owned) ownedByName.set(name(id), (ownedByName.get(name(id)) ?? 0) + n);
  const inShop = new Map<string, number>();
  for (const s of shop) if (s.kind === "unit") inShop.set(name(s.unitId), (inShop.get(name(s.unitId)) ?? 0) + 1);
  const bodies = p.board.length + p.bench.filter((u) => u.status !== "unknown").length;
  // Traits of one unit are active with any board.
  const tiers = (ids: string[]) => countTraits(ids, db).filter((t) => t.active > 1).map((t) => `${t.traitId}:${t.active}`);
  const boardIds = p.board.map((u) => u.unitId);
  const tiersNow = new Set(tiers(boardIds));
  const rolling = isRolling(p, lineups, season);

  /** The verdict on a slot, with this much gold left and, of the unit, so many other slots to be bought. */
  const decide = (unitId: string, gold: number | null, taken: number): { advice: SlotAdvice; rank: number } => {
    const unit = name(unitId);
    const cost = byId.get(unitId)?.cost ?? 0;
    const have = (ownedByName.get(unit) ?? 0) + taken;
    const star = wantedStar(unitId, have, target ? [target] : candidates, db);
    const missing = Math.max(0, copies(star) - have);
    const kept = gold === null ? null : Math.max(0, gold - (p.reserve ?? 0));
    const lost = kept === null ? null : interest(kept, season) - interest(Math.max(0, kept - cost), season);
    const has: Record<SlotFact, boolean> = {
      enough: missing === 0,
      // Copies beyond the last full star, and what the shop adds to them.
      completesStar: missing > 0 && (have % 3) + inShop.get(unit)! - taken >= 3,
      pair: have > 0,
      fielded: fielded.has(unit),
      target: inTarget.has(unit),
      candidate: inCandidates.has(unit),
      staple: early.filter((l) => l.has(unit)).length >= season.strategy.stapleIn,
      activatesTrait: !fielded.has(unit) && tiers([...boardIds, unitId]).some((t) => !tiersNow.has(t)),
      shortOfUnits: p.level !== null && bodies < p.level,
    };
    const { rules, ...words } = season.strategy.shop;
    const index = rules.findIndex((r) => holds(r, has, stage));
    const rule = rules[index];
    const not = !rule ? words.otherwise
      : !rule.buy ? rule.word
      : gold !== null && gold < cost ? words.tooExpensive
      : rule.saveInterest && !rolling && (lost ?? 0) > 0 ? words.costsInterest
      : null;
    const buy = not === null;
    const word = not ?? rule!.word;
    const odds = p.level === null ? null : unitOdds({ unitId, want: missing, level: p.level, gold, owned }, db, season);
    return { rank: index < 0 ? rules.length : index, advice: { unitId, buy, word, owned: have - taken, missing, star, interest: lost, odds } };
  };

  // The gold goes to the best reasons first: each slot is judged with what the ones before it leave.
  let gold = p.gold;
  const taken = new Map<string, number>();
  const result: (SlotAdvice | null)[] = shop.map(() => null);
  const units = shop.flatMap((slot, index) => (slot.kind === "unit" ? [{ index, unitId: slot.unitId }] : []));
  const ranked = units
    .map((u) => ({ ...u, first: decide(u.unitId, p.gold, 0) }))
    .sort((a, b) => Number(b.first.advice.buy) - Number(a.first.advice.buy) || a.first.rank - b.first.rank);
  for (const { index, unitId } of ranked) {
    const already = taken.get(name(unitId)) ?? 0;
    const { advice } = decide(unitId, gold, already);
    result[index] = advice;
    if (!advice.buy) continue;
    taken.set(name(unitId), already + 1);
    if (gold !== null) gold -= byId.get(unitId)?.cost ?? 0;
  }
  return result;
}

const asUnit = (unitId: string) => ({ unitId, star: 1, items: [], carry: false });

function holds(rule: SlotRule, has: Record<SlotFact, boolean>, stage: number | null): boolean {
  if (rule.stages && (stage === null || stage < rule.stages[0] || stage > rule.stages[1])) return false;
  return rule.all.every((f) => has[f]);
}

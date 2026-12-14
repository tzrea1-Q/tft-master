import {
  augmentMoment, carouselMoment, candidates, countTraits, economyAdvice, gearPlan, roadmap, exitsDue, exitText, formationOf, lineupNeeds, matchLineups, nextPlan, nextStep, NO_PLAN, recommend,
  rollMoment, shopAdvice, sinceSeen, stageOf, tempoOf, unlockedNow, unlockGoals,
  type EngineDb, type EngineLineup, type EngineSeason, type ExitPlace, type Moment, type PlanState, type Position, type Recommendation, type Recommendations,
} from "../engine/index.ts";
import type { BenchUnit, StateView } from "../state/index.ts";
import type { Advice, PlanView, RecommendView, Todo } from "./messages.ts";

const NO_PLAN_VIEW: PlanView = { status: "open", lineupId: null, name: null, tempo: null, next: null, changedFrom: null };

const NO_RECOMMEND: RecommendView = { reroll: [], fast: [], direction: { kind: null, ad: 0, ap: 0 } };

export const NO_ADVICE: Advice = {
  plan: NO_PLAN_VIEW, todo: [], moments: [], formation: null, gear: null, roadmap: null, compare: [], matches: [], traits: [], targetUnitIds: [], shop: null, economy: null, needs: [], withAugment: [],
  recommend: NO_RECOMMEND,
};

const CANDIDATES = 3;
/** Once the plan is settled, its lineup and one to fall back on; what the player locked is not fallen back from. */
const WHEN_SETTLED = 2;
/** From this stage on and the level before, say what is missing to unlock a unit, when it is no more than this. */
const UNLOCK_STAGE = 3;
const UNLOCK_GAP = 2;

/** Lineups that hang on an augment wait until the player says they took it, or picks or locks one. */
const gated = (l: EngineLineup, view: StateView, plan: PlanState) =>
  l.id !== view.lockedLineup && l.id !== plan.lineupId && !!l.needsAugment?.length && !l.needsAugment.some((id) => view.augments.includes(id));

/** Shown in each group of the recommendations. */
const SHOWN = 2;
/** Side by side before a lineup is locked, until the third stage is over. */
const COMPARED = 3;
const COMPARE_UNTIL = 3;
/** Going for three stars with nothing pointing to it is no way to go. */
const opened = (r: Recommendation) => r.kind === "fast" || r.reasons.length > 0;

// Items on the bench count towards the direction as much as items on units (S21).
const handOf = (view: StateView) => ({ ...placeOf(view), held: view.items ?? [], augments: view.augments });

const holdOf = (view: StateView) => ({
  label: view.round?.label ?? null, board: view.board?.units ?? [], bench: view.bench, level: view.level?.value ?? null,
  items: view.items ?? [], augments: view.augments, health: view.health,
});

const placeOf = (view: StateView) => ({ label: view.round?.label ?? null, board: view.board?.units ?? [], bench: view.bench });

/** What a guide's ways out are told by (issue 28): the player's own, nothing of the others. */
const exitPlaceOf = (view: StateView): ExitPlace => ({
  ...placeOf(view), health: view.health, augments: view.augments,
  items: [...(view.items ?? []), ...(view.board?.units ?? []).flatMap((u) => u.items)],
});

/** The plan, given what is known now. `combatGold` is the gold a combat just ended with, if one did. */
export function updatePlan(
  plan: PlanState, view: StateView, db: EngineDb, library: readonly EngineLineup[], season: EngineSeason | null, combatGold: number | null = null,
): PlanState {
  const lineups = library.filter((l) => !gated(l, view, plan));
  const locked = lineups.find((l) => l.id === view.lockedLineup)?.id ?? null;
  if (!season) return locked ? { ...NO_PLAN, status: "locked", lineupId: locked } : NO_PLAN;
  const place = placeOf(view);
  const shop = view.shop?.flatMap((s) => (s.kind === "unit" ? [s.unitId] : [])) ?? [];
  const unlocked = unlockedNow({ ...place, gold: combatGold, level: view.level?.value ?? null }, shop, db, season);
  const routes = recommend(handOf(view), lineups, season, db).routes.filter(opened).map((r) => ({ lineupId: r.lineupId, score: r.score / 100 }));
  const current = lineups.find((l) => l.id === plan.lineupId);
  const due = current ? exitsDue(current, exitPlaceOf(view)) : [];
  return {
    ...nextPlan(plan, routes, place.label, locked, lineups, season, view.pickedLineup, due),
    unlocked: [...new Set([...plan.unlocked, ...unlocked])],
  };
}

/** What the engine makes of a state view. Without the season's numbers it says nothing about gold. */
export function advise(
  view: StateView, db: EngineDb, library: readonly EngineLineup[], season: EngineSeason | null = null, plan: PlanState = NO_PLAN,
): Advice {
  const lineups = library.filter((l) => !gated(l, view, plan));
  const place = placeOf(view);
  const stage = stageOf(place.label) ?? 0;
  const unitIds = place.board.map((p) => p.unitId);
  const target = lineups.find((l) => l.id === plan.lineupId) ?? null;

  // With nothing to go by every lineup is as good as the next.
  const known = unitIds.length > 0 || place.bench.length > 0 || view.augments.length > 0 || (view.items?.length ?? 0) > 0;
  const recommended = known && season ? recommend(handOf(view), lineups, season, db) : null;
  const ranked = recommended?.routes.filter(opened) ?? (unitIds.length ? matchLineups(unitIds, lineups) : []);
  const ids = [...new Set([...(target ? [target.id] : []), ...ranked.map((r) => r.lineupId)])].slice(0, CANDIDATES);
  const matches = ids.flatMap((id) => matchLineups(unitIds, lineups.filter((l) => l.id === id)));

  const settled = plan.status === "settled" || plan.status === "locked";
  const position: Position = {
    ...place,
    gold: view.gold?.value ?? null,
    level: view.level?.value ?? null,
    health: view.health,
    matches: settled ? matches.slice(0, plan.status === "locked" ? 1 : WHEN_SETTLED) : matches,
    plan: target && { lineupId: target.id, settled },
    unlocked: plan.unlocked,
  };

  const goals = season && target ? unlockGoals(target.units.map((u) => u.unitId), plan.unlocked, position, db, season) : [];
  const economyOf = (p: Position, xp: StateView["xp"]) => {
    // Having gone on to the next level is having given up on it.
    const save = goals.find((g) => g.gold !== null && g.level === p.level);
    return season && economyAdvice(p, xp, lineups, season, db, save ? { name: save.name, gold: save.gold! } : null);
  };
  const economy = economyOf(position, view.xp);
  const unlock = stage < UNLOCK_STAGE ? undefined : goals
    .flatMap((g) => (g.progress && g.gold === null ? [{ ...g, gap: g.progress.need - g.progress.have }] : []))
    .filter((g) => g.gap <= UNLOCK_GAP && (position.level === null || position.level >= (g.level ?? 0) - 1))
    .sort((a, b) => a.gap - b.gap)[0];
  const urgent = economy?.action === "survive" || economy?.action === "unlock";
  // The guide's ways out that hold now and were not taken by the plan: what to do instead.
  const exits = target ? exitsDue(target, exitPlaceOf(view)).filter((e) => !e.to || plan.status === "locked") : [];
  const todo: Todo[] = [
    ...exits.map((e) => ({ kind: "exit" as const, text: exitText(e, library, db, season) })),
    ...(economy && urgent ? [{ kind: economy.action, text: economy.text }] : []),
    ...(unlock && economy?.action !== "survive" ? [{ kind: "unlock" as const, text: unlock.text }] : []),
    // In the first stage there is no interest to speak of.
    ...(economy && !urgent && !(economy.action === "save" && stage <= 1) ? [{ kind: economy.action, text: economy.text }] : []),
  ];

  const planView: PlanView = target ? {
    status: plan.status,
    lineupId: target.id,
    name: target.name,
    tempo: (season && tempoOf(target, season)?.name) || null,
    // What is more urgent must not be contradicted.
    next: season && !urgent ? nextStep(target, position, db, season) : null,
    changedFrom: plan.change && plan.change.label === place.label ? (library.find((l) => l.id === plan.change!.from)?.name ?? null) : null,
  } : NO_PLAN_VIEW;

  const early = !target && stage <= 1 && season !== null;
  const shown = early ? [] : matches;
  const phase = view.round?.phase;
  const inReach = target ? [target] : shown.flatMap((m) => lineups.find((l) => l.id === m.lineupId) ?? []);
  const roll = () => {
    if (!season || !target || !phase) return null;
    // While planning begins, the screen has not been read again yet.
    const seen = view.seen && sinceSeen(view.seen, season);
    const known = economy !== null || !seen;
    const p = known ? position : { ...position, gold: position.gold ?? seen.gold, level: position.level ?? seen.level };
    const fallback = plan.status === "locked" ? null : (matches[1]?.name ?? null);
    return rollMoment(phase, p, position.gold, known ? economy : economyOf(p, view.xp ?? seen.xp), target, fallback, db, season);
  };
  const moments: (Moment | null)[] = phase ? [
    augmentMoment(place.label, phase, inReach, target !== null),
    carouselMoment(place.label, phase, inReach, place.board, db),
    roll(),
  ] : [];
  return {
    plan: planView,
    todo,
    moments: moments.filter((m) => m !== null),
    formation: target && formationOf(target, stage, matches[0]!.ratio),
    gear: target && gearPlan(target, place.board, view.items, db),
    roadmap: target && season ? roadmap(target, holdOf(view), db, season) : null,
    compare: recommended && season && plan.status !== "locked" && stage <= COMPARE_UNTIL
      ? candidates(recommended.routes.filter(opened).slice(0, COMPARED), lineups, holdOf(view), db, season) : [],
    matches: shown,
    traits: countTraits(unitIds, db),
    targetUnitIds: target ? [...matches[0]!.have, ...matches[0]!.missing] : [],
    shop: season && view.shop && shopAdvice(view.shop, { ...position, reserve: economy?.price ?? 0, floor: economy?.floor ?? Infinity }, db, lineups, season),
    economy,
    needs: season && target ? lineupNeeds(target, position, db, season) : [],
    withAugment: library.filter((l) => gated(l, view, plan)).map((l) => ({ lineupId: l.id, name: l.name, augmentIds: l.needsAugment! })),
    recommend: recommended ? recommendView(recommended, lineups, season) : NO_RECOMMEND,
  };
}

/**
 * The one bench unit worth asking the user about: the target lineup still needs
 * it, and it was bought or fielded earlier but may have been sold since (issue 21).
 */
export function uncertainTarget(bench: readonly BenchUnit[], advice: Advice): BenchUnit | null {
  const missing = advice.plan.lineupId === null ? [] : (advice.matches[0]?.missing ?? []);
  const confirmed = new Set(bench.filter((u) => u.status === "confirmed").map((u) => u.unitId));
  return bench.findLast((u) => u.status !== "confirmed" && missing.includes(u.unitId) && !confirmed.has(u.unitId)) ?? null;
}

/** The best of each kind. A reroll lineup shows once something points to it: without its units it is no way to go. */
function recommendView({ routes, direction }: Recommendations, lineups: readonly EngineLineup[], season: EngineSeason | null): RecommendView {
  const view = (kind: "reroll" | "fast") => routes
    .filter((r) => r.kind === kind && opened(r))
    .slice(0, SHOWN)
    .map((r) => {
      const l = lineups.find((x) => x.id === r.lineupId)!;
      return { ...r, name: l.name, tempo: (season && tempoOf(l, season)?.name) || null };
    });
  return { reroll: view("reroll"), fast: view("fast"), direction };
}

export type { EngineAugment, EngineDb, EngineItem, EngineTrait, EngineUnit } from "./db.ts";
export {
  AUGMENT_KINDS,
  GRADES,
  ITEM_KINDS,
  matchLineups,
  type AugmentKind,
  type EngineLineup,
  type EngineLineupUnit,
  type Exit,
  type ExitWhen,
  type Gear,
  type Grade,
  type ItemKind,
  type LineupMatch,
  type Opening,
  type Tempo,
} from "./lineups.ts";
export { countTraits, type TraitCount } from "./traits.ts";
export { isComponent, itemProfile, roleFits, type ItemProfile } from "./items.ts";
export {
  validate,
  type Action,
  type Holdings,
  type Problem,
  type ProblemCode,
  type ValidationResult,
} from "./validate.ts";
export { candidates, openingChecks, roadmap, type Candidate, type Check, type Hold, type RoadStep, type Roadmap, type StepKey, type StepState } from "./roadmap.ts";
export { gearPlan, type GearItem, type GearPlan, type GearState, type UnitGear } from "./gear.ts";
export { itemPlan, type Holder, type ItemOption } from "./item-plan.ts";
export { orderOf, stageOf } from "./season.ts";
export type { EngineSeason, LevelGoal, SlotFact, SlotRule, Strategy, TempoRule, UnlockCheck } from "./season.ts";
export { unitOdds, type UnitOdds } from "./odds.ts";
export { shopAdvice, tempoOf, type Position, type SlotAdvice } from "./shop.ts";
export { economyAdvice, type EconomyAdvice, type SaveFor } from "./economy.ts";
export { lineupNeeds, type UnitNeed } from "./needs.ts";
export { canChangeRoute, nextPlan, nextStep, NO_PLAN, type PlanState, type PlanStatus, type Route } from "./plan.ts";
export {
  augmentMoment, carouselMoment, formationOf, rollMoment, sinceSeen,
  type AugmentMoment, type CarouselMoment, type Formation, type Moment, type RollMoment,
} from "./moments.ts";
export { augmentKinds, carryLean, damageOf, itemLean, type Lean } from "./kinds.ts";
export { recommend, type Direction, type Hand, type Recommendation, type Recommendations, type RouteKind } from "./recommend.ts";
export { unlockedNow, unlockGoals, type UnlockGoal } from "./unlocks.ts";
export { exitsDue, exitText, holds, type ExitPlace } from "./exits.ts";

export type { EngineDb, EngineItem, EngineTrait, EngineUnit } from "./db.ts";
export {
  matchLineups,
  type EngineLineup,
  type EngineLineupUnit,
  type LineupMatch,
  type Strength,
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
export { itemPlan, type Holder, type ItemOption } from "./item-plan.ts";
export type { EngineSeason, SlotFact, SlotRule, Strategy, TempoRule } from "./season.ts";
export { unitOdds, type UnitOdds } from "./odds.ts";
export { shopAdvice, type Position, type SlotAdvice } from "./shop.ts";
export { economyAdvice, type EconomyAdvice } from "./economy.ts";
export { lineupNeeds, type UnitNeed } from "./needs.ts";

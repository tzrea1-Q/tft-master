// When to level, spend or save (issue 18): interest, the usual round to reach
// each level by, and health. The numbers are in the season's config.

import type { Xp } from "../state/index.ts";
import type { EngineDb } from "./db.ts";
import type { EngineLineup } from "./lineups.ts";
import { orderOf, type EngineSeason, type LevelGoal } from "./season.ts";
import { interest, isRolling, lackingCarries, targetLineup, tempoRule, type Position } from "./shop.ts";

export interface EconomyAdvice {
  action: "level" | "roll" | "save" | "unlock" | "survive";
  /** For the UI. */
  text: string;
  /** Gold it takes this round. */
  price?: number;
  /** Gold not to go below once it is there. */
  floor?: number;
}

/** Gold to save up, to unlock a unit. */
export interface SaveFor {
  name: string;
  gold: number;
}

/** Saving for an unlock after this round costs more than it brings. */
const SAVE_UNTIL = { stage: 4, step: 3 };
/** About what a round brings. */
const INCOME = 12;
const ROUNDS_PER_STAGE = 7;

/** Gold that can still come in before it is too late to save. */
function savable(label: string | null): number {
  if (!label) return -1;
  const [stage, step] = label.split("-").map(Number);
  return ((SAVE_UNTIL.stage - stage!) * ROUNDS_PER_STAGE + SAVE_UNTIL.step - step!) * INCOME;
}

/** The level to have by now. */
const levelByNow = (p: Position, goals: readonly LevelGoal[]) =>
  goals.filter((n) => p.label !== null && orderOf(n.round) <= orderOf(p.label)).at(-1)?.level ?? 0;

/** Null without the gold and level to go by. */
export function economyAdvice(
  p: Position, xp: Xp | null, lineups: readonly EngineLineup[], season: EngineSeason, db: EngineDb, saveFor: SaveFor | null = null,
): EconomyAdvice | null {
  const { gold, level } = p;
  if (gold === null || level === null || (p.health !== null && p.health <= 0)) return null;
  const { interest: rule, xpPerPurchase } = season.economy;
  const full = rule.perGold * rule.max;

  if (p.health !== null && p.health <= season.strategy.lowHealth && gold >= rule.perGold) {
    return { action: "survive", text: `只剩 ${p.health} 血，先花钱补强，别再存利息` };
  }
  if (saveFor && savable(p.label) >= Math.max(0, saveFor.gold - gold)) {
    const { name, gold: floor } = saveFor;
    return gold >= floor
      ? { action: "unlock", text: `留住 ${floor} 金，打完这场就解锁${name}`, floor }
      : { action: "unlock", text: `存到 ${floor} 金解锁${name}，还差 ${floor - gold} 金` };
  }
  const tempo = tempoRule(p, lineups, season);
  if (level < levelByNow(p, (tempo ?? season.strategy).levels)) {
    const price = xp && Math.ceil((xp.need - xp.have) / xpPerPurchase.xp) * xpPerPurchase.gold;
    if (price === null) return { action: "level", text: `该升 ${level + 1} 级了` };
    if (gold >= price) return { action: "level", text: `升 ${level + 1} 级，花 ${price} 金`, price };
    // Further off than that, there is more to do meanwhile.
    if (tempo || price - gold <= 2 * rule.perGold) return { action: "save", text: `升 ${level + 1} 级还差 ${price - gold} 金` };
  }
  if (tempo?.slow && level >= tempo.rollAt) {
    return gold > full
      ? { action: "roll", text: `先不升级，超过 ${full} 的金币用来搜三星` }
      : { action: "save", text: `先不升级，存到 ${full} 金再慢慢搜三星` };
  }
  if (isRolling(p, lineups, season) && gold >= rule.perGold) {
    const target = targetLineup(p, lineups);
    const names = target ? lackingCarries(target, p, season).map((id) => db.units.find((u) => u.id === id)?.name ?? id) : [];
    return { action: "roll", text: names.length ? `可以搜牌，${names.join("、")}两星就停` : "可以搜牌" };
  }
  const ahead = tempo && !tempo.slow && level < tempo.rollAt;
  return gold >= full
    ? { action: "save", text: `利息已满，超过 ${full} 的金币可以${ahead ? "提前升级" : "花"}` }
    : { action: "save", text: `存钱，再 ${(interest(gold, season) + 1) * rule.perGold - gold} 金多 1 利息` };
}

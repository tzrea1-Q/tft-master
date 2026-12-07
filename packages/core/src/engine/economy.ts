// When to level, spend or save (issue 18): interest, the usual round to reach
// each level by, and health. The numbers are in the season's config.

import type { Xp } from "../state/index.ts";
import type { EngineLineup } from "./lineups.ts";
import type { EngineSeason } from "./season.ts";
import { interest, isRolling, stageOf, type Position } from "./shop.ts";

export interface EconomyAdvice {
  action: "level" | "roll" | "save" | "survive";
  /** For the UI. */
  text: string;
  /** Gold it takes this round. */
  price?: number;
}

/** "3-2" -> 302, so that rounds compare. */
const order = (label: string) => {
  const [stage, step] = label.split("-").map(Number);
  return stage! * 100 + step!;
};

/** The level to have by now: the usual one, or the locked lineup's if it stays lower. */
function levelByNow(p: Position, lineups: readonly EngineLineup[], season: EngineSeason): number {
  const usual = season.strategy.levels.filter((n) => p.label !== null && order(n.round) <= order(p.label)).at(-1)?.level ?? 0;
  const levels = lineups.find((l) => l.id === p.lockedId)?.levels;
  const cap = (stageOf(p.label) ?? 0) <= 4 ? levels?.middle : levels?.final;
  return cap === undefined ? usual : Math.min(usual, Number(cap));
}

/** Null without the gold and level to go by. */
export function economyAdvice(p: Position, xp: Xp | null, lineups: readonly EngineLineup[], season: EngineSeason): EconomyAdvice | null {
  const { gold, level } = p;
  if (gold === null || level === null || (p.health !== null && p.health <= 0)) return null;
  const { interest: rule, xpPerPurchase } = season.economy;
  const full = rule.perGold * rule.max;

  if (p.health !== null && p.health <= season.strategy.lowHealth && gold >= rule.perGold) {
    return { action: "survive", text: `只剩 ${p.health} 血，先花钱补强，别再存利息` };
  }
  if (level < levelByNow(p, lineups, season)) {
    const price = xp && Math.ceil((xp.need - xp.have) / xpPerPurchase.xp) * xpPerPurchase.gold;
    if (price === null) return { action: "level", text: `该升 ${level + 1} 级了` };
    if (gold >= price) return { action: "level", text: `升 ${level + 1} 级，花 ${price} 金`, price };
    // Further off than that, there is more to do meanwhile.
    if (price - gold <= 2 * rule.perGold) return { action: "save", text: `升 ${level + 1} 级还差 ${price - gold} 金` };
  }
  if (isRolling(p, lineups, season)) return { action: "roll", text: "等级到了，可以搜牌" };
  return gold >= full
    ? { action: "save", text: `利息已满，超过 ${full} 的金币可以花` }
    : { action: "save", text: `存钱，再 ${(interest(gold, season) + 1) * rule.perGold - gold} 金多 1 利息` };
}

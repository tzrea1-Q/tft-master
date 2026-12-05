// Component combining and "who gets it" (issue 18, item 5). Only components ->
// completed item -> holder; no whole-game item planning.

import type { Piece } from "../state/index.ts";
import type { EngineDb } from "./db.ts";
import { itemProfile, roleFits } from "./items.ts";
import type { EngineLineup } from "./lineups.ts";

const MAX_ITEMS = 3;

export interface Holder {
  unitId: string;
  /** Short reason in Chinese for the UI. */
  reason: string;
}

export interface ItemOption {
  itemId: string;
  components: [string, string];
  /** Board units that can take it, best first. Role-incompatible and full units are excluded. */
  holders: Holder[];
}

/**
 * Completed items buildable from pairs of the given components, each with its
 * candidate holders. `lineups` are the current candidate lineups, best first.
 */
export function itemPlan(
  components: readonly string[],
  board: readonly Piece[],
  db: EngineDb,
  lineups: readonly EngineLineup[],
): ItemOption[] {
  const options: ItemOption[] = [];
  for (let i = 0; i < components.length; i++) {
    for (let j = i + 1; j < components.length; j++) {
      const pair: [string, string] = [components[i]!, components[j]!];
      const item = db.items.find(
        (it) => it.recipe.length === 2 && [...it.recipe].sort().join() === [...pair].sort().join(),
      );
      if (!item || options.some((o) => o.itemId === item.id)) continue;
      options.push({ itemId: item.id, components: pair, holders: holders(item.id, board, db, lineups) });
    }
  }
  return options;
}

function holders(
  itemId: string,
  board: readonly Piece[],
  db: EngineDb,
  lineups: readonly EngineLineup[],
): Holder[] {
  const profile = itemProfile(db, itemId);
  const ranked: (Holder & { score: number })[] = [];
  for (const piece of new Map(board.map((p) => [p.unitId, p])).values()) {
    const unit = db.units.find((u) => u.id === piece.unitId);
    if (!unit || piece.items.length >= MAX_ITEMS || !roleFits(profile, unit.role)) continue;

    const recommendedBy = lineups.findIndex((l) =>
      l.units.some((u) => u.unitId === unit.id && u.items.includes(itemId)),
    );
    const carryIn = lineups.findIndex((l) => l.units.some((u) => u.unitId === unit.id && u.carry));
    const score =
      (recommendedBy >= 0 ? 1000 - recommendedBy * 10 : 0) +
      (carryIn >= 0 ? 100 - carryIn * 10 : 0) +
      piece.star * 10 +
      unit.cost;
    const reason =
      recommendedBy >= 0
        ? `攻略#${lineups[recommendedBy]!.id} 推荐给${unit.name}`
        : carryIn >= 0
          ? `${unit.name}是攻略#${lineups[carryIn]!.id} 的主C`
          : `${unit.name}的定位（${unit.role}）适合`;
    ranked.push({ unitId: unit.id, reason, score });
  }
  return ranked.sort((a, b) => b.score - a.score).map(({ unitId, reason }) => ({ unitId, reason }));
}

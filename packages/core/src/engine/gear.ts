// How far each unit of the plan's lineup is from the items its guide gives it
// (issue 30, S39): what it wears, what the item bench makes now, and what is
// still to be found. The carry is served first.

import type { Piece } from "../state/index.ts";
import type { EngineDb } from "./db.ts";
import type { EngineLineup } from "./lineups.ts";

/** "on": a unit wears it; "ready": the bench has it or both its components; "half": one of them. */
export type GearState = "on" | "ready" | "half" | "none";

export interface GearItem {
  itemId: string;
  state: GearState;
  /** Components it still needs from the carousel or the board. */
  missing: string[];
}

export interface UnitGear {
  unitId: string;
  carry: boolean;
  items: GearItem[];
}

export interface GearPlan {
  /** Whether the item bench has been seen this game: without it nothing is "ready". */
  seen: boolean;
  units: UnitGear[];
}

/** The guide's first set for each unit that has one, else the items it gives the unit. */
export function gearPlan(lineup: EngineLineup, board: readonly Piece[], bench: readonly string[] | null, db: EngineDb): GearPlan | null {
  const sets = new Map((lineup.gear ?? []).flatMap((g) => (g.sets[0]?.length ? [[g.unitId, g.sets[0]] as const] : [])));
  const planned = lineup.units
    .map((u) => ({ unitId: u.unitId, carry: u.carry, items: sets.get(u.unitId) ?? u.items }))
    .filter((u) => u.items.length)
    .sort((a, b) => Number(b.carry) - Number(a.carry));
  if (!planned.length) return null;
  const recipe = (id: string) => db.items.find((i) => i.id === id)?.recipe ?? [];
  const worn = new Map<string, string[]>();
  for (const p of board) worn.set(p.unitId, [...(worn.get(p.unitId) ?? []), ...p.items]);
  const pool = [...(bench ?? [])];
  const take = (id: string) => {
    const i = pool.indexOf(id);
    if (i < 0) return false;
    pool.splice(i, 1);
    return true;
  };
  const wearing = new Map([...worn].map(([unit, items]) => [unit, [...items]]));
  // Worn first: those items are settled, whoever is served first.
  const settled = planned.map((u) => u.items.map((itemId) => {
    const on = wearing.get(u.unitId) ?? [];
    const i = on.indexOf(itemId);
    if (i < 0) return false;
    on.splice(i, 1);
    return true;
  }));
  // Then whole items on the bench, then components.
  const ready = planned.map((u, n) => u.items.map((itemId, k) => !settled[n]![k] && take(itemId)));
  const units = planned.map((u, n) => ({
    unitId: u.unitId,
    carry: u.carry,
    items: u.items.map((itemId, k): GearItem => {
      if (settled[n]![k]) return { itemId, state: "on", missing: [] };
      if (ready[n]![k]) return { itemId, state: "ready", missing: [] };
      const parts = recipe(itemId);
      const missing = parts.filter((c) => !take(c));
      const state = parts.length && !missing.length ? "ready" : parts.length && missing.length < parts.length ? "half" : "none";
      return { itemId, state, missing };
    }),
  }));
  return { seen: bench !== null, units };
}

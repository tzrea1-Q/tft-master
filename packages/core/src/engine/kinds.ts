// What items and augments lean to (issue 24), for telling which way an opening
// points. Unlike items.ts, which says what a unit may wear, this weighs how
// much an item says about the direction to go.

import type { EngineDb } from "./db.ts";
import type { AugmentKind, EngineLineup, ItemKind } from "./lineups.ts";

export type Lean = Record<ItemKind, number>;

const NONE: Lean = { ad: 0, ap: 0, tank: 0 };

/** Our rule: what each component points to. Spatula and frying pan make emblems, which say nothing of it. */
const COMPONENTS: Record<string, Lean> = {
  DA_Component_BFSword: { ad: 1, ap: 0, tank: 0 },
  DA_Component_RecurveBow: { ad: 1, ap: 0, tank: 0 },
  DA_Component_SparringGloves: { ad: 0.5, ap: 0.5, tank: 0 },
  DA_Component_NeedlesslyLargeRod: { ad: 0, ap: 1, tank: 0 },
  DA_Component_TearOfTheGoddess: { ad: 0, ap: 1, tank: 0 },
  DA_Component_ChainVest: { ad: 0, ap: 0, tank: 1 },
  DA_Component_NegatronCloak: { ad: 0, ap: 0, tank: 1 },
  DA_Component_GiantsBelt: { ad: 0, ap: 0, tank: 1 },
};

const RADIANT = /^(光明版|棱彩版)/;

/** Where one item points: a component by itself, a completed item by its recipe, a radiant one as the item it improves. */
export function itemLean(db: EngineDb, id: string): Lean {
  if (COMPONENTS[id]) return COMPONENTS[id];
  let item = db.items.find((i) => i.id === id);
  if (item && !item.recipe.length && RADIANT.test(item.name)) {
    const base = item.name.replace(RADIANT, "");
    item = db.items.find((i) => i.name === base && i.recipe.length > 0) ?? item;
  }
  const parts = (item?.recipe ?? []).map((p) => COMPONENTS[p] ?? NONE);
  if (!parts.length) return NONE;
  return { ad: avg(parts, "ad"), ap: avg(parts, "ap"), tank: avg(parts, "tank") };
}

const avg = (parts: Lean[], k: ItemKind) => parts.reduce((s, p) => s + p[k], 0) / parts.length;

export function sumLean(db: EngineDb, ids: readonly string[]): Lean {
  const total = { ...NONE };
  for (const id of ids) {
    const l = itemLean(db, id);
    total.ad += l.ad;
    total.ap += l.ap;
    total.tank += l.tank;
  }
  return total;
}

/** What the lineup's carries wear: their items, else the usual set from the guide's gear. */
export function carryLean(lineup: EngineLineup, db: EngineDb): Lean {
  const ids = lineup.units.filter((u) => u.carry).flatMap((u) => {
    const set = lineup.gear?.find((g) => g.unitId === u.unitId)?.sets[0] ?? [];
    return u.items.length ? u.items : set;
  });
  return sumLean(db, ids);
}

/** The damage kind a lineup's carries want; null when the guide does not say. */
export function damageOf(lineup: EngineLineup, db: EngineDb): "ad" | "ap" | null {
  const { ad, ap } = carryLean(lineup, db);
  if (ad === ap) return null;
  return ad > ap ? "ad" : "ap";
}

/** The kinds one augment is of. The game data does not say, so it is told from its id and what it gives. */
export function augmentKinds(augment: { id: string; name: string; description: string }): AugmentKind[] {
  const kinds: AugmentKind[] = [];
  if (/HeroAugment/i.test(augment.id)) kinds.push("hero");
  if (/神器/.test(augment.description)) kinds.push("artifact");
  if (/纹章/.test(augment.description)) kinds.push("emblem");
  if (isEconomy(augment.description)) kinds.push("economy");
  return kinds;
}

/** Gold is what it is for: much of it at once, some every round or stage, or more interest. A few coins on the side are not. */
function isEconomy(text: string): boolean {
  const once = [...text.matchAll(/获得(\d+)金币/g)].some((m) => Number(m[1]) >= 12);
  return once || /(每回合|回合开始时|每个阶段开始时).{0,6}获得\d+金币|生成金币|最大利息|储存相当于你获得利息/.test(text);
}

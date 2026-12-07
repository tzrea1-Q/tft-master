// Item profiles from their components, and which unit roles they suit.
// Rule (agreed for S4): pure defensive items go to tanks only; items with a
// B.F. Sword but no Rod never go to magic units; Rod without Sword never to
// physical units. Catches advice like a Dragon's Claw on a marksman.

import type { EngineDb, EngineItem } from "./db.ts";

const SWORD = "DA_Component_BFSword";
const ROD = "DA_Component_NeedlesslyLargeRod";
const DEFENSIVE = new Set(["DA_Component_ChainVest", "DA_Component_NegatronCloak", "DA_Component_GiantsBelt"]);

export type ItemProfile = "defensive" | "physical" | "magic" | "flexible";

export function itemById(db: EngineDb, id: string): EngineItem | undefined {
  return db.items.find((i) => i.id === id);
}

/** A component is anything used in a recipe (or named like one when unknown). */
export function isComponent(db: EngineDb, id: string): boolean {
  return id.startsWith("DA_Component_") || db.items.some((i) => i.recipe.includes(id));
}

export function itemProfile(db: EngineDb, id: string): ItemProfile {
  const recipe = itemById(db, id)?.recipe ?? [];
  const parts = recipe.length > 0 ? recipe : [id];
  if (parts.every((p) => DEFENSIVE.has(p))) return "defensive";
  const sword = parts.includes(SWORD);
  const rod = parts.includes(ROD);
  if (sword && !rod) return "physical";
  if (rod && !sword) return "magic";
  return "flexible";
}

/** Whether a unit with this chessRole may carry the item. */
export function roleFits(profile: ItemProfile, role: string): boolean {
  switch (profile) {
    case "defensive":
      return role.includes("坦克") || role === "HybridTank";
    case "physical":
      return !role.startsWith("魔法");
    case "magic":
      return !role.startsWith("物理");
    case "flexible":
      return true;
  }
}

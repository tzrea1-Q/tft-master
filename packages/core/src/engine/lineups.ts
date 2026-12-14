// Lineup matching (issue 18): rank strategy-library lineups by how much of their
// final board the player already fields.

import type { LevelGoal } from "./season.ts";

export interface EngineLineupUnit {
  unitId: string;
  star: number;
  items: string[];
  carry: boolean;
  /** Where it stands: rows 1 (the front) to 4, columns 1 to 7. */
  at?: { row: number; col: number };
  /** A place any of several units may take (掌盟's 灵活位), not a key one. */
  flex?: boolean;
}

/** When to level and roll: go for three stars at a low level, or level first (issue 23). */
export type Tempo = "reroll5" | "reroll6" | "reroll7" | "fast8" | "fast9";

/** How good its guide says a lineup is, the best first. */
export const GRADES = ["S", "A", "B", "C", "D"] as const;
export type Grade = (typeof GRADES)[number];

/** What a unit may wear: whole sets, the usual first, and good single items of the rarer kinds. */
export interface Gear {
  unitId: string;
  sets: string[][];
  artifacts: string[];
  radiants: string[];
  emblems: string[];
}

/** What items lean to: attack damage, ability power or holding the line. */
export const ITEM_KINDS = ["ad", "ap", "tank"] as const;
export type ItemKind = (typeof ITEM_KINDS)[number];

/** Augments a lineup may ask for by kind: gold, an artifact, an emblem (转职), or the one made for a unit. */
export const AUGMENT_KINDS = ["economy", "artifact", "emblem", "hero"] as const;
export type AugmentKind = (typeof AUGMENT_KINDS)[number];

/** The opening a lineup is for (issue 24): any of these points to it. */
export interface Opening {
  /** Units to have a pair or two stars of early. */
  units: string[];
  /** Traits to have several different units of early. */
  traits: string[];
  items: string[];
  itemKinds: ItemKind[];
  augments: string[];
  augmentKinds: AugmentKind[];
}

/** When a guide says to leave its lineup (issue 28): the case it is for. */
export type ExitWhen =
  /** By this round, these units (the carries if none) are short of so many copies or of a star. */
  | { kind: "short"; by: string; units: string[]; copies?: number; star?: number }
  /** So many others are playing it. */
  | { kind: "contested"; rivals: number }
  /** None of the augments it needs came. */
  | { kind: "noAugment" }
  | { kind: "health"; below: number }
  /** One of these items or augments came. */
  | { kind: "got"; items: string[]; augments: string[] };

/** One way out of a lineup: what to do when the case holds. */
export interface Exit {
  when: ExitWhen;
  /** The lineup to go for instead, by id. */
  to?: string;
  tempo?: Tempo;
  /** Stop going for it and spend on holding the health. */
  stabilize?: boolean;
  text?: string;
}

/** Structurally compatible with @tft-master/data's Lineup. */
export interface EngineLineup {
  id: string;
  name: string;
  units: EngineLineupUnit[];
  /** Units fielded on the way there. */
  boards?: { early: string[]; middle: string[] };
  /** The board it opens with, if the guide places it. */
  start?: EngineLineupUnit[];
  tempo?: Tempo;
  /** Where the guide departs from the tempo. */
  pace?: { levels: LevelGoal[]; rollAt?: number; stopStar?: number };
  gear?: Gear[];
  /** Augments the lineup is not worth playing without; one of them will do. */
  needsAugment?: string[];
  augments?: { recommended: string[]; alternatives: string[] };
  /** To take from the carousel, the most wanted first. */
  components?: string[];
  grade?: Grade;
  enter?: Opening;
  /** Ways out, in the order the guide gives them. */
  exits?: Exit[];
}

/** Where a grade is among all; lineups without one are in the middle. */
const rankOf = (l: EngineLineup) => GRADES.indexOf(l.grade ?? "B");

export interface LineupMatch {
  lineupId: string;
  name: string;
  /** |board ∩ lineup| / |lineup|, over distinct units. */
  ratio: number;
  have: string[];
  missing: string[];
}

export function matchLineups(
  boardUnitIds: readonly string[],
  lineups: readonly EngineLineup[],
  limit = 3,
): LineupMatch[] {
  const board = new Set(boardUnitIds);
  const grades = new Map(lineups.map((l) => [l.id, rankOf(l)]));
  return lineups
    .map((l) => {
      const core = [...new Set(l.units.map((u) => u.unitId))];
      const have = core.filter((id) => board.has(id));
      return {
        lineupId: l.id,
        name: l.name,
        ratio: core.length ? have.length / core.length : 0,
        have,
        missing: core.filter((id) => !board.has(id)),
      };
    })
    .sort((a, b) => b.ratio - a.ratio || grades.get(a.lineupId)! - grades.get(b.lineupId)! || (a.lineupId < b.lineupId ? 1 : a.lineupId > b.lineupId ? -1 : 0))
    .slice(0, limit);
}

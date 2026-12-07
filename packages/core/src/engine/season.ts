// The slice of the season's hand-maintained numbers and rules the engine reads.
// Structurally compatible with @tft-master/data's SeasonConfig.

export interface EngineSeason {
  /** Percent per cost 1..5 that one shop slot rolls it, by player level. */
  shopOdds: { byLevel: Readonly<Record<string, readonly number[]>> };
  poolCopies: { byCost: Readonly<Record<string, { copies: number }>> };
  xpToNextLevel: { byLevel: Readonly<Record<string, number>> };
  economy: {
    rerollCost: number;
    shopSlots: number;
    xpPerPurchase: { gold: number; xp: number };
    interest: { perGold: number; max: number };
  };
  /** Units that are not in the shop until a condition is met, with {ID} for unit and trait names. */
  unlocks: { units: readonly { unit: string; condition: string }[] };
  strategy: Strategy;
}

/** What can be known about a shop slot. The rules are made of these. */
export type SlotFact =
  /** As many copies owned as any lineup in question wants. */
  | "enough"
  /** With what else is in the shop, it makes the next star. */
  | "completesStar"
  /** At least one copy is owned. */
  | "pair"
  /** On the board now. */
  | "fielded"
  /** In the lineup the player locked or, failing that, the best match. */
  | "target"
  /** In a board of a candidate lineup for this point in the game. */
  | "candidate"
  /** In the early boards of several lineups. */
  | "staple"
  /** Fielding it takes a trait to its next tier. */
  | "activatesTrait"
  /** Fewer units owned than the level lets the player field. */
  | "shortOfUnits";

export interface SlotRule {
  all: readonly SlotFact[];
  /** First and last stage the rule is for. */
  stages?: readonly [number, number];
  buy: boolean;
  /** Not worth losing interest over, unless it is time to spend. */
  saveInterest?: boolean;
  /** The reason, in a word. */
  word: string;
}

export interface Strategy {
  /** The first rule that holds decides. */
  shop: {
    rules: readonly SlotRule[];
    /** Words for why not: no rule holds, the gold does not reach, it would cost interest. */
    otherwise: string;
    tooExpensive: string;
    costsInterest: string;
  };
  /** How much of a lineup must be there to buy for it unasked, 0..1. */
  targetFrom: number;
  /** And to spend gold when its level is reached. */
  rollFrom: number;
  /** Lineups whose early board a unit must be in to be a staple. */
  stapleIn: number;
  /** At this health or less, survive first. */
  lowHealth: number;
  /** Player level to have by a round, in order. */
  levels: readonly { round: string; level: number }[];
}

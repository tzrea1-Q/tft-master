// The slice of the season's hand-maintained numbers and rules the engine reads.
// Structurally compatible with @tft-master/data's SeasonConfig.

import type { Tempo } from "./lineups.ts";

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
  unlocks: { units: readonly { unit: string; level: number | null; condition: string; check?: UnlockCheck }[] };
  strategy: Strategy;
}

/** An unlock condition that can be told from the board and the gold. `traits`: units with any of them. */
export type UnlockCheck =
  | { kind: "gold"; amount: number }
  /** So many different ones on the board. */
  | { kind: "field"; traits: readonly string[]; count: number }
  /** Stars of the different ones on the board, together. */
  | { kind: "stars"; traits: readonly string[]; sum: number }
  /** Items on one of them. */
  | { kind: "items"; traits: readonly string[]; count: number };

export const stageOf = (label: string | null) => (label ? Number(label.split("-")[0]) : null);

/** "3-2" -> 302, so that rounds compare. */
export function orderOf(label: string): number {
  const [stage, step] = label.split("-").map(Number);
  return stage! * 100 + step!;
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
  /** In the lineup the plan is for. */
  | "target"
  /** The plan's lineup is settled on, or locked. */
  | "settled"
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
  /** A must: what the lineup needs, not just something that may come in handy (S22). */
  strong?: boolean;
  /** Not worth losing interest over, unless it is time to spend. */
  saveInterest?: boolean;
  /** The reason, in a word. */
  word: string;
}

export interface Strategy {
  /** The first rule that holds decides. */
  shop: {
    rules: readonly SlotRule[];
    /** Words for why not: no rule holds, the gold does not reach, it would cost interest, or gold that is being saved for an unlock. */
    otherwise: string;
    tooExpensive: string;
    costsInterest: string;
    keepsGold: string;
  };
  /** Share of the lineups whose early board a unit must be in to be a staple. */
  stapleShare: number;
  /** At this health or less, survive first. */
  lowHealth: number;
  /** Player level to have by a round, in order, while no lineup is settled on. */
  levels: readonly LevelGoal[];
  tempos: Readonly<Record<Tempo, TempoRule>>;
}

export interface LevelGoal { round: string; level: number }

export interface TempoRule {
  /** For the UI. */
  name: string;
  /** The level to roll at. */
  rollAt: number;
  /** Roll with the gold above full interest, and stay at that level, until the carries have three stars. */
  slow?: boolean;
  levels: readonly LevelGoal[];
}

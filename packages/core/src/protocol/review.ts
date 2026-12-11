// The single-game review (issue 26), as the page gets it: facts the engine
// works out from a game record, each naming the round it comes from, so the
// page can open that frame and the coach can only cite what is here.
// Opponents are numbered; their names are only for this machine's pages.

import type { BenchUnit, Piece } from "../state/index.ts";

/** Where a fact comes from: the planning phase (frame) of the record. */
export interface At {
  roundIndex: number;
  label: string | null;
}

/** An opponent, numbered by first appearance as in an export ("对手 n"). Names stay on this machine. */
export interface Opponent {
  n: number;
  name: string;
}

export interface RoundFacts {
  at: At;
  health: number | null;
  standing: number | null;
  /** From the screen; null without it. */
  level: number | null;
  gold: number | null;
  /** The plan's lineup in this round. */
  lineupId: string | null;
  /** Health lost in the combat after this planning phase; null if unknown. */
  lost: number | null;
  /** Against another player only; null for creeps, the carousel and the unknown. */
  result: "win" | "loss" | null;
}

/** Copies of one unit a lineup is built on. */
export interface Copies {
  unitId: string;
  /** Copies in the shared pool. */
  pool: number;
  /** One-star copies the player had, board and bench. */
  mine: number;
  /** One-star copies on opponents' boards (their benches are not in the game file: at least this many). */
  others: { n: number; copies: number }[];
}

/** How much others were after a lineup's units, as their boards showed it in one round. */
export interface Contest {
  at: At;
  lineupId: string;
  keys: Copies[];
  /** Opponents playing it: their board is mostly it, or they hold two stars of one of its keys. */
  rivals: number[];
  contested: boolean;
}

/** What the player had to go by when the lineups were open. */
export interface OpeningFacts {
  at: At;
  /** Units with two copies or more, board and bench. */
  pairs: { unitId: string; copies: number }[];
  items: string[];
  augments: string[];
  /** What the page recommended then, best first. */
  routes: { lineupId: string; kind: "reroll" | "fast"; score: number; reasons: string[] }[];
}

/** Another lineup that was there to go for when the signal came. */
export interface Alternative {
  at: At;
  lineupId: string;
  score: number;
  /** The played lineup's score in the same round. */
  playedScore: number;
  /** Units the player had that it also uses, and those that would go. */
  keep: string[];
  drop: string[];
}

export interface LineupReview {
  /** The lineup the player ended up on; null if none. */
  played: string | null;
  /** Each change of the plan's lineup. */
  changes: { at: At; from: string | null; to: string }[];
  /** When the plan first held the played lineup for good. */
  since: At | null;
  /** The first round from then on that showed it was contested, on what could be seen then. */
  signal: Contest | null;
  /** What was there to go for instead, then. */
  better: Alternative | null;
  /** Hindsight: how it stood in the last round known, when it was more than the signal showed. */
  later: Contest | null;
  /** Everyone's end, the player as n = 0. */
  lobby: { n: number; standing: number; lineupId: string | null; ratio: number }[];
  /** When a way out the guide of the plan's lineup gives first held (issue 28), and whether the plan left then. Absent before S35. */
  exits?: ExitFact[];
}

export interface ExitFact {
  at: At;
  lineupId: string;
  /** What the guide says, in words. */
  text: string;
  /** The plan left the lineup in that round or the next. */
  taken: boolean;
}

export type KeyReason = "loss" | "change" | "window" | "streak";

export interface KeyRound {
  at: At;
  why: KeyReason[];
  lost: number | null;
  /** What the player did in this planning phase. */
  did: {
    bought: string[];
    /** Units the shop marked a must in this round and the player did not buy (records from S24 on). */
    skipped: string[];
    added: string[];
    removed: string[];
    starred: string[];
    level: [number | null, number | null];
    gold: [number | null, number | null];
    lineup: [string | null, string | null];
  };
  /** What the assistant said in it: what it showed while the round went on, where the record has it. */
  said: { todo: string[]; mustBuy: string[]; coach: string[] };
}

export type Missing = "screen" | "augments" | "opponents";

export interface ReviewFacts {
  gameId: number;
  placement: number | null;
  lastLabel: string | null;
  opponents: Opponent[];
  rounds: RoundFacts[];
  opening: OpeningFacts | null;
  lineup: LineupReview;
  keyRounds: KeyRound[];
  /** What the record lacks, so the review does not guess at it. */
  missing: Missing[];
}

/** One game in the review list: only what the record already has. */
export interface ReviewGameView {
  id: number;
  source: "live" | "replay";
  startedAt: number;
  endedAt: number | null;
  placement: number | null;
  lastLabel: string | null;
  /** The plan's lineup in the last round, and its name if the library still has it. */
  lineupId: string | null;
  lineupName: string | null;
}

/** One planning phase of a game, opened from a fact. */
export interface ReviewFrameView {
  at: At;
  health: number | null;
  standing: number | null;
  level: number | null;
  gold: number | null;
  board: Piece[];
  bench: BenchUnit[];
  lineupId: string | null;
  todo: string[];
  coach: { question: string; directive: string | null; reasons: string[] }[];
  /** Their boards as the game file had them; null without it. */
  opponents: { n: number; health: number; standing: number; board: Piece[] }[] | null;
}

/** The coach's diagnosis and lessons of a game (S26), as it is written and once kept. */
export interface ReviewDiagnosis {
  status: "writing" | "done" | "error";
  diagnosis: string[];
  lessons: string[];
  /** Where it is still at odds with the facts. */
  problems: string[];
  error: string | null;
  /** When it was written; null while writing. */
  createdAt: number | null;
}

/** A question about a reviewed game and the coach's answer (S27). */
export interface ReviewQA {
  /** Unique within the game; a kept one's id from the record. */
  id: number;
  question: string;
  status: "writing" | "done" | "error";
  answer: string;
  problems: string[];
  error: string | null;
}

// The game record (issue 12): one frame per planning phase plus the log events,
// kept in local SQLite. Frames hold the merged own state, the raw game-file
// snapshot (all 8 players: written to disk, never read during the game) and what
// the coach said. Only an anonymized export ever leaves the machine.

import type { Advice, StateView } from "@tft-master/core";

export type RecordSource = "live" | "replay";

export interface GameRow {
  id: number;
  source: RecordSource;
  /** Epoch ms. */
  startedAt: number;
  endedAt: number | null;
  /** Final placement 1–8, from the last game file. */
  placement: number | null;
  /** Round label of the last combat, e.g. "6-5". */
  lastLabel: string | null;
  /** Tencent data version used for advice, e.g. "16.23". */
  dataVersion: string | null;
  /** The local player's PUUID. Local only: never exported. */
  selfPuuid: string | null;
  /** The strategy library in use, by id (issue 28); null before. */
  library: string | null;
}

/** One answer of the coach, as shown to the user. */
export interface CoachEntry {
  id: number;
  question: string;
  status: string;
  directive: string | null;
  reasons: string[];
  expand: string | null;
  problems: { code: string; message: string }[];
  rewritten: boolean;
  error: string | null;
  /** Answered without thinking because thinking took too long. Absent before S10, as are the times. */
  quick?: boolean;
  firstTokenSeconds?: number | null;
  totalSeconds?: number | null;
}

export interface Frame {
  gameId: number;
  /** Planning phases seen so far in this game (1 for the first). */
  roundIndex: number;
  label: string | null;
  /** Epoch ms of the phase start. */
  at: number;
  /** Merged own state at the end of the phase (or now, for the current one). */
  state: StateView;
  advice: Advice;
  /** TFTEoGStats.json text written as this phase ended; null if none was captured. */
  raw: string | null;
  coach: CoachEntry[];
}

export interface RecordedEvent {
  gameId: number;
  at: number;
  roundIndex: number;
  /** "phaseEnd" (called "phase" before S11, same data) | "purchase" | "starUp" | "gameEnd" | "manual" | "screen" | "shown" (what the assistant showed, from S24). */
  kind: string;
  data: unknown;
}

/** What the review coach wrote of a game (issue 26, S26), kept so it is not asked again. */
export interface GameReview {
  gameId: number;
  createdAt: number;
  model: string | null;
  /** The answer as written. */
  text: string;
  diagnosis: string[];
  lessons: string[];
  /** Where it was still at odds with the facts. */
  problems: string[];
  /** Seconds it took, rewrite included. */
  seconds: number | null;
  usage: { promptTokens: number; completionTokens: number } | null;
}

/** A question asked about a reviewed game, and the coach's answer (S27). */
export interface ReviewQuestion {
  id: number;
  gameId: number;
  at: number;
  question: string;
  answer: string;
  /** Where the answer is still at odds with what it was given. */
  problems: string[];
}

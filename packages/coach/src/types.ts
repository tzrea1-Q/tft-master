// Shared shapes of the coach pipeline (issue 22):
// knowledge + situation -> retrieval slice -> prompt -> streamed answer ->
// parsed advice -> legality check against the engine.

import type { Action, Advice, BenchUnit, Phase, Piece, Problem, Resolved, ShopSlot, Xp } from "@tft-master/core";

/** The own board one planning phase ended with, from the game files. */
export interface BoardRecord {
  /** Epoch ms. */
  at: number;
  health: number;
  board: Piece[];
}

/** Everything the coach is told about the current moment (rendered by `renderSituation`). */
export interface SituationInput {
  /** Round label such as "5-2", or null before the opening carousel. */
  label: string | null;
  phase: Phase | null;
  /** Latest own board; `at` is when the game file was written, null for manual boards. */
  board: { units: Piece[]; source: "file" | "manual"; at: number | null } | null;
  health: number | null;
  standing: number | null;
  gold: Resolved<number> | null;
  level: Resolved<number> | null;
  /** From the screen. */
  xp?: Xp | null;
  /** From the screen; null or absent when it cannot be seen. */
  shop?: ShopSlot[] | null;
  /** Gold, level and XP are from the combat before: the income at the start of planning is still to come. */
  beforeIncome?: boolean;
  /** The strategy-library lineup the player decided on. */
  lockedLineup?: string | null;
  bench: BenchUnit[];
  /** Earlier planning phases, oldest first (the renderer keeps the last 8). */
  history: BoardRecord[];
  /** Purchases from the log, oldest first (the renderer shows the last 15 and the total). */
  purchases: { at: number; unitId: string }[];
  /** Engine output for the current board. */
  advice: Advice;
  /** Choices on screen, e.g. an augment pick or an item anvil; ids. */
  options?: { kind: "augment" | "item"; ids: string[] };
  question: string;
}

/** The three parts of an answer in the output format the system prompt demands. */
export interface ParsedAdvice {
  /** Text after 【指令】, trimmed; null when missing. */
  directive: string | null;
  /** Non-empty lines under 【理由】, each trimmed (leading "1." / "-" kept as written). */
  reasons: string[];
  /** Text under 【展开】, or null. */
  expand: string | null;
  /** Id of the lineup after 【换路线】, or null. */
  changeTo: string | null;
}

/** Output-format compliance, as measured by run_eval.py's `check()`. */
export interface FormatCheck {
  hasDirective: boolean;
  directiveLength: number | null;
  reasons: number;
  chars: number;
  /** Source tags such as [攻略#123], [DB-装备], [对局记录], [假设]. */
  citations: number;
  /** Directive present and ≤30 chars, 1–3 reasons. */
  ok: boolean;
}

/** Legality of an answer: the concrete actions read out of it and what the engine rejects. */
export interface AdviceCheck {
  actions: Action[];
  problems: Problem[];
}

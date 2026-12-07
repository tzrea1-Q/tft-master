// Between the main process and the one that looks at the screen.

import type { HudReading } from "@tft-master/vision";

/** What a look at the screen found. */
export type Look =
  | { kind: "hud"; at: number; hud: HudReading }
  /** The game is in front, but its bottom bar is not there (carousel, augments, loading). */
  | { kind: "noHud"; at: number }
  /** Some other window is in front. */
  | { kind: "away"; at: number };

export type ToScreen =
  | { type: "vocabulary"; units: [string, string][]; xpToNextLevel: Record<string, number> }
  | { type: "look"; on: boolean }
  /** Check that everything loads and works on this machine, without a game. */
  | { type: "selfTest" };

export type FromScreen =
  | { type: "look"; look: Look }
  | { type: "error"; message: string }
  | { type: "selfTest"; ok: boolean; message: string };

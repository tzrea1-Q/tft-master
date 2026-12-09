// Between the main process and the one that looks at the screen.

import type { BenchSlot, HudReading } from "@tft-master/vision";

/** What a look at the screen found. */
export type Look =
  /** `bench`: the item bench, null when it cannot be seen or there are no icons to know items by. */
  | { kind: "hud"; at: number; hud: HudReading; bench: BenchSlot[] | null }
  /** The game is in front, but its bottom bar is not there (carousel, augments, loading). */
  | { kind: "noHud"; at: number }
  /** Some other window is in front. */
  | { kind: "away"; at: number };

export type ToScreen =
  | { type: "vocabulary"; units: [string, string][]; xpToNextLevel: Record<string, number> }
  | { type: "look"; on: boolean }
  /** The season's item icons as Tencent serves them (PNG), to know the item bench by. */
  | { type: "icons"; icons: [id: string, png: Uint8Array][] }
  /** Check that everything loads and works on this machine, without a game. */
  | { type: "selfTest" };

export type FromScreen =
  | { type: "look"; look: Look }
  | { type: "error"; message: string }
  | { type: "selfTest"; ok: boolean; message: string };

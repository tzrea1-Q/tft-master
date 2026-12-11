// Hand-maintained per-season numbers the engine needs but the Tencent data does
// not carry: shop odds, pool sizes, XP, economy and unlock conditions. Every
// value names its sources and a status, so the UI can label estimates
// ("按假设估算") instead of presenting them as fact (issue 18).

import type { Strategy, UnlockCheck } from "@tft-master/core";
import type { TeamCodeTable } from "./teamcode.ts";
import s19 from "../config/s19.json" with { type: "json" };

export type ValueStatus = "official" | "third-party" | "assumed";

export interface Source {
  title: string;
  url: string;
}

export interface UnlockCondition {
  unit: string;
  /** Minimum player level, or null when there is none. */
  level: number | null;
  /** Chinese text with `{ID}` placeholders for unit or trait ids. */
  condition: string;
  corroboratedBy?: string[];
  check?: UnlockCheck;
}

export interface SeasonConfig {
  season: string;
  patch: string;
  verifiedOn: string;
  sources: Record<string, Source>;
  shopOdds: {
    status: ValueStatus;
    sources: string[];
    /** Level -> percent per cost 1..5. */
    byLevel: Record<string, number[]>;
    disputed?: Record<string, { alternative: number[]; source: string }>;
  };
  poolCopies: {
    byCost: Record<string, { copies: number; status: ValueStatus; sources: string[] }>;
  };
  distinctUnits: { status: ValueStatus; sources: string[]; byCost: Record<string, number> };
  xpToNextLevel: { status: ValueStatus; sources: string[]; byLevel: Record<string, number> };
  economy: {
    status: ValueStatus;
    sources: string[];
    rerollCost: number;
    shopSlots: number;
    xpPerPurchase: { gold: number; xp: number };
    interest: { perGold: number; max: number };
  };
  unlockables: { status: ValueStatus; sources: string[]; rules: string[] };
  unlocks: { status: ValueStatus; sources: string[]; units: UnlockCondition[] };
  /** The team planner's unit numbers (S36), worked out rather than published. */
  teamCodes?: { status: ValueStatus; sources: string[]; note: string } & TeamCodeTable;
  /** The engine's rules of thumb (issue 18): checked against recorded games, not official. */
  strategy: Strategy & { note: string };
}

const CONFIGS: Record<string, SeasonConfig> = {
  "2026.S19": s19 as unknown as SeasonConfig,
};

/** The config for a season string such as `2026.S19`, or null if none is maintained. */
export function seasonConfig(season: string): SeasonConfig | null {
  return CONFIGS[season] ?? null;
}

/** Shop odds for a player level as fractions per cost 1..5. */
export function shopOdds(config: SeasonConfig, level: number): number[] | null {
  const row = config.shopOdds.byLevel[String(level)];
  return row ? row.map((p) => p / 100) : null;
}

export function unlockCondition(config: SeasonConfig, unitId: string): UnlockCondition | null {
  return config.unlocks.units.find((u) => u.unit === unitId) ?? null;
}

/** Replaces `{ID}` placeholders with display names; unknown ids are left as is. */
export function renderTemplate(text: string, nameOf: (id: string) => string | undefined): string {
  return text.replace(/\{([A-Za-z0-9_]+)\}/g, (whole, id: string) => nameOf(id) ?? whole);
}

/** Placeholder ids used in a template. */
export function templateIds(text: string): string[] {
  return [...text.matchAll(/\{([A-Za-z0-9_]+)\}/g)].map((m) => m[1]!);
}

// The way through a game the guide gives (issue 30, S40): opening, the boards on
// the way, the big roll and the lineup built, with where the player is now and
// what the engine knows of each step. Before a lineup is settled on, the few
// most worth heading for, side by side.

import type { BenchUnit, Piece } from "../state/index.ts";
import type { EngineDb } from "./db.ts";
import { exitsDue, exitText, type ExitPlace } from "./exits.ts";
import { augmentKinds, damageOf, sumLean } from "./kinds.ts";
import type { EngineLineup } from "./lineups.ts";
import type { Recommendation } from "./recommend.ts";
import { orderOf, type EngineSeason } from "./season.ts";
import { ownedCopies, stopStarOf, tempoOf } from "./shop.ts";

export type StepKey = "opening" | "early" | "middle" | "roll" | "formed";
export type StepState = "done" | "now" | "later";

/** Something the guide asks for, and whether the player has it; null when that cannot be told. */
export interface Check {
  text: string;
  met: boolean | null;
}

export interface RoadStep {
  key: StepKey;
  /** The round it begins with. */
  from: string;
  state: StepState;
  /** Units the guide fields in it; empty when it does not say. */
  units: { unitId: string; owned: boolean }[];
  /** Its levels, by the tempo: reached, or missed once their round is over; null while neither can be told. */
  levels: { round: string; level: number; reached: boolean | null }[];
  checks: Check[];
}

export interface Roadmap {
  steps: RoadStep[];
  /** The guide's ways out, and whether each holds now. */
  exits: { text: string; holds: boolean }[];
}

export interface Hold {
  label: string | null;
  board: readonly Piece[];
  bench: readonly BenchUnit[];
  level: number | null;
  /** Items not worn, if seen. */
  items: readonly string[];
  augments: readonly string[];
  health: number | null;
}

const FROM: Record<StepKey, string> = { opening: "1-1", early: "2-1", middle: "3-1", roll: "4-1", formed: "5-1" };
const SURE_TRAIT = 3;
const KIND = { ad: "物理装", ap: "法系装", tank: "坦克装" } as const;
const AUGMENT_KIND = { economy: "经济", artifact: "神器", emblem: "转职", hero: "专属" } as const;
const unique = <T>(xs: readonly T[]) => [...new Set(xs)];

/** What the guide wants to open with, held or not. */
export function openingChecks(lineup: EngineLineup, h: Hold, db: EngineDb): Check[] {
  const enter = lineup.enter;
  if (!enter) return [];
  const owned = ownedCopies(h.board, h.bench);
  const items = [...h.items, ...h.board.flatMap((p) => p.items)];
  const lean = sumLean(db, items);
  const way = lean.ad + lean.ap >= 1 && Math.abs(lean.ad - lean.ap) >= 1 ? (lean.ad > lean.ap ? "ad" : "ap") : null;
  const name = (id: string) => db.units.find((u) => u.id === id)?.name ?? id;
  const augment = (id: string) => db.augments?.find((a) => a.id === id)?.name ?? id;
  const kinds = new Set(h.augments.flatMap((id) => {
    const a = db.augments?.find((x) => x.id === id);
    return a ? augmentKinds(a) : [];
  }));
  return [
    ...enter.units.map((id) => ({ text: `${name(id)}对子`, met: (owned.get(id) ?? 0) >= 2 })),
    ...enter.traits.map((t) => {
      const n = [...owned.keys()].filter((id) => db.units.find((u) => u.id === id)?.traitIds.includes(t)).length;
      return { text: `${Math.min(n, SURE_TRAIT)}/${SURE_TRAIT} 个${db.traits.find((x) => x.id === t)?.name ?? t}`, met: n >= SURE_TRAIT };
    }),
    ...enter.items.map((id) => ({ text: db.items.find((i) => i.id === id)?.name ?? id, met: items.includes(id) })),
    ...enter.itemKinds.map((k) => ({ text: KIND[k], met: k === "tank" ? null : way === k })),
    ...enter.augments.map((id) => ({ text: `「${augment(id)}」`, met: h.augments.includes(id) })),
    ...enter.augmentKinds.map((k) => ({ text: `${AUGMENT_KIND[k]}海克斯`, met: kinds.has(k) })),
  ];
}

/** Where the guide's way stands now. Null without the season's tempos. */
export function roadmap(lineup: EngineLineup, h: Hold, db: EngineDb, season: EngineSeason): Roadmap | null {
  const rule = tempoOf(lineup, season);
  if (!rule) return null;
  const owned = ownedCopies(h.board, h.bench);
  const now = h.label ? orderOf(h.label) : 0;
  const rollRound = rule.levels.find((g) => g.level === rule.rollAt)?.round ?? FROM.roll;
  const from: Record<StepKey, string> = {
    ...FROM,
    // A reroll rolls early; the lineup is built when its carries are.
    roll: rollRound,
    middle: orderOf(rollRound) <= orderOf(FROM.middle) ? rollRound : FROM.middle,
    formed: orderOf(rollRound) >= orderOf(FROM.formed) ? nextStage(rollRound) : FROM.formed,
  };
  const keys: StepKey[] = ["opening", "early", "middle", "roll", "formed"];
  // A step as long as nothing: a reroll has no middle between opening its board and rolling.
  const shown = keys.filter((k, i) => i === keys.length - 1 || orderOf(from[k]) < orderOf(from[keys[i + 1]!]));
  const current = [...shown].reverse().find((k) => orderOf(from[k]) <= now) ?? "opening";
  const at = shown.indexOf(current);
  const units = (ids: readonly string[]) => unique(ids).map((unitId) => ({ unitId, owned: owned.has(unitId) }));
  const star = stopStarOf(lineup, season);
  const steps = shown.map((key, i): RoadStep => {
    const end = shown[i + 1] ? orderOf(from[shown[i + 1]!]) : Infinity;
    const levels = rule.levels.filter((g) => orderOf(g.round) >= orderOf(from[key]) && orderOf(g.round) < end).map((g) => ({
      ...g, reached: h.level === null ? null : h.level >= g.level ? true : orderOf(g.round) < now ? false : null,
    }));
    const carries = lineup.units.filter((u) => u.carry);
    const step = {
      opening: () => ({ units: units([...(lineup.start ?? []).map((u) => u.unitId), ...(lineup.enter?.units ?? [])]), checks: openingChecks(lineup, h, db) }),
      early: () => ({ units: units(lineup.boards?.early ?? []), checks: [] }),
      middle: () => ({ units: units(lineup.boards?.middle ?? []), checks: [] }),
      roll: () => ({
        units: units(carries.map((u) => u.unitId)),
        checks: [
          { text: `在 ${rule.rollAt} 级大搜`, met: h.level === null ? null : h.level >= rule.rollAt },
          ...carries.map((u) => {
            const have = owned.get(u.unitId) ?? 0;
            return { text: `${db.units.find((x) => x.id === u.unitId)?.name ?? u.unitId} ${star}★（${Math.min(have, 3 ** (star - 1))}/${3 ** (star - 1)} 张）`, met: have >= 3 ** (star - 1) };
          }),
        ],
      }),
      formed: () => ({ units: units(lineup.units.map((u) => u.unitId)), checks: [] }),
    }[key]();
    return { key, from: from[key], state: i < at ? "done" : i === at ? "now" : "later", levels, ...step };
  });
  const place: ExitPlace = { label: h.label, board: h.board, bench: h.bench, health: h.health, augments: h.augments, items: [...h.items, ...h.board.flatMap((p) => p.items)] };
  const due = exitsDue(lineup, place);
  return { steps, exits: (lineup.exits ?? []).map((e) => ({ text: exitText(e, [], db, season).replace(/^攻略的退路：/, ""), holds: due.includes(e) })) };
}

const nextStage = (label: string) => `${Number(label.split("-")[0]) + 1}-1`;

/** One of the lineups worth heading for, as the player would weigh it. */
export interface Candidate {
  lineupId: string;
  score: number;
  reasons: string[];
  checks: Check[];
  /** Different units of it held, of how many. */
  have: number;
  total: number;
  /** Its carries: copies held, and how many it takes. */
  carries: { unitId: string; have: number; want: number }[];
  /** What its carries' items do, and whether the items held point the same way; null when they point nowhere yet. */
  damage: { kind: "ad" | "ap"; agrees: boolean | null } | null;
}

export function candidates(routes: readonly Recommendation[], lineups: readonly EngineLineup[], h: Hold, db: EngineDb, season: EngineSeason): Candidate[] {
  const owned = ownedCopies(h.board, h.bench);
  const lean = sumLean(db, [...h.items, ...h.board.flatMap((p) => p.items)]);
  const way = lean.ad + lean.ap >= 1 && Math.abs(lean.ad - lean.ap) >= 1 ? (lean.ad > lean.ap ? "ad" : "ap") : null;
  return routes.flatMap((r) => {
    const l = lineups.find((x) => x.id === r.lineupId);
    if (!l) return [];
    const ids = unique(l.units.map((u) => u.unitId));
    const want = 3 ** (stopStarOf(l, season) - 1);
    const kind = damageOf(l, db);
    return [{
      lineupId: l.id, score: r.score, reasons: r.reasons, checks: openingChecks(l, h, db),
      have: ids.filter((id) => owned.has(id)).length, total: ids.length,
      carries: l.units.filter((u) => u.carry).map((u) => ({ unitId: u.unitId, have: owned.get(u.unitId) ?? 0, want })),
      damage: kind && { kind, agrees: way === null ? null : way === kind },
    }];
  });
}

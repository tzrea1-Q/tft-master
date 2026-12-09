// How much each lineup is worth heading for, early on (issue 24). Two kinds,
// two ways of telling:
// - going for three stars at a low level ("reroll", 赌狗) is decided early, by
//   the opening: copies of its carries and the units its guide opens with;
// - levelling for a strong carry ("fast", 过渡) is not decided until the big
//   roll: early on it is a direction, told by the items and augments.
// A score is not a verdict: the player sees them all, picks and locks.

import type { EngineDb } from "./db.ts";
import { augmentKinds, damageOf, sumLean } from "./kinds.ts";
import type { AugmentKind, EngineLineup, Grade } from "./lineups.ts";
import type { BenchUnit, Piece } from "../state/index.ts";
import { stageOf, type EngineSeason } from "./season.ts";
import { ownedCopies } from "./shop.ts";

export type RouteKind = "reroll" | "fast";

export interface Recommendation {
  lineupId: string;
  kind: RouteKind;
  /** 0–100. */
  score: number;
  /** What points to it, the most telling first. */
  reasons: string[];
}

/** Which way the items point: attack damage or ability power, and how many of each. */
export interface Direction {
  kind: "ad" | "ap" | null;
  ad: number;
  ap: number;
}

export interface Recommendations {
  /** Best first. */
  routes: Recommendation[];
  direction: Direction;
}

/** What the player has to go by. */
export interface Hand {
  label: string | null;
  board: readonly Piece[];
  bench: readonly BenchUnit[];
  /** Items not worn, when they can be seen. */
  held?: readonly string[];
  /** Augments the player said they took. */
  augments: readonly string[];
}

const GRADE: Record<Grade, number> = { S: 0.06, A: 0.04, B: 0, C: -0.04, D: -0.06 };
/** How much of the score is the board itself, by stage: early on the opening tells more, later what is built. */
const BOARD = [0.15, 0.15, 0.2, 0.35, 0.8];
/** One-star copies that leave no doubt: a two-star and a pair. */
const SURE_COPIES = 5;
/** Copies of a carry it takes by stage 4 to still go for three stars. */
const LATE_COPIES = 4;
/** What a fast lineup's carry in hand adds from stage 4. */
const LATE_CARRY = 0.2;
/** A fast lineup's carry costs 4 or more; two-star of it early is plenty. */
const SURE_CARRY = 3;
/** Different units of a trait that make it an opening for it. */
const SURE_TRAIT = 3;
/** Items it takes to call a direction. */
const SURE_ITEMS = 3;
/** Taking the augment a lineup is made around all but decides it. */
const COMMITTED = 0.85;

const unique = <T>(xs: readonly T[]) => [...new Set(xs)];
const clamp = (x: number) => Math.max(0, Math.min(1, x));

export function recommend(o: Hand, lineups: readonly EngineLineup[], season: EngineSeason, db: EngineDb): Recommendations {
  const stage = Math.min(stageOf(o.label) ?? 1, BOARD.length - 1);
  const owned = ownedCopies(o.board, o.bench);
  const items = [...o.board.flatMap((u) => u.items), ...(o.held ?? [])];
  const lean = sumLean(db, items);
  const total = lean.ad + lean.ap;
  const direction: Direction = {
    kind: total >= 1 && Math.abs(lean.ad - lean.ap) >= 1 ? (lean.ad > lean.ap ? "ad" : "ap") : null,
    ad: Math.round(lean.ad),
    ap: Math.round(lean.ap),
  };
  const taken = new Set(o.augments);
  const takenKinds = new Set(o.augments.flatMap((id) => {
    const a = db.augments?.find((x) => x.id === id);
    return a ? augmentKinds(a) : [];
  }));

  const unitName = (id: string) => db.units.find((u) => u.id === id)?.name ?? id;
  const itemName = (id: string) => db.items.find((i) => i.id === id)?.name ?? id;
  const augmentName = (id: string) => db.augments?.find((a) => a.id === id)?.name ?? id;
  const copies = (id: string) => owned.get(id) ?? 0;
  const held = (n: number) => (n >= 3 ? "2星" : "对子");

  // A unit in every lineup points to none.
  const uses = new Map<string, number>();
  for (const l of lineups) {
    for (const id of unique([...l.units.map((u) => u.unitId), ...(l.boards?.early ?? []), ...(l.boards?.middle ?? [])])) {
      uses.set(id, (uses.get(id) ?? 0) + 1);
    }
  }
  const weigh = (ids: readonly string[]) => ids.reduce((s, id) => s + Math.log(1 + lineups.length / (uses.get(id) ?? 1)), 0);
  const share = (ids: readonly string[]) => (ids.length ? weigh(ids.filter((id) => owned.has(id))) / weigh(ids) : 0);
  const nowOf = (l: EngineLineup) => unique((stage >= 3 && l.boards?.middle.length ? l.boards.middle : l.boards?.early) ?? []);
  const boardFit = (l: EngineLineup) => {
    const now = nowOf(l);
    const final = unique(l.units.map((u) => u.unitId));
    return now.length && stage <= 2 ? share(now) : stage === 3 && now.length ? (share(now) + share(final)) / 2 : share(final);
  };
  /** The last word when nothing else is said: how much of what it fields by now is there. */
  const boardReason = (l: EngineLineup) => {
    const ids = stage <= 3 && nowOf(l).length ? nowOf(l) : unique(l.units.map((u) => u.unitId));
    const n = ids.filter((id) => owned.has(id)).length;
    return n ? [`${stage <= 3 && nowOf(l).length ? "前期" : ""}阵容有 ${n}/${ids.length}`] : [];
  };

  const augmentFit = (l: EngineLineup): { fit: number; reasons: string[]; committed: boolean } => {
    const made = (l.needsAugment ?? []).filter((id) => taken.has(id));
    if (made.length) return { fit: 1, reasons: [`拿了「${augmentName(made[0]!)}」`], committed: true };
    const named = (l.enter?.augments ?? []).filter((id) => taken.has(id));
    if (named.length) return { fit: 1, reasons: [`拿了「${augmentName(named[0]!)}」`], committed: false };
    const kinds = (l.enter?.augmentKinds ?? []).filter((k) => takenKinds.has(k));
    if (kinds.length) return { fit: 1, reasons: [`拿了${KIND_NAMES[kinds[0]!]}海克斯`], committed: false };
    const liked = (l.augments?.recommended ?? []).filter((id) => taken.has(id));
    if (liked.length) return { fit: 0.5, reasons: [`拿了「${augmentName(liked[0]!)}」`], committed: false };
    return { fit: 0, reasons: [], committed: false };
  };

  const itemFit = (l: EngineLineup): { fit: number; reasons: string[] } => {
    const named = (l.enter?.items ?? []).filter((id) => items.includes(id));
    const kind = (l.enter?.itemKinds ?? []).find((k) => k !== "tank" && direction.kind === k);
    const dmg = damageOf(l, db);
    // Without a word on it in the guide, what the carries wear says the same.
    const agree = dmg && total > 0 ? (lean[dmg] / total) * Math.min(1, total / SURE_ITEMS) : 0;
    const fit = Math.max(named.length ? 1 : 0, kind ? Math.min(1, total / SURE_ITEMS) : 0, agree);
    const reasons = [
      ...(named.length ? [`有${unique(named).map(itemName).join("、")}`] : []),
      ...(fit > 0 && dmg && direction.kind === dmg ? [`${direction[dmg]} 件${dmg === "ad" ? "物理" : "法系"}装`] : []),
    ];
    return { fit, reasons };
  };

  /** Different units held of the traits its guide opens with: three is plenty. */
  const traitFit = (l: EngineLineup): { fit: number; reasons: string[] } => {
    const counts = (l.enter?.traits ?? []).map((t) => ({
      t, n: [...owned.keys()].filter((id) => db.units.find((u) => u.id === id)?.traitIds.includes(t)).length,
    })).sort((a, b) => b.n - a.n);
    const best = counts[0];
    if (!best || best.n < 2) return { fit: 0, reasons: [] };
    return { fit: clamp(best.n / SURE_TRAIT), reasons: [`${best.n} 个${db.traits.find((x) => x.id === best.t)?.name ?? best.t}`] };
  };

  const routes = lineups.map((l): Recommendation => {
    const reroll = !!l.tempo && !!season.strategy.tempos[l.tempo].slow;
    const aug = augmentFit(l);
    const its = itemFit(l);
    const tr = traitFit(l);
    const wb = BOARD[stage]!;
    let signals: number;
    let unitReasons: string[];
    let lateWithout = false;
    let late = 0;
    if (reroll) {
      // The units it goes for three stars of, and those its guide opens with.
      const keys = unique([
        ...l.units.filter((u) => u.carry && u.star === 3).map((u) => u.unitId),
        ...(l.enter?.units ?? []),
      ]);
      const values = keys.map((id) => clamp(copies(id) / SURE_COPIES)).sort((a, b) => b - a);
      const carries = Math.max(0, ...l.units.filter((u) => u.carry && u.star === 3).map((u) => copies(u.unitId)));
      // The later it gets, the more of its carries it takes still to go for them (S15: early wrong picks were mostly these).
      lateWithout = stage >= 3 && carries < (stage >= 4 ? LATE_COPIES : 2);
      // Many of its traits is a way in too, if a lesser one: what it goes for three stars of is the point.
      const units = Math.max(values.length ? (values[0]! + (values[1] ?? values[0]!)) / 2 : 0, 0.35 * tr.fit);
      unitReasons = [
        ...keys.filter((id) => copies(id) >= 2).sort((a, b) => copies(b) - copies(a)).map((id) => `${unitName(id)}${held(copies(id))}`),
        ...tr.reasons,
      ];
      signals = 0.6 * units + 0.15 * its.fit + 0.25 * aug.fit;
    } else {
      const carry = Math.max(0, ...l.units.filter((u) => u.carry).map((u) => clamp(copies(u.unitId) / SURE_CARRY)));
      const opening = (l.enter?.units ?? []).filter((id) => copies(id) >= 2);
      unitReasons = [
        ...l.units.filter((u) => u.carry && copies(u.unitId) >= 2).map((u) => `${unitName(u.unitId)}${held(copies(u.unitId))}`),
        ...opening.map((id) => `${unitName(id)}${held(copies(id))}`),
        ...tr.reasons,
      ];
      signals = 0.4 * its.fit + 0.3 * aug.fit + 0.15 * carry + 0.15 * Math.max(opening.length ? 1 : 0, tr.fit);
      // By the big roll a carry in hand is what decides it.
      late = stage >= 4 ? LATE_CARRY * carry : 0;
    }
    let score = (1 - wb) * signals + wb * boardFit(l) + late + GRADE[l.grade ?? "B"];
    if (lateWithout) score /= 2;
    if (aug.committed) score = Math.max(score, COMMITTED);
    // Items alone are no way into going for three stars.
    const opened = !reroll || aug.reasons.length + unitReasons.length > 0;
    return {
      lineupId: l.id,
      kind: reroll ? "reroll" : "fast",
      score: Math.round(100 * clamp(score)),
      reasons: opened ? unique([...aug.reasons, ...unitReasons, ...its.reasons, ...boardReason(l)]).slice(0, 3) : [],
    };
  }).sort((a, b) => b.score - a.score || (a.lineupId < b.lineupId ? 1 : -1));

  return { routes, direction };
}

const KIND_NAMES: Record<AugmentKind, string> = { economy: "经济", artifact: "神器", emblem: "转职", hero: "专属" };

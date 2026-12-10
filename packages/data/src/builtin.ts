// The built-in library (issue 28, S34): the official lineups as the base, with
// the ranked statistics filling in their strength, flex places, carry items and
// augments; lineups the statistics show many games of but the official ones
// lack are added from the statistics alone. Lineups written before the patch,
// or before its latest hotfix, are marked to be checked again.

import type { Grade } from "@tft-master/core";
import { createHash } from "node:crypto";
import { inferTempo, provenanceOf, type GuideSource, type Lineup, type LineupUnit } from "./lineups.ts";
import type { GameDatabase } from "./model.ts";
import type { Build, Freshness, StatsLineup } from "./stats.ts";

/** A statistics lineup is the official one if they share this much of their units, and its carry. */
const SAME = 0.6;
/** Fewer games than this say nothing of strength. */
const MIN_GAMES = 1000;
/** Games a lineup the official ones lack needs to be added, and how many such at most. */
const EXTRA_GAMES = 2000;
const MAX_EXTRA = 12;
/** How far a few games are pulled to the average (in games). */
const SHRINK = 1000;

const num = (v: string | undefined) => (v === undefined || v === "" ? undefined : Number(v));

/** "2026-12-02 15:33:11", China time, as epoch ms; NaN if it is not one. */
const chinaTime = (text: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?/.exec(text);
  return m ? Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!, +(m[4] ?? 0) - 8, +(m[5] ?? 0), +(m[6] ?? 0)) : NaN;
};

const overlap = (a: readonly string[], b: readonly string[]) => {
  const x = new Set(a);
  const y = new Set(b);
  const both = [...x].filter((id) => y.has(id)).length;
  return both / new Set([...x, ...y]).size;
};

interface Read {
  stats: StatsLineup;
  units: string[];
  carries: string[];
  games: number;
}

/** Why a lineup is to be checked again: written before the patch, or before its latest hotfix. */
export function staleness(publishedAt: string, builds: readonly Build[]): string | undefined {
  const at = chinaTime(publishedAt);
  const [latest] = builds;
  if (!latest || Number.isNaN(at)) return undefined;
  const patch = latest.id.split(".").slice(0, 2).join(".");
  const first = builds.filter((b) => b.id.startsWith(`${patch}.`)).at(-1)!;
  if (at < first.start) return `发布于 ${patch} 上线前`;
  if (at < latest.start) return `发布于 ${patch} 最近一次热补前`;
  return undefined;
}

/** S–D by the share of top-4 finishes, pulled to the average when there are few games, among lineups of one tempo. */
function grades(lineups: readonly Lineup[]): Map<string, Grade> {
  const out = new Map<string, Grade>();
  const rated = lineups.filter((l) => (l.statistics?.games ?? 0) >= MIN_GAMES && l.statistics?.top4 !== undefined);
  for (const tempo of new Set(rated.map((l) => l.tempo))) {
    const group = rated.filter((l) => l.tempo === tempo);
    const games = group.reduce((n, l) => n + l.statistics!.games!, 0);
    const mean = group.reduce((n, l) => n + l.statistics!.top4! * l.statistics!.games!, 0) / games;
    const score = (l: Lineup) => (l.statistics!.top4! * l.statistics!.games! + mean * SHRINK) / (l.statistics!.games! + SHRINK);
    const ranked = [...group].sort((a, b) => score(b) - score(a));
    ranked.forEach((l, i) => {
      const at = (i + 0.5) / ranked.length;
      out.set(l.id, at < 0.2 ? "S" : at < 0.5 ? "A" : at < 0.8 ? "B" : "C");
    });
  }
  return out;
}

/** A stable id of digits for a lineup the statistics alone have. */
const idOf = (units: readonly string[]) => `8${String(parseInt(createHash("sha256").update([...units].sort().join(",")).digest("hex").slice(0, 10), 16)).slice(0, 10).padStart(10, "0")}`;

export function enrichBuiltin(official: readonly Lineup[], fresh: Freshness | null, db: GameDatabase): Lineup[] {
  if (!fresh) return [...official];
  const byChess = new Map(db.units.map((u) => [u.chessId, u.id]));
  const items = new Set(db.items.map((i) => i.id));
  const augments = new Set(db.augments.map((a) => a.id));
  const traitName = new Map(db.traits.map((t) => [t.tencentId, t.name]));
  const cost = (id: string) => db.units.find((u) => u.id === id)?.cost ?? 0;
  const name = (id: string) => db.units.find((u) => u.id === id)?.name ?? id;
  const unitsOf = (ids: readonly string[] = []) => ids.map((c) => byChess.get(c));

  const source: GuideSource | null = fresh.stats && { kind: "stats", title: `掌盟对局统计（${fresh.stats.tier}）`, fetchedAt: fresh.stats.date };
  const read: Read[] = (fresh.stats?.lineups ?? []).flatMap((stats) => {
    const units = unitsOf(stats.lineup);
    if (!units.length || units.some((u) => !u)) return [];
    const carries = unitsOf([stats.main_c_chess ?? "", ...(stats.assist_chess ?? []), stats.second_assist_chess ?? ""]).filter((u): u is string => !!u);
    return [{ stats, units: units as string[], carries: [...new Set(carries)], games: num(stats.use_num) ?? 0 }];
  });
  const statisticsOf = (r: Read) => ({
    ...(num(r.stats.avg_rank) !== undefined && { avgPlace: num(r.stats.avg_rank)! }),
    ...(num(r.stats.top_4_rate) !== undefined && { top4: num(r.stats.top_4_rate)! }),
    ...(num(r.stats.top_1_rate) !== undefined && { win: num(r.stats.top_1_rate)! }),
    ...(num(r.stats.use_rate) !== undefined && { pickRate: num(r.stats.use_rate)! }),
    games: r.games, date: fresh.stats!.date, tier: fresh.stats!.tier,
  });
  const gearOf = (r: Read) => [
    [r.stats.main_c_chess, r.stats.main_c_chess_equip],
    [r.stats.assist_chess?.[0], r.stats.assist_chess_equip],
    [r.stats.second_assist_chess, r.stats.second_assist_chess_equip],
  ].flatMap(([chess, equip]) => {
    const unitId = byChess.get(chess as string ?? "");
    const set = ((equip ?? []) as string[]).filter((id) => items.has(id));
    return unitId && set.length ? [{ unitId, sets: [set], artifacts: [], radiants: [], emblems: [] }] : [];
  });
  const augmentsOf = (r: Read) => (r.stats.rune_id_group ?? []).filter((id) => augments.has(id));

  const used = new Set<Read>();
  const lineups = official.map((l): Lineup => {
    const ids = l.units.map((u) => u.unitId);
    const carry = l.units.find((u) => u.carry)?.unitId;
    const match = read
      .filter((r) => overlap(ids, r.units) >= SAME && (!carry || r.carries.includes(carry)))
      .sort((a, b) => overlap(ids, b.units) - overlap(ids, a.units) || b.games - a.games)[0];
    const stale = staleness(l.updatedAt, fresh.builds);
    if (!match || !source) return stale ? { ...l, stale } : l;
    used.add(match);
    const flex = new Set(unitsOf(match.stats.free_chess));
    const out: Lineup = {
      ...l,
      sources: [...l.sources, source],
      units: l.units.map((u): LineupUnit => (flex.has(u.unitId) && !u.carry ? { ...u, flex: true } : u)),
      statistics: statisticsOf(match),
      ...(stale && { stale }),
    };
    const s = { confidence: "official" as const, source: out.sources.length - 1 };
    out.provenance = { ...l.provenance, strength: s };
    if (!l.gear.length && gearOf(match).length) {
      out.gear = gearOf(match);
      out.provenance.gear = s;
    }
    if (!l.augments.recommended.length && augmentsOf(match).length) {
      out.augments = { ...l.augments, recommended: augmentsOf(match) };
      out.provenance.augments = l.provenance.augments ?? s;
    }
    return out;
  });

  // Lineups the official ones lack, the most played of each carry first.
  const extra: Lineup[] = [];
  for (const r of read.filter((x) => !used.has(x) && x.games >= EXTRA_GAMES).sort((a, b) => b.games - a.games)) {
    if (extra.length >= MAX_EXTRA || !source) break;
    const [carry] = r.carries;
    if (!carry) continue;
    const near = (units: readonly string[]) => overlap(units, r.units) >= SAME;
    if (lineups.some((l) => near(l.units.map((u) => u.unitId))) || extra.some((l) => near(l.units.map((u) => u.unitId)))) continue;
    const level = num(r.stats.num) ?? 8;
    // A cheap carry at a low level is played for three stars.
    const reroll = cost(carry) <= 3 && level <= 7;
    const flex = new Set(unitsOf(r.stats.free_chess));
    const units = r.units.map((unitId): LineupUnit => ({
      unitId, star: unitId === carry && reroll ? 3 : 2, items: [], carry: r.carries.includes(unitId), ...(flex.has(unitId) && { flex: true }),
    }));
    const trait = r.stats.main_trait_list?.[0];
    const lineup: Lineup = {
      id: idOf(r.units),
      name: `${trait ? `${traitName.get(trait.trait_id) ?? ""} · ` : ""}${name(carry)}（统计）`,
      quality: "", author: "", updatedAt: "", sources: [source], provenance: {},
      units, boards: { early: [], middle: [] }, start: [], codes: {},
      augments: { recommended: augmentsOf(r), alternatives: [] },
      tempo: inferTempo(units, db),
      enter: { units: [], traits: [], items: [], itemKinds: [], augments: [], augmentKinds: [] },
      needsAugment: [], components: [], notes: {}, gear: gearOf(r),
      statistics: statisticsOf(r),
    };
    lineup.provenance = provenanceOf(lineup, "official", {}, false);
    extra.push(lineup);
  }

  const all = [...lineups, ...extra];
  const graded = grades(all);
  return all.map((l) => {
    const grade = graded.get(l.id);
    if (!grade || l.grade) return l;
    return { ...l, grade };
  });
}


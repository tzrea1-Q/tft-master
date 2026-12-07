// Which lineups do well (issues 20, 23): Tencent's daily statistics of ranked games
// in China. They count boards that were finished, so a lineup that is rarely
// completed looks better than it is; only lineups played the same way are compared.

import type { Strength } from "@tft-master/core";
import { mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Lineup } from "./lineups.ts";
import type { GameDatabase } from "./model.ts";
import { DataFormatError, object } from "./tencent.ts";

const ENDPOINT = "https://mlol.qt.qq.com/go/exploit/proxy";
/** Ranked games of season 19, of every tier: the higher ones have too few yet. */
const REQUEST = {
  req_alias: "tft_lineup_group_list",
  version_id: "dgroup_v5",
  req_params: { queue_id: "1100", tier_part: "255", time_type: "d_grouping_v5", is_return_source: "0" },
};

export interface CompStat {
  unitIds: string[];
  carryId: string;
  avgRank: number;
  games: number;
}

export interface CompStats {
  /** E.g. "2026-12-07". */
  date: string;
  comps: CompStat[];
}

/** Throws unless the numbers make sense and are about this season's units. */
export function parseCompStats(raw: unknown, db: GameDatabase): CompStats {
  const data = object(object(raw, "Statistics").data, "data");
  const date = /^(\d{4})(\d\d)(\d\d)$/.exec(String(data.dtstatdate));
  if (!date || !Array.isArray(data.main_traits_data)) throw new DataFormatError("Statistics: unexpected format");
  const byChessId = new Map(db.units.map((u) => [u.chessId, u.id]));
  const comps: CompStat[] = [];
  let total = 0;
  for (const group of data.main_traits_data as unknown[]) {
    const { list } = object(object(group, "group").info, "info");
    for (const value of Array.isArray(list) ? (list as unknown[]) : []) {
      total++;
      const row = object(value, "comp");
      const unitIds = (Array.isArray(row.lineup) ? row.lineup : []).map((id) => byChessId.get(String(id)));
      const carryId = byChessId.get(String(row.main_c_chess));
      const [avgRank, games, top1, top4] = [row.avg_rank, row.use_num, row.top_1_rate, row.top_4_rate].map(Number) as [number, number, number, number];
      if (!carryId || !unitIds.length || !unitIds.every((id) => id !== undefined)) continue;
      if (!(avgRank >= 1 && avgRank <= 8 && games > 0 && top1 <= top4)) continue;
      comps.push({ unitIds, carryId, avgRank, games });
    }
  }
  if (comps.length < total * 0.9 || !comps.length) throw new DataFormatError("Statistics: not of this season, or inconsistent");
  return { date: `${date[1]}-${date[2]}-${date[3]}`, comps };
}

const DAY = /^\d{4}-\d\d-\d\d\.json$/;
const FRESH_MS = 12 * 3600_000;
const KEEP = 30;

/**
 * Today's statistics, or the last there were. Kept by day under the cache
 * directory, because the source only has the latest.
 */
export async function loadCompStats(opts: {
  cacheDir: string;
  db: GameDatabase;
  fetch?: typeof fetch;
  now?: number;
}): Promise<CompStats | null> {
  const dir = join(opts.cacheDir, opts.db.version.season, "strength");
  const checked = join(dir, "checked");
  const days = (await readdir(dir).catch(() => [])).filter((f) => DAY.test(f)).sort();
  const kept = async () => {
    const last = days.at(-1);
    return last ? (JSON.parse(await readFile(join(dir, last), "utf8")) as CompStats) : null;
  };
  const now = opts.now ?? Date.now();
  if (days.length && now - Number(await readFile(checked, "utf8").catch(() => 0)) < FRESH_MS) return kept().catch(() => null);
  try {
    const response = await (opts.fetch ?? fetch)(ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json", Referer: "https://lol.qq.com/", Origin: "https://lol.qq.com" },
      body: JSON.stringify(REQUEST),
      signal: AbortSignal.timeout(20_000),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const stats = parseCompStats(await response.json(), opts.db);
    await mkdir(dir, { recursive: true });
    const file = join(dir, `${stats.date}.json`);
    await writeFile(`${file}.tmp`, JSON.stringify(stats));
    await rename(`${file}.tmp`, file);
    await writeFile(checked, String(now));
    await Promise.all(days.slice(0, -KEEP).map((f) => rm(join(dir, f), { force: true })));
    return stats;
  } catch {
    return kept().catch(() => null);
  }
}

/** Share of a comp's units that must be in the lineup. */
const SAME_FROM = 0.6;
/** Games to say anything. */
const ENOUGH_GAMES = 1000;
/** Games by which an average counts as much as that of all lineups. */
const PRIOR_GAMES = 3000;

/** Grades the lineups, within each tempo: the best third are strong, the worst third weak. */
export function gradeLineups<L extends Lineup>(lineups: readonly L[], stats: CompStats | null): L[] {
  if (!stats) return [...lineups];
  const all = mean(stats.comps);
  const scored = lineups.map((lineup) => {
    const ids = new Set(lineup.units.map((u) => u.unitId));
    const carries = new Set(lineup.units.filter((u) => u.carry).map((u) => u.unitId));
    const same = stats.comps.filter((c) => carries.has(c.carryId) && c.unitIds.filter((id) => ids.has(id)).length >= c.unitIds.length * SAME_FROM);
    const games = same.reduce((n, c) => n + c.games, 0);
    const avgRank = games ? mean(same) : 0;
    return { lineup, games, avgRank, score: (avgRank * games + all * PRIOR_GAMES) / (games + PRIOR_GAMES) };
  });
  return scored.map(({ lineup, games, avgRank, score }) => {
    if (games < ENOUGH_GAMES) return { ...lineup, strength: null };
    const peers = scored.filter((s) => s.lineup.tempo === lineup.tempo && s.games >= ENOUGH_GAMES);
    const better = peers.filter((s) => s.score < score).length / peers.length;
    const grade: Strength["grade"] = peers.length < 3 ? "even" : better < 1 / 3 ? "strong" : better < 2 / 3 ? "even" : "weak";
    return { ...lineup, strength: { grade, avgRank: Math.round(avgRank * 100) / 100, games, date: stats.date } };
  });
}

function mean(comps: readonly CompStat[]): number {
  const games = comps.reduce((n, c) => n + c.games, 0);
  return comps.reduce((sum, c) => sum + c.avgRank * c.games, 0) / games;
}

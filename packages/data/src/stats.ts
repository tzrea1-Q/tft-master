// Statistics of ranked games for the built-in library (issue 28, S34): 掌盟's
// daily lineup table (`tft_lineup_group_list`, research/20) and the game's
// recent builds (`tft_recent_versions`), fetched on the user's machine, cached
// by day, and the last good copy used offline. Undocumented endpoints: when they
// fail the built-in library is the official lineups alone.

import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

const PROXY = "https://mlol.qt.qq.com/go/exploit/proxy";
/** S19 ranked. */
const QUEUE = "1100";
/** 黄金+铂金+翡翠: what 掌盟's own page shows. Above diamond is still last season's (research/20). */
export const STATS_TIER = { part: "2", name: "黄金到翡翠" } as const;
const DAY = 24 * 60 * 60 * 1000;

/** One lineup of the table, as given (strings for numbers). */
export interface StatsLineup {
  lineup: string[];
  core_chess?: string[];
  free_chess?: string[];
  main_c_chess?: string;
  main_c_chess_equip?: string[];
  assist_chess?: string[];
  assist_chess_equip?: string[];
  second_assist_chess?: string;
  second_assist_chess_equip?: string[];
  rune_id_group?: string[];
  main_trait_list?: { trait_id: string; chess_num: string }[];
  avg_rank?: string;
  top_1_rate?: string;
  top_4_rate?: string;
  use_num?: string;
  use_rate?: string;
  num?: string;
}

export interface StatsTable {
  /** The day the numbers are of, e.g. "20261210". */
  date: string;
  tier: string;
  lineups: StatsLineup[];
}

/** A build of the game and when it was live, e.g. "19.1.6105414" from 2026-12-10 02:00 (China time). */
export interface Build {
  id: string;
  /** Epoch ms. */
  start: number;
}

async function atomicWrite(path: string, text: string): Promise<void> {
  const temp = `${path}.${randomUUID()}.tmp`;
  try {
    await writeFile(temp, text, { flag: "wx" });
    await rename(temp, path);
  } finally {
    await rm(temp, { force: true });
  }
}

async function ask(fetcher: typeof fetch, alias: string, versionId: string, params: Record<string, string>, timeoutMs: number): Promise<unknown> {
  const response = await fetcher(PROXY, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ req_alias: alias, version_id: versionId, req_params: params }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status} for ${alias}`);
  const body = await response.json() as { result?: unknown; err_msg?: unknown; data?: unknown };
  if (body.result !== 0) throw new Error(`${alias}: ${String(body.err_msg ?? body.result)}`);
  return body.data;
}

/** The table as given, flattened to its lineups; throws if it is not one. */
export function parseStats(data: unknown, tier: string = STATS_TIER.name): StatsTable {
  const d = data as { dtstatdate?: unknown; main_traits_data?: unknown } | null;
  if (!d || typeof d.dtstatdate !== "string" || !Array.isArray(d.main_traits_data)) throw new Error("Not a lineup table");
  const lineups = (d.main_traits_data as { info?: { list?: unknown } }[])
    .flatMap((g) => (Array.isArray(g?.info?.list) ? g.info.list as StatsLineup[] : []))
    .filter((l) => Array.isArray(l?.lineup) && l.lineup.every((c) => typeof c === "string"));
  return { date: d.dtstatdate, tier, lineups };
}

export function parseBuilds(data: unknown): Build[] {
  const list = (data as { list?: unknown } | null)?.list;
  if (!Array.isArray(list)) throw new Error("Not a list of builds");
  return (list as { version_id?: unknown; start_time?: unknown }[]).flatMap((b) => {
    const m = typeof b.start_time === "string" ? /^(\d{4})(\d{2})(\d{2})(\d{2})$/.exec(b.start_time) : null;
    if (typeof b.version_id !== "string" || !m) return [];
    // China time, without daylight saving.
    return [{ id: b.version_id, start: Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!, +m[4]! - 8) }];
  }).sort((a, b) => b.start - a.start);
}

export interface Freshness {
  stats: StatsTable | null;
  builds: Build[];
  /** Where each came from, or why it is missing. */
  notes: string[];
}

/**
 * The statistics and the builds: fetched if what is cached is a day old or
 * more, else the cache; the cache too when fetching fails.
 */
export async function syncStats(opts: { cacheDir: string; season: string; fetch?: typeof fetch; now?: number; timeoutMs?: number }): Promise<Freshness> {
  const fetcher = opts.fetch ?? fetch;
  const now = opts.now ?? Date.now();
  const timeoutMs = opts.timeoutMs ?? 20_000;
  const dir = join(opts.cacheDir, "stats", opts.season.replace(/[^\w.-]/g, "_"));
  await mkdir(dir, { recursive: true });
  const notes: string[] = [];

  async function cached<T>(file: string, parse: (data: unknown) => T, fresh: () => Promise<unknown>): Promise<T | null> {
    const path = join(dir, file);
    let kept: { at: number; data: unknown } | null = null;
    try {
      kept = JSON.parse(await readFile(path, "utf8")) as { at: number; data: unknown };
    } catch { /* none yet */ }
    if (kept && now - kept.at < DAY) {
      try {
        return parse(kept.data);
      } catch { /* refetch */ }
    }
    try {
      const data = await fresh();
      const parsed = parse(data);
      await atomicWrite(path, JSON.stringify({ at: now, data }));
      return parsed;
    } catch (error) {
      notes.push(`${file}: ${String(error)}`);
      if (!kept) return null;
      try {
        notes.push(`${file}: using the copy of ${new Date(kept.at).toISOString()}`);
        return parse(kept.data);
      } catch {
        return null;
      }
    }
  }

  const [stats, builds] = await Promise.all([
    cached("lineups.json", (d) => parseStats(d), () => ask(fetcher, "tft_lineup_group_list", "dgroup_v5", {
      queue_id: QUEUE, tier_part: STATS_TIER.part, time_type: "d_grouping_v5", is_return_source: "0",
    }, timeoutMs)),
    cached("builds.json", parseBuilds, () => ask(fetcher, "tft_recent_versions", "v1", { env: "0" }, timeoutMs)),
  ]);
  return { stats, builds: builds ?? [], notes };
}

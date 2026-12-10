import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { enrichBuiltin, staleness } from "./builtin.ts";
import { parseBuilds, parseStats, syncStats, type Freshness, type StatsLineup } from "./stats.ts";
import { parseLineups, type GameDatabase } from "./index.ts";

const unit = (n: number, cost: number) => ({ id: `DA_U${n}`, chessId: String(100 + n), name: `弈子${n}`, cost, inShop: true, traitIds: [] });
const db = {
  version: { version: "1.0", season: "2099.S99", time: "" },
  units: Array.from({ length: 12 }, (_, i) => unit(i + 1, i < 6 ? 2 : 4)),
  traits: [{ id: "DA_Band", tencentId: "77", name: "乐队" }],
  items: [{ id: "DA_Rod", name: "大棒" }, { id: "DA_Tear", name: "眼泪" }],
  augments: [{ id: "DA_Solo", name: "独奏" }],
} as unknown as GameDatabase;

const chess = (...n: number[]) => n.map((x) => String(100 + x));
const row = (units: number[], more: Partial<StatsLineup> = {}): StatsLineup => ({
  lineup: chess(...units), main_c_chess: chess(units[0]!)[0]!, main_c_chess_equip: ["DA_Rod", "DA_Unknown", "DA_Tear"],
  free_chess: chess(units.at(-1)!), rune_id_group: ["DA_Solo", "DA_Gone"], main_trait_list: [{ trait_id: "77", chess_num: "6" }],
  avg_rank: "3.9", top_4_rate: "0.6", top_1_rate: "0.2", use_num: "5000", use_rate: "0.01", num: "8", ...more,
});
const table = (lineups: StatsLineup[]) => ({ dtstatdate: "20261210", main_traits_data: [{ info: { list: lineups } }, { info: {} }] });
const official = parseLineups(JSON.stringify({ lineup_list: [
  { id: 1, update_time: "2026-12-02 15:00:00", detail: JSON.stringify({ line_name: "官方甲", hero_location: [7, 8, 9, 10, 11].map((n, i) => ({ chess_type: "hero", hero_id: `DA_U${n}`, is_carry_hero: i === 0 })) }) },
  { id: 2, update_time: "2026-12-05 12:00:00", detail: JSON.stringify({ line_name: "官方乙", hero_location: [1, 2, 3].map((n, i) => ({ chess_type: "hero", hero_id: `DA_U${n}`, is_carry_hero: i === 0 })) }) },
] }), db);
// 19.1 went live on Dec 3 at 04:00 and was hotfixed on Dec 10 at 02:00 (China time).
const builds = parseBuilds({ list: [
  { version_id: "19.1.2", start_time: "2026121002" }, { version_id: "19.1.1", start_time: "2026120304" }, { version_id: "18.7.9", start_time: "2026111004" },
] });
const fresh = (lineups: StatsLineup[]): Freshness => ({ stats: parseStats(table(lineups)), builds, notes: [] });

describe("staleness", () => {
  it("tells what was written before the patch or its last hotfix", () => {
    expect(builds.map((b) => b.id)).toEqual(["19.1.2", "19.1.1", "18.7.9"]);
    expect(staleness("2026-12-02 23:00:00", builds)).toBe("发布于 19.1 上线前");
    expect(staleness("2026-12-05 12:00:00", builds)).toBe("发布于 19.1 最近一次热补前");
    expect(staleness("2026-12-10 03:00:00", builds)).toBeUndefined();
    expect(staleness("", builds)).toBeUndefined();
    expect(staleness("2026-12-02", [])).toBeUndefined();
  });
});

describe("enrichBuiltin", () => {
  it("is the official lineups as they are without statistics", () => {
    expect(enrichBuiltin(official, null, db)).toEqual(official);
  });

  it("gives an official lineup the numbers, flex places, items and augments of its statistics", () => {
    const [a] = enrichBuiltin(official, fresh([row([7, 8, 9, 10, 12])]), db);
    expect(a).toMatchObject({
      stale: "发布于 19.1 上线前",
      statistics: { avgPlace: 3.9, top4: 0.6, win: 0.2, pickRate: 0.01, games: 5000, date: "20261210", tier: "黄金到翡翠" },
      gear: [{ unitId: "DA_U7", sets: [["DA_Rod", "DA_Tear"]] }],
      augments: { recommended: ["DA_Solo"] },
      sources: [{ kind: "official" }, { kind: "stats", title: "掌盟对局统计（黄金到翡翠）", fetchedAt: "20261210" }],
      provenance: { strength: { confidence: "official", source: 1 }, gear: { confidence: "official", source: 1 } },
    });
    // A flex place of the statistics that is in the official board.
    expect(enrichBuiltin(official, fresh([row([7, 8, 9, 10, 11])]), db)[0]!.units.find((u) => u.unitId === "DA_U11")?.flex).toBe(true);
  });

  it("matches only a lineup with the same carry and most of the units", () => {
    const [a] = enrichBuiltin(official, fresh([row([8, 9, 10, 11, 12, 7])]), db);
    expect(a?.statistics).toBeUndefined();
  });

  it("adds a much-played lineup the official ones lack, once per family", () => {
    const out = enrichBuiltin(official, fresh([
      row([4, 5, 6, 12], { num: "7" }), row([4, 5, 6, 12, 1], { use_num: "3000" }), row([10, 11, 12], { use_num: "100" }),
    ]), db);
    expect(out).toHaveLength(3);
    expect(out[2]).toMatchObject({
      name: "乐队 · 弈子4（统计）", tempo: "reroll6", statistics: { games: 5000 },
      units: [{ unitId: "DA_U4", star: 3, carry: true }, { unitId: "DA_U5", star: 2 }, { unitId: "DA_U6" }, { unitId: "DA_U12", flex: true }],
      provenance: { board: { confidence: "official", source: 0 }, tempo: { confidence: "inferred" } },
    });
    expect(out[2]!.id).toMatch(/^8\d{10}$/);
    expect(enrichBuiltin(official, fresh([row([4, 5, 6, 12], { num: "7" })]), db)[2]!.id).toBe(out[2]!.id);
  });

  it("grades lineups of one tempo by their share of top 4, few games pulled to the average", () => {
    const rows = [0.4, 0.45, 0.5, 0.55, 0.57].map((top4, i) => row([i + 1, i + 7], { top_4_rate: String(top4), use_num: i === 4 ? "2100" : "20000" }));
    const out = enrichBuiltin([], fresh(rows), db);
    // The last has the best share but few games: it is pulled below the fourth.
    expect(Object.fromEntries(out.map((l) => [l.units[0]!.unitId, l.grade]))).toEqual({ DA_U1: "C", DA_U2: "B", DA_U3: "B", DA_U4: "S", DA_U5: "A" });
  });
});

describe("syncStats", () => {
  let dir: string;
  beforeEach(async () => { dir = await mkdtemp(join(tmpdir(), "tftm-stats-")); });
  afterEach(() => rm(dir, { recursive: true, force: true }));

  const answer = (data: unknown) => new Response(JSON.stringify({ result: 0, data }), { status: 200 });
  const server = (fail = false) => {
    const asked: string[] = [];
    const fake = (async (_url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body)) as { req_alias: string; req_params: Record<string, unknown> };
      asked.push(body.req_alias);
      if (fail) throw new Error("offline");
      expect(Object.values(body.req_params).every((v) => typeof v === "string")).toBe(true);
      return body.req_alias === "tft_recent_versions"
        ? answer({ list: [{ version_id: "19.1.2", start_time: "2026121002" }] })
        : answer(table([row([1, 2])]));
    }) as unknown as typeof fetch;
    return { fake, asked };
  };

  it("fetches once a day, and uses what it has when it cannot", async () => {
    const day = Date.UTC(2026, 11, 10);
    const first = server();
    const got = await syncStats({ cacheDir: dir, season: "2026.S19", fetch: first.fake, now: day });
    expect(got).toMatchObject({ stats: { date: "20261210", lineups: [{ use_num: "5000" }] }, builds: [{ id: "19.1.2" }], notes: [] });
    expect(first.asked.sort()).toEqual(["tft_lineup_group_list", "tft_recent_versions"]);
    const again = server();
    expect((await syncStats({ cacheDir: dir, season: "2026.S19", fetch: again.fake, now: day + 3600_000 })).stats?.date).toBe("20261210");
    expect(again.asked).toEqual([]);
    const offline = server(true);
    const later = await syncStats({ cacheDir: dir, season: "2026.S19", fetch: offline.fake, now: day + 2 * 86400_000 });
    expect(later.stats?.date).toBe("20261210");
    expect(later.notes.join("\n")).toMatch(/offline[\s\S]*using the copy/);
    expect(await syncStats({ cacheDir: join(dir, "none"), season: "2026.S19", fetch: offline.fake, now: day })).toMatchObject({ stats: null, builds: [] });
  });

  it("refuses an answer that is not a table", async () => {
    const fake = (async () => answer({ nothing: true })) as unknown as typeof fetch;
    expect((await syncStats({ cacheDir: dir, season: "2026.S19", fetch: fake, now: 0 })).stats).toBeNull();
  });
});

describe("the built-in library", () => {
  it("takes the statistics when it has them", async () => {
    const { builtinLibrary } = await import("./library.ts");
    const raw = JSON.stringify({ lineup_list: [{ id: 1, detail: JSON.stringify({ line_name: "官方甲", hero_location: [7, 8, 9, 10, 11].map((n, i) => ({ chess_type: "hero", hero_id: `DA_U${n}`, is_carry_hero: i === 0 })) }) }] });
    expect(builtinLibrary(db, raw).lineups[0]?.statistics).toBeUndefined();
    expect(builtinLibrary(db, raw, fresh([row([7, 8, 9, 10, 12])])).lineups[0]?.statistics?.games).toBe(5000);
  });
});

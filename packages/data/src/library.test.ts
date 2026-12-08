import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { gradeLineups, loadCompStats, loadLibrary, parseCompStats, parseGuide, type GameDatabase, type Lineup } from "./index.ts";

const unit = (n: number, cost: number) => ({ id: `DA_U${n}`, chessId: String(n), name: `弈子${n}`, cost, inShop: true });
const db = {
  version: { version: "1.0", season: "2099.S99", time: "" },
  units: [unit(1, 1), unit(2, 2), unit(3, 4), unit(4, 5), unit(5, 4)],
  traits: [],
  items: [{ id: "DA_Rod", name: "大棒" }],
  augments: [{ id: "DA_Solo", name: "独奏" }],
} as unknown as GameDatabase;

const guide = { id: "9001", name: "我的阵容", units: [{ unit: "弈子3", items: ["大棒"], carry: true, at: [4, 7] }, { unit: "DA_U4" }] };

let dir: string;
beforeEach(async () => { dir = await mkdtemp(join(tmpdir(), "tftm-library-")); });
afterEach(() => rm(dir, { recursive: true, force: true }));

describe("parseGuide", () => {
  it("takes ids and the names the game shows", () => {
    expect(parseGuide({ ...guide, needsAugment: ["独奏"], components: ["大棒"], notes: { early: " 连胜 ", other: "x" }, enter: { text: "有大棒" } }, db)).toMatchObject({
      id: "9001", tempo: "fast8", needsAugment: ["DA_Solo"], components: ["DA_Rod"], notes: { early: "连胜" },
      units: [{ unitId: "DA_U3", star: 2, items: ["DA_Rod"], carry: true, at: { row: 4, col: 7 } }, { unitId: "DA_U4", items: [], carry: false }],
      enter: { items: [], units: [], augments: [], text: "有大棒" },
    });
    expect(parseGuide({ ...guide, units: [{ unit: "弈子2", star: 3, carry: true }] }, db).tempo).toBe("reroll6");
  });

  it.each([
    [{ units: [{ unit: "谁" }] }, "没有这个弈子：谁"],
    [{ units: [{ unit: "弈子1", items: ["大棒", "大棒", "大棒", "大棒"] }] }, "超过 3 件"],
    [{ units: [{ unit: "弈子1", star: 5 }] }, "星级"],
    [{ units: [{ unit: "弈子1", at: [5, 1] }] }, "站位"],
    [{ units: [] }, "1–14"],
    [{ id: "abc" }, "数字"],
    [{ tempo: "fast7" }, "节奏"],
  ])("refuses %j", (change, message) => {
    expect(() => parseGuide({ ...guide, ...change }, db)).toThrow(message);
  });
});

const official = (id: string, ids: string[]) => ({
  id, detail: JSON.stringify({ line_name: `官方${id}`, hero_location: ids.map((hero_id, i) => ({ chess_type: "hero", hero_id, is_carry_hero: i === 0 })) }),
});

describe("loadLibrary", () => {
  it("adds the user's guides, in place of official lineups that are the same", async () => {
    await writeFile(join(dir, "a.json"), "\uFEFF" + JSON.stringify({ guides: [guide, guide, { name: "坏的" }] }));
    await writeFile(join(dir, "b.json"), "not json");
    await writeFile(join(dir, "c.txt"), "ignored");
    const lineupsRaw = JSON.stringify({ lineup_list: [official("1", ["DA_U3", "DA_U4"]), official("2", ["DA_U4", "DA_U3"]), official("3", ["DA_U1"])] });
    const library = await loadLibrary({ db, lineupsRaw, cacheDir: null, guidesDir: dir });
    // The second has another carry.
    expect(library.lineups.map((l) => l.id)).toEqual(["9001", "2", "3"]);
    expect(library).toMatchObject({ own: 1, strengthDate: null });
    expect(library.problems).toEqual(["a.json 我的阵容：id 重复", "a.json 坏的：id 要是数字", "b.json：不是 JSON"]);
  });

  it("does without guides or lineups", async () => {
    expect(await loadLibrary({ db, lineupsRaw: undefined, cacheDir: null, guidesDir: join(dir, "none") })).toMatchObject({ lineups: [], problems: [] });
  });
});

const comp = (carry: number, rank: string, games: number, lineup: number[] = [3, 4]) =>
  ({ lineup: lineup.map(String), main_c_chess: String(carry), avg_rank: rank, use_num: String(games), top_1_rate: "0.2", top_4_rate: "0.8" });
const stats = (...list: unknown[]) => ({ data: { dtstatdate: "20990102", main_traits_data: [{ info: { list } }] } });

describe("statistics", () => {
  it("maps units and drops rows that make no sense", () => {
    const rows = Array.from({ length: 19 }, () => comp(3, "2.5", 100));
    const parsed = parseCompStats(stats(...rows, comp(3, "10.6", 100)), db);
    expect(parsed.date).toBe("2099-01-02");
    expect(parsed.comps).toHaveLength(19);
    expect(parsed.comps[0]).toEqual({ unitIds: ["DA_U3", "DA_U4"], carryId: "DA_U3", avgRank: 2.5, games: 100 });
  });

  it("refuses last season's", () => {
    expect(() => parseCompStats(stats(comp(99, "2.5", 100, [98, 99])), db)).toThrow();
  });

  it("asks once a day at most, and keeps the last when that fails", async () => {
    const fetch = vi.fn(() => Promise.resolve(Response.json(stats(comp(3, "2.5", 100)))));
    const load = (now: number) => loadCompStats({ cacheDir: dir, db, fetch, now });
    expect((await load(1e12))?.date).toBe("2099-01-02");
    expect((await load(1e12 + 3600_000))?.date).toBe("2099-01-02");
    expect(fetch).toHaveBeenCalledOnce();
    fetch.mockRejectedValue(new Error("offline"));
    expect((await load(1e12 + 24 * 3600_000))?.date).toBe("2099-01-02");
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("has none when there never were any", async () => {
    expect(await loadCompStats({ cacheDir: dir, db, fetch: () => Promise.reject(new Error("offline")) })).toBeNull();
  });

  it("keeps a month of days", async () => {
    const days = join(dir, "2099.S99", "strength");
    await mkdir(days, { recursive: true });
    for (let d = 1; d <= 40; d++) await writeFile(join(days, `2098-01-${String(d).padStart(2, "0")}.json`), "{}");
    await loadCompStats({ cacheDir: dir, db, fetch: () => Promise.resolve(Response.json(stats(comp(3, "2.5", 100)))) });
    expect((await readdir(days)).filter((f) => f.endsWith(".json"))).toHaveLength(31);
  });

  it("grades lineups against those of their tempo", () => {
    const lineup = (id: string, ids: string[], tempo: Lineup["tempo"] = "fast8") =>
      ({ ...parseGuide({ ...guide, id }, db), tempo, units: ids.map((unitId, i) => ({ unitId, star: 2, items: [], carry: i === 0 })) });
    const rows = (carryId: string, unitIds: string[], avgRank: number, games = 50_000) => ({ carryId, unitIds, avgRank, games });
    const graded = gradeLineups(
      [lineup("1", ["DA_U3"]), lineup("2", ["DA_U4"]), lineup("3", ["DA_U5"]), lineup("4", ["DA_U2"]), lineup("5", ["DA_U1"], "reroll5")],
      { date: "2099-01-02", comps: [
        rows("DA_U3", ["DA_U3"], 3.2), rows("DA_U4", ["DA_U4"], 2.4), rows("DA_U5", ["DA_U5"], 2.8),
        rows("DA_U2", ["DA_U2"], 1, 500), rows("DA_U1", ["DA_U1"], 1.5), rows("DA_U3", ["DA_U1", "DA_U2"], 8),
      ] });
    expect(graded.map((l) => l.strength?.grade ?? null)).toEqual(["weak", "strong", "even", null, "even"]);
    expect(graded[0]!.strength).toEqual({ grade: "weak", avgRank: 3.2, games: 50_000, date: "2099-01-02" });
  });
});

import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { loadLibrary, migrateGuides, parseGuide, type GameDatabase } from "./index.ts";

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
      enter: { items: [], units: [], traits: [], augments: [], itemKinds: [], augmentKinds: [], text: "有大棒" },
    });
    expect(parseGuide({ ...guide, units: [{ unit: "弈子2", star: 3, carry: true }] }, db).tempo).toBe("reroll6");
  });

  it("puts the notes of a guide written before issue 28 where they belong now", () => {
    expect(parseGuide({ ...guide, notes: { core: "靠主C", tips: "装备随便", unlock: "3-5 解锁", middle: "存钱", late: "稳血", rolling: "8 级搜" } }, db).notes)
      .toEqual({ core: "靠主C\n\n装备随便", middle: "3-5 解锁\n\n存钱", stabilize: "稳血", rolling: "8 级搜" });
    expect(parseGuide({ ...guide, notes: { opening: "留对子", carousel: "抢大棒", endgame: "换五费" } }, db).notes)
      .toEqual({ opening: "留对子", carousel: "抢大棒", endgame: "换五费" });
  });

  it("vouches for what a person wrote, and says what was worked out", () => {
    const l = parseGuide({ ...guide, sources: [{ kind: "image", title: "一图流" }], provenance: { board: { confidence: "extracted", source: 0 } } }, db);
    expect(l.sources).toEqual([{ kind: "image", title: "一图流" }]);
    expect(l.provenance).toEqual({
      identity: { confidence: "confirmed", source: 0 }, board: { confidence: "extracted", source: 0 }, tempo: { confidence: "inferred" },
    });
    expect(parseGuide({ ...guide, tempo: "fast8" }, db).provenance.tempo).toEqual({ confidence: "confirmed" });
    expect(() => parseGuide({ ...guide, provenance: { board: { confidence: "sure" } } }, db)).toThrow("confidence 只能写");
    expect(() => parseGuide({ ...guide, provenance: { board: { confidence: "extracted", source: 2 } } }, db)).toThrow("sources 里的一项");
    expect(() => parseGuide({ ...guide, provenance: { legs: { confidence: "extracted" } } }, db)).toThrow("没有这一部分");
  });

  it("takes the parts issue 28 added", () => {
    expect(parseGuide({
      ...guide, season: "2026.S19", patch: "19.1b", stopStar: 2,
      units: [{ unit: "弈子3", carry: true }, { unit: "弈子1", flex: true }],
      augments: { avoid: ["独奏"] },
      statistics: { avgPlace: 4.1, top4: 0.55, games: 1200, date: "2026-12-10", tier: "全段位" },
      exits: [
        { when: { kind: "short", by: "4-2", units: ["弈子3"], star: 2 }, to: "9002", text: "搜不到就转" },
        { when: { kind: "contested", rivals: 2 }, stabilize: true },
        { when: { kind: "got", items: ["大棒"] }, tempo: "fast9" },
      ],
    }, db)).toMatchObject({
      season: "2026.S19", patch: "19.1b", pace: { levels: [], stopStar: 2 },
      units: [{ unitId: "DA_U3" }, { unitId: "DA_U1", flex: true }],
      augments: { recommended: [], alternatives: [], avoid: ["DA_Solo"] },
      statistics: { avgPlace: 4.1, top4: 0.55, games: 1200, date: "2026-12-10", tier: "全段位" },
      exits: [
        { when: { kind: "short", by: "4-2", units: ["DA_U3"], star: 2 }, to: "9002", text: "搜不到就转" },
        { when: { kind: "contested", rivals: 2 }, stabilize: true },
        { when: { kind: "got", items: ["DA_Rod"], augments: [] }, tempo: "fast9" },
      ],
    });
  });

  it("takes the opening a guide is for, by name and kind", () => {
    const traits = [{ id: "DA_Band", name: "乐队" }];
    expect(parseGuide({ ...guide, enter: { units: ["弈子1"], traits: ["乐队"], items: ["大棒"], itemKinds: ["ap"], augments: ["独奏"], augmentKinds: ["economy", "hero"] } }, { ...db, traits } as GameDatabase).enter)
      .toEqual({ units: ["DA_U1"], traits: ["DA_Band"], items: ["DA_Rod"], itemKinds: ["ap"], augments: ["DA_Solo"], augmentKinds: ["economy", "hero"] });
    expect(() => parseGuide({ ...guide, enter: { itemKinds: ["magic"] } }, db)).toThrow("itemKinds 只能写 ad、ap、tank");
    expect(() => parseGuide({ ...guide, enter: { traits: ["没有"] } }, db)).toThrow("没有这个羁绊");
  });

  it("takes everything else a guide may say", () => {
    expect(parseGuide({
      ...guide, quality: "A", difficulty: "困难", stats: "前四 60%",
      boards: { early: ["弈子1", { unit: "弈子2", at: [1, 2] }] },
      codes: { late: "02abTFTSet19", early: "" },
      gear: [{ unit: "弈子3", sets: [["大棒", "大棒"]], radiants: ["大棒"] }],
      levels: [{ round: "4-1", level: 8 }, { round: "3-5", level: 7 }], rollAt: 8,
    }, db)).toMatchObject({
      grade: "A", difficulty: "困难", stats: "前四 60%",
      boards: { early: ["DA_U1", "DA_U2"] }, start: [{ unitId: "DA_U1" }, { unitId: "DA_U2", at: { row: 1, col: 2 } }],
      codes: { late: "02abTFTSet19" },
      gear: [{ unitId: "DA_U3", sets: [["DA_Rod", "DA_Rod"]], artifacts: [], radiants: ["DA_Rod"], emblems: [] }],
      pace: { levels: [{ round: "3-5", level: 7 }, { round: "4-1", level: 8 }], rollAt: 8 },
    });
    const bare = parseGuide({ ...guide, quality: "SS" }, db);
    expect(bare).toMatchObject({ quality: "SS", codes: {}, gear: [], start: [] });
    expect(bare).not.toHaveProperty("grade");
    expect(bare).not.toHaveProperty("pace");
  });

  it.each([
    [{ units: [{ unit: "谁" }] }, "没有这个弈子：谁"],
    [{ units: [{ unit: "弈子1", items: ["大棒", "大棒", "大棒", "大棒"] }] }, "超过 3 件"],
    [{ units: [{ unit: "弈子1", star: 5 }] }, "星级"],
    [{ units: [{ unit: "弈子1", at: [5, 1] }] }, "站位"],
    [{ units: [] }, "1–14"],
    [{ id: "abc" }, "数字"],
    [{ tempo: "fast7" }, "节奏"],
    [{ levels: [{ round: "4-9", level: 8 }] }, "levels"],
    [{ rollAt: "八" }, "rollAt"],
    [{ gear: [{ unit: "谁" }] }, "没有这个弈子：谁"],
    [{ stopStar: 4 }, "stopStar"],
    [{ exits: [{ when: { kind: "maybe" } }] }, "没有这种情况"],
    [{ exits: [{ when: { kind: "short" } }] }, "回合 by"],
    [{ statistics: { top4: "多" } }, "statistics.top4"],
    [{ sources: [{ kind: "rumour" }] }, "sources.kind"],
  ])("refuses %j", (change, message) => {
    expect(() => parseGuide({ ...guide, ...change }, db)).toThrow(message);
  });
});

const official = (id: string, ids: string[]) => ({
  id, detail: JSON.stringify({ line_name: `官方${id}`, hero_location: ids.map((hero_id, i) => ({ chess_type: "hero", hero_id, is_carry_hero: i === 0 })) }),
});

describe("loadLibrary", () => {
  const lineupsRaw = JSON.stringify({ lineup_list: [official("1", ["DA_U3", "DA_U4"]), official("3", ["DA_U1"])] });
  const libs = () => join(dir, "libraries");
  const guides = () => join(dir, "guides");
  beforeEach(async () => { await mkdir(libs()); await mkdir(guides()); });

  it("is the first of the user's libraries with a guide that holds up", async () => {
    await writeFile(join(libs(), "a.json"), JSON.stringify({ format: 2, id: "a", name: "坏的库", guides: [{ name: "坏的" }] }));
    await writeFile(join(libs(), "b.json"), "\uFEFF" + JSON.stringify({ format: 2, id: "mine", name: "我的库", guides: [guide, guide] }));
    await writeFile(join(libs(), "c.json"), JSON.stringify({ guides: [{ ...guide, id: "7" }] }));
    await writeFile(join(libs(), "d.txt"), "ignored");
    const library = await loadLibrary({ db, lineupsRaw, librariesDir: libs() });
    expect(library).toMatchObject({ id: "mine", name: "我的库", kind: "custom", own: true });
    expect(library.lineups.map((l) => l.id)).toEqual(["9001"]);
    expect(library.problems).toEqual(["a.json 坏的：id 要是数字", "b.json 我的阵容：id 重复"]);
  });

  it("names a library file without a name after the file", async () => {
    await writeFile(join(libs(), "冲分.json"), JSON.stringify({ guides: [guide] }));
    expect(await loadLibrary({ db, lineupsRaw, librariesDir: libs() })).toMatchObject({ id: "冲分", name: "冲分" });
  });

  it("is the built-in one for who has none", async () => {
    await writeFile(join(libs(), "b.json"), "not json");
    const library = await loadLibrary({ db, lineupsRaw, librariesDir: libs() });
    expect(library.lineups.map((l) => l.id)).toEqual(["1", "3"]);
    expect(library).toMatchObject({ id: "builtin", kind: "builtin", own: false, problems: ["b.json：不是 JSON"] });
  });

  it("does without guides or lineups", async () => {
    expect(await loadLibrary({ db, lineupsRaw: undefined, librariesDir: join(dir, "none") })).toMatchObject({ lineups: [], problems: [] });
  });

  it("drops a way out to a lineup the library does not have", async () => {
    const exits = [{ when: { kind: "contested", rivals: 2 }, to: "9002" }, { when: { kind: "noAugment" }, to: "404" }];
    await writeFile(join(libs(), "a.json"), JSON.stringify({ guides: [{ ...guide, exits }, { ...guide, id: "9002" }] }));
    const library = await loadLibrary({ db, lineupsRaw, librariesDir: libs() });
    expect(library.lineups[0]!.exits).toEqual([{ when: { kind: "contested", rivals: 2 }, to: "9002" }]);
    expect(library.problems).toEqual(["a.json 我的阵容：exits 指向的阵容不在这个库里：404"]);
  });

  it("moves the old folder's guides into a library once, and leaves the folder as it was", async () => {
    await writeFile(join(guides(), "a.json"), JSON.stringify({ guides: [guide] }));
    await writeFile(join(guides(), "b.json"), JSON.stringify({ guides: [{ ...guide, id: "7", notes: { late: "稳血" } }] }));
    const library = await loadLibrary({ db, lineupsRaw, librariesDir: libs(), guidesDir: guides() });
    expect(library).toMatchObject({ id: "guides", name: "我的攻略", kind: "custom" });
    expect(library.lineups.map((l) => [l.id, l.notes])).toEqual([["9001", {}], ["7", { stabilize: "稳血" }]]);
    const moved = JSON.parse(await readFile(join(libs(), "guides.json"), "utf8"));
    expect(moved).toMatchObject({ format: 2, id: "guides", migratedFrom: "guides/" });
    expect(moved.guides).toHaveLength(2);
    expect(await readFile(join(guides(), "a.json"), "utf8")).toContain("9001");
    // Once: what is in the old folder later is not read.
    await writeFile(join(guides(), "c.json"), JSON.stringify({ guides: [{ ...guide, id: "8" }] }));
    expect(await migrateGuides(guides(), libs())).toBe(false);
    expect((await loadLibrary({ db, lineupsRaw, librariesDir: libs(), guidesDir: guides() })).lineups).toHaveLength(2);
  });

  it("reads the old folder where it is while a file of it is unreadable", async () => {
    await writeFile(join(guides(), "a.json"), JSON.stringify({ guides: [guide] }));
    await writeFile(join(guides(), "b.json"), "not json");
    const library = await loadLibrary({ db, lineupsRaw, librariesDir: libs(), guidesDir: guides() });
    expect(library).toMatchObject({ id: "guides", own: true, problems: ["b.json：不是 JSON"] });
    expect(library.lineups.map((l) => l.id)).toEqual(["9001"]);
    expect(await readFile(join(libs(), "guides.json")).catch(() => null)).toBeNull();
  });
});

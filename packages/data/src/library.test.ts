import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  addLineup, createLibrary, dropLineup, freeLineupId, importLibrary, libraryFile, loadLibraries, loadLibrary, migrateGuides, parseGuide, putLineup, removeLibrary, renameLibrary,
  transferLineup,
  type GameDatabase,
} from "./index.ts";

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

  it("reads every part the editor writes, as checked by a person", () => {
    // The shape packages/web/src/editor.test.tsx saves.
    const confirmed = { confidence: "confirmed" };
    const l = parseGuide({
      ...guide,
      boards: { early: [{ unit: "弈子1", at: [1, 4] }], middle: ["DA_U3"] },
      components: ["DA_Rod"],
      levels: [{ round: "3-2", level: 7 }], rollAt: 7, stopStar: 3,
      enter: { units: ["DA_U2"], itemKinds: ["ap"], augmentKinds: ["economy"], text: "开局有大棒" },
      exits: [{ when: { kind: "short", by: "4-1", copies: 3 }, to: "10" }, { when: { kind: "health", below: 40 }, stabilize: true }],
      sources: [{ kind: "image" }],
      provenance: { board: { confidence: "extracted", source: 0 }, path: confirmed, tempo: confirmed, opening: confirmed, exits: confirmed },
    }, db);
    expect(l).toMatchObject({
      boards: { early: ["DA_U1"], middle: ["DA_U3"] }, start: [{ unitId: "DA_U1", star: 2, at: { row: 1, col: 4 } }],
      components: ["DA_Rod"],
      pace: { levels: [{ round: "3-2", level: 7 }], rollAt: 7, stopStar: 3 },
      enter: { units: ["DA_U2"], itemKinds: ["ap"], augmentKinds: ["economy"], text: "开局有大棒" },
      exits: [{ when: { kind: "short", by: "4-1", units: [], copies: 3 }, to: "10" }, { when: { kind: "health", below: 40 }, stabilize: true }],
      provenance: { board: { confidence: "extracted", source: 0 }, path: confirmed, tempo: confirmed, opening: confirmed, exits: confirmed },
    });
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

describe("libraries (S33)", () => {
  const raw = (name = "官方1") => JSON.stringify({ lineup_list: [
    { id: "1", detail: JSON.stringify({ line_name: name, hero_location: [{ chess_type: "hero", hero_id: "DA_U3", is_carry_hero: true }] }) },
    official("3", ["DA_U1"]),
  ] });
  const libs = () => join(dir, "libraries");

  it("makes, renames and puts aside a library, and chooses the one in use", async () => {
    const id = await createLibrary(libs(), " 冲分 ");
    expect((await loadLibraries({ db, lineupsRaw: raw(), librariesDir: libs() })).all.map((l) => [l.id, l.name, l.lineups.length]))
      .toEqual([["builtin", "自带攻略库", 2], [id, "冲分", 0]]);
    // An empty library is not used: there is nothing to go by.
    const empty = await loadLibraries({ db, lineupsRaw: raw(), librariesDir: libs(), activeId: id });
    expect(empty.active).toMatchObject({ id: "builtin", problems: ["选的库「冲分」里没有能用的阵容"] });
    await renameLibrary(libs(), id, "上分");
    await addLineup(libs(), id, (await loadLibrary({ db, lineupsRaw: raw(), librariesDir: null })).lineups[0]!, "ref");
    expect(await loadLibrary({ db, lineupsRaw: raw(), librariesDir: libs() })).toMatchObject({ id, name: "上分", kind: "custom" });
    // The built-in one may be chosen over the user's.
    expect((await loadLibrary({ db, lineupsRaw: raw(), librariesDir: libs(), activeId: "builtin" })).id).toBe("builtin");
    await removeLibrary(libs(), id);
    expect((await loadLibraries({ db, lineupsRaw: raw(), librariesDir: libs(), activeId: id })).active)
      .toMatchObject({ id: "builtin", problems: ["选的库已经不在了"] });
    await expect(renameLibrary(libs(), id, "x")).rejects.toThrow("没有这个库");
  });

  it("follows the built-in lineup it refers to", async () => {
    const id = await createLibrary(libs(), "我的");
    const [first] = (await loadLibrary({ db, lineupsRaw: raw(), librariesDir: null })).lineups;
    await addLineup(libs(), id, first!, "ref");
    await expect(addLineup(libs(), id, first!, "copy")).rejects.toThrow("已经有编号 1");
    const later = await loadLibrary({ db, lineupsRaw: raw("官方1 改"), librariesDir: libs() });
    expect(later.lineups.map((l) => [l.name, l.origin])).toEqual([["官方1 改", { library: "builtin", id: "1", mode: "ref" }]]);
    // Gone from the built-in library: said, and left out.
    const gone = await loadLibraries({ db, lineupsRaw: JSON.stringify({ lineup_list: [official("3", ["DA_U1"])] }), librariesDir: libs() });
    expect(gone.all[1]!.lineups).toEqual([]);
    expect(gone.active.problems).toEqual([`${id}.json 1：引用的阵容 1 自带库里已经没有了`]);
  });

  it("keeps a copy as it was, and says when its original has changed", async () => {
    const id = await createLibrary(libs(), "我的");
    const [first] = (await loadLibrary({ db, lineupsRaw: raw(), librariesDir: null })).lineups;
    await addLineup(libs(), id, first!, "copy");
    const same = await loadLibrary({ db, lineupsRaw: raw(), librariesDir: libs() });
    expect(same.lineups[0]).toEqual({ ...first, origin: { library: "builtin", id: "1", mode: "copy" } });
    const changed = await loadLibrary({ db, lineupsRaw: raw("官方1 改"), librariesDir: libs() });
    expect(changed.lineups[0]).toMatchObject({ name: "官方1", origin: { mode: "copy", outdated: true } });
    // Brought up to date with the original.
    const [now] = (await loadLibrary({ db, lineupsRaw: raw("官方1 改"), librariesDir: null })).lineups;
    await putLineup(libs(), id, changed.lineups[0]!, now);
    expect((await loadLibrary({ db, lineupsRaw: raw("官方1 改"), librariesDir: libs() })).lineups[0])
      .toMatchObject({ name: "官方1 改", origin: { mode: "copy" } });
    await dropLineup(libs(), id, "1");
    expect((await loadLibraries({ db, lineupsRaw: raw(), librariesDir: libs() })).all[1]!.lineups).toEqual([]);
  });

  it("makes a reference a copy when it is changed, and adds a new lineup last", async () => {
    const id = await createLibrary(libs(), "我的");
    const [first] = (await loadLibrary({ db, lineupsRaw: raw(), librariesDir: null })).lineups;
    await addLineup(libs(), id, first!, "ref");
    const [ref] = (await loadLibrary({ db, lineupsRaw: raw(), librariesDir: libs() })).lineups;
    await putLineup(libs(), id, { ...ref!, name: "我改的" });
    await putLineup(libs(), id, parseGuide(guide, db));
    const lib = await loadLibrary({ db, lineupsRaw: raw("官方1 改"), librariesDir: libs() });
    expect(lib.lineups.map((l) => [l.id, l.name, l.origin])).toEqual([
      ["1", "我改的", { library: "builtin", id: "1", mode: "copy", outdated: true }],
      ["9001", "我的阵容", undefined],
    ]);
  });

  it("copies and moves a lineup between libraries as it is kept, and finds a free id", async () => {
    const a = await createLibrary(libs(), "甲");
    const b = await createLibrary(libs(), "乙");
    const [first] = (await loadLibrary({ db, lineupsRaw: raw(), librariesDir: null })).lineups;
    await addLineup(libs(), a, first!, "ref");
    await putLineup(libs(), a, parseGuide(guide, db));
    await transferLineup(libs(), a, "1", b, "copy");
    await transferLineup(libs(), a, "9001", b, "move");
    await expect(transferLineup(libs(), a, "1", b, "copy")).rejects.toThrow("已经有编号 1");
    const all = (await loadLibraries({ db, lineupsRaw: raw(), librariesDir: libs() })).all;
    expect(all.map((l) => l.lineups.map((x) => [x.id, x.origin?.mode ?? null]))).toEqual([[["1", null], ["3", null]], [["1", "ref"]], [["1", "ref"], ["9001", null]]]);
    expect(freeLineupId(all, 9001)).toBe("9002");
  });

  it("writes a library out to a file and reads one in as a new library", async () => {
    const id = await createLibrary(libs(), "我的");
    await putLineup(libs(), id, parseGuide(guide, db));
    const all = (await loadLibraries({ db, lineupsRaw: raw(), librariesDir: libs() })).all;
    const file = await libraryFile(libs(), all[1]!);
    expect(file.name).toBe("我的");
    const builtin = JSON.parse((await libraryFile(libs(), all[0]!)).text) as { guides: { copiedFrom: unknown }[] };
    expect(builtin.guides).toHaveLength(2);
    expect(builtin.guides[0]!.copiedFrom).toMatchObject({ library: "builtin", id: "1" });
    const again = await importLibrary(libs(), file.text);
    expect(again).not.toBe(id);
    const read = (await loadLibraries({ db, lineupsRaw: raw(), librariesDir: libs() })).all.find((l) => l.id === again)!;
    expect(read).toMatchObject({ name: "我的", lineups: [{ id: "9001", name: "我的阵容" }] });
    await expect(importLibrary(libs(), "{}")).rejects.toThrow("不是攻略库");
    await expect(importLibrary(libs(), "x")).rejects.toThrow("不是 JSON");
  });
});

import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { loadLibrary, parseGuide, type GameDatabase } from "./index.ts";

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
  ])("refuses %j", (change, message) => {
    expect(() => parseGuide({ ...guide, ...change }, db)).toThrow(message);
  });
});

const official = (id: string, ids: string[]) => ({
  id, detail: JSON.stringify({ line_name: `官方${id}`, hero_location: ids.map((hero_id, i) => ({ chess_type: "hero", hero_id, is_carry_hero: i === 0 })) }),
});

describe("loadLibrary", () => {
  const lineupsRaw = JSON.stringify({ lineup_list: [official("1", ["DA_U3", "DA_U4"]), official("3", ["DA_U1"])] });

  it("is the user's guides alone, if there are any", async () => {
    await writeFile(join(dir, "a.json"), "\uFEFF" + JSON.stringify({ guides: [guide, guide, { name: "坏的" }] }));
    await writeFile(join(dir, "b.json"), "not json");
    await writeFile(join(dir, "c.txt"), "ignored");
    const library = await loadLibrary({ db, lineupsRaw, guidesDir: dir });
    expect(library.lineups.map((l) => l.id)).toEqual(["9001"]);
    expect(library.own).toBe(true);
    expect(library.problems).toEqual(["a.json 我的阵容：id 重复", "a.json 坏的：id 要是数字", "b.json：不是 JSON"]);
  });

  it("is the official lineups for who has none", async () => {
    await writeFile(join(dir, "b.json"), "not json");
    const library = await loadLibrary({ db, lineupsRaw, guidesDir: dir });
    expect(library.lineups.map((l) => l.id)).toEqual(["1", "3"]);
    expect(library).toMatchObject({ own: false, problems: ["b.json：不是 JSON"] });
  });

  it("does without guides or lineups", async () => {
    expect(await loadLibrary({ db, lineupsRaw: undefined, guidesDir: join(dir, "none") })).toMatchObject({ lineups: [], problems: [] });
  });
});

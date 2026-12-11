import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  normalize,
  parseLineups,
  parseTencentJs,
  seasonConfig,
  type GameDatabase,
  type Lineup,
} from "@tft-master/data";
import { describe, expect, it } from "vitest";
import { buildKnowledge, renderKnowledge, stripHtml } from "./knowledge.ts";
import { slice } from "./slice.ts";

const stats = { life: 1, armor: 1, spellBlock: 1, attack: 1, attackSpeed: 1, attackRange: 1, magic: 1, startMagic: 1 };
const unit = (id: string, name: string, cost: number, traitIds: string[], role = "物理射手") => ({
  id, chessId: "1", name, image: "", cost, inShop: cost <= 5, traitIds, role, stats,
  skill: { name: "技", description: `<b>${name}</b>的技能<br>第二行` },
});
const trait = (id: string, name: string, kind: "origin" | "class", counts: number[]) => ({
  id, tencentId: "1", name, kind, description: `${name}说明`,
  levels: counts.map((count) => ({ count, text: `${count}个时生效` })),
});
const item = (id: string, name: string, type: string, recipe: string[] = []) =>
  ({ id, tencentId: "1", name, image: "", type, description: `${name}效果`, recipe });

const db: GameDatabase = {
  version: { version: "1.0", season: "2099.S99", time: "t" },
  units: [
    unit("DA_Bee99", "蜜蜂", 2, ["DA_Wing", "DA_Archer"]),
    unit("DA_Ant99", "蚂蚁", 1, ["DA_Wing", "DA_Guard"], "物理坦克"),
    unit("DA_Moth99", "飞蛾", 4, ["DA_Wing"]),
    unit("DA_Summon99", "召唤物", 8, ["DA_Orphan"]),
  ],
  traits: [
    trait("DA_Wing", "飞羽", "origin", [4, 2]),
    trait("DA_Orphan", "孤儿", "origin", [1]),
    trait("DA_Archer", "射手", "class", [2]),
    trait("DA_Guard", "护卫", "class", [2, 4]),
  ],
  items: [
    item("DA_Sword", "长剑", "1"),
    item("DA_Glove", "手套", "1"),
    item("DA_Edge", "利刃", "2", ["DA_Sword", "DA_Glove"]),
    item("DA_Badge", "纹章", "2"),
  ],
  augments: [{ id: "DA_Gold", name: "金币雨", tier: 2, description: "" }],
};
const lineups: Lineup[] = [
  {
    id: "7", name: "【飞羽】4飞羽", quality: "S", author: "某作者", updatedAt: "2099-01-01",
    units: [
      { unitId: "DA_Bee99", star: 2, items: ["DA_Edge"], carry: true },
      { unitId: "DA_Moth99", star: 1, items: [], carry: false },
    ],
    sources: [], provenance: {},
    boards: { early: ["DA_Ant99"], middle: [] },
    start: [], codes: {}, pace: { levels: [{ round: "4-1", level: 8 }], rollAt: 8 },
    gear: [{ unitId: "DA_Bee99", sets: [["DA_Edge", "DA_Badge"], ["DA_Edge"]], artifacts: [], radiants: [], emblems: ["DA_Badge"] }],
    augments: { recommended: ["DA_Gold"], alternatives: [] },
    tempo: "fast8", enter: { items: ["DA_Sword"], units: ["DA_Ant99"], augments: ["DA_Gold"], traits: [], itemKinds: [], augmentKinds: [], text: "连胜开局" }, needsAugment: ["DA_Gold"],
    components: ["DA_Glove", "DA_Sword"], grade: "S",
    notes: { early: "<p>前期连胜</p>", matchups: "怕控制" },
  },
  {
    id: "8", name: "【护卫】", quality: "A", author: "", updatedAt: "",
    units: [{ unitId: "DA_Ant99", star: 2, items: [], carry: false }],
    sources: [], provenance: {},
    boards: { early: [], middle: [] }, start: [], codes: {}, gear: [], augments: { recommended: [], alternatives: [] }, notes: {},
    tempo: "reroll5", enter: { items: [], units: [], augments: [], traits: [], itemKinds: [], augmentKinds: [] }, needsAugment: [], components: [],
  },
];

describe("stripHtml", () => {
  it("drops tags, turns <br> into a space and trims", () => {
    expect(stripHtml(" <b>a</b><br/>b<br>c ")).toBe("a b c");
    expect(stripHtml(undefined)).toBe("");
  });
});

describe("buildKnowledge", () => {
  const k = buildKnowledge(db, lineups, null);

  it("lists shop units by cost then name, with origins/classes, role and skill", () => {
    expect([...k.units.keys()]).toEqual(["蚂蚁", "蜜蜂", "飞蛾"]);
    expect(k.units.get("蜜蜂")).toBe("| 蜜蜂 | 2 | 飞羽/射手 | 物理射手 | 蜜蜂的技能 第二行 |");
  });

  it("keeps traits that shop units have, with sorted tiers", () => {
    expect([...k.traits.keys()]).toEqual(["飞羽", "射手", "护卫"]);
    expect(k.traits.get("飞羽")).toEqual(["- **飞羽**（档位 2/4）：飞羽说明", "  - (2) 2个时生效", "  - (4) 4个时生效"]);
  });

  it("separates components from completed items with recipes", () => {
    expect(k.components).toBe("长剑(长剑效果)、手套(手套效果)");
    expect([...k.items.entries()]).toEqual([["利刃", "| 利刃 | 长剑 + 手套 | 利刃效果 |"]]);
  });

  it("renders a lineup with board, levels, augments, unlocks and notes", () => {
    expect(k.lineups.get("7")).toEqual([
      "### [攻略#7] 【飞羽】4飞羽（评级 S，作者 某作者，更新 2099-01-01）",
      "- 成型：蜜蜂2★[利刃](主C)、飞蛾1★",
      "- 节奏：fast8，4-1 升 8 级，8 级搜牌",
      "- 前期过渡：蚂蚁",
      "- 适合玩的开局：连胜开局；蚂蚁、长剑、海克斯「金币雨」",
      "- 必须有海克斯：金币雨，没有就不要玩",
      "- 选秀散件优先级：手套 > 长剑",
      "- 蜜蜂的装备，按优先级：利刃/纹章；利刃；转职 纹章",
      "- 推荐海克斯：金币雨；可替换：",
    ]);
    expect([...k.notes.get("7")!.entries()]).toEqual([["early", "- 前期：前期连胜"], ["matchups", "- 克制/强度：怕控制"]]);
  });

  it("gives the coach the notes of the round's task only (issue 28)", async () => {
    const { slice } = await import("./slice.ts");
    const at = (label: string) => slice(`# 局面\n- 回合：${label}（备战）\n[攻略#7]`, k);
    expect(at("2-2")).toContain("- 前期：前期连胜");
    expect(at("2-2")).not.toContain("克制/强度");
    expect(at("3-5")).toContain("- 克制/强度：怕控制");
    expect(at("3-5")).not.toContain("前期连胜");
    // A question without a round gets all of them.
    expect(slice("[攻略#7]", k)).toContain("前期连胜");
  });

  it("names the units to unlock as the season has them", () => {
    const config = seasonConfig("2026.S19")!;
    const unlocks = { ...config.unlocks, units: [{ ...config.unlocks.units[0]!, unit: "DA_Moth99" }] };
    expect(buildKnowledge(db, lineups, { ...config, unlocks }).lineups.get("7")).toContain("- 需解锁弈子：飞蛾");
  });

  it("says there are no engine numbers when the season has no config", () => {
    expect(k.assumptions.join("\n")).toContain("不要做概率估算");
  });

  it("renders the season's numbers, flagging disputed odds", () => {
    const config = seasonConfig("2026.S19")!;
    const text = buildKnowledge(db, lineups, config).assumptions.join("\n");
    expect(text).toContain("按假设参数估算");
    expect(text).toContain("| 8 |");
    expect(text).toContain("有分歧");
  });
});

describe("slice", () => {
  const k = buildKnowledge(db, lineups, null);
  const situation = "## 引擎输出\n- [攻略#7] 【飞羽】4飞羽：50%；已有 蜜蜂；缺 飞蛾\n场上：蚂蚁1★[利刃]\n护卫 1";

  it("keeps the cited lineups, the units in them or the situation, their traits and named items", () => {
    const text = slice(situation, k);
    expect(text).toContain("### [攻略#7]");
    expect(text).not.toContain("### [攻略#8]");
    for (const name of ["| 蚂蚁 |", "| 蜜蜂 |", "| 飞蛾 |", "| 利刃 |", "**飞羽**", "**射手**", "**护卫**"]) {
      expect(text).toContain(name);
    }
    expect(text.indexOf("**射手**")).toBeLessThan(text.indexOf("**飞羽**")); // code-point order
    expect(text.trimEnd().endsWith(k.assumptions.at(-2)!.trimEnd())).toBe(true);
  });
});

const root = (p: string) => fileURLToPath(new URL(`../../../${p}`, import.meta.url));
const cache = root("data/cache/gtimg-2026-12-04");
const packs = root(".scratch/tft-agent/prototypes/agent-advice-07/packs");

describe.runIf(existsSync(cache) && existsSync(packs))("against the 07 packs (local only)", () => {
  const load = () => {
    const read = (f: string) => parseTencentJs(readFileSync(`${cache}/${f}.js`, "utf8"));
    const real = normalize({ chess: read("chess"), race: read("race"), job: read("job"), equip: read("equip"), hex: read("hex") });
    return buildKnowledge(real, parseLineups(readFileSync(`${cache}/lineup_s19.json`, "utf8"), real), seasonConfig(real.version.season));
  };

  it("renders the database and lineup sections like build_p07.py did", () => {
    const ours = renderKnowledge(load()).split("\n");
    const theirs = readFileSync(`${packs}/knowledge.md`, "utf8").split("\n");
    const section = (lines: string[], n: number) =>
      lines.slice(lines.findIndex((l) => l.startsWith(`## ${n}.`)), lines.findIndex((l) => l.startsWith(`## ${n + 1}.`)));
    // Traits and items are identical. Units and lineups differ only where the
    // prototype could not resolve an id (it printed the raw id) or listed both
    // same-named Akali rows; we resolve every id and keep one row per name. Its
    // levels were those of the boards, not when to level, and its stars lacked some (issue 23).
    // Since issue 28 the unlock notes are part of 中期, and which units to unlock is the season's to say.
    expect(section(ours, 3)).toEqual(section(theirs, 3));
    const unresolved = (l: string) => /DA_\w+19|等级节奏|^- 解锁：|^- 需解锁弈子：/.test(l);
    const theirLineups = section(theirs, 4).filter((l) => !unresolved(l));
    const noStars = (l: string) => l.replace(/\d★/g, "");
    const ourLineups = new Set(section(ours, 4).map(noStars));
    expect(theirLineups.filter((l) => !ourLineups.has(noStars(l)))).toEqual([]);
  });

  it("slices situation 08 to its candidate lineups and the Vayne item question", () => {
    const text = slice(readFileSync(`${packs}/situation-08.md`, "utf8"), load());
    expect(text).toContain("### [攻略#14452]");
    expect(text).toContain("| 薇恩 |");
    expect(text).toContain("**花式射手**");
    expect(text).toContain("| 无尽之刃 |");
    expect(text.length).toBeLessThan(20_000);
  });
});

import { describe, expect, it, vi } from "vitest";
import type { GameDatabase } from "@tft-master/data";
import { draftId, toDrafts } from "./clean.ts";
import { namesOf } from "./names.ts";
import { decodeCodes, iconGroups, nameBy, nameLeftOf, withoutRecipes } from "./picture.ts";
import { buildImportMessages, parseLineupsJson, structure, type Material } from "./structure.ts";

const unit = (id: string, name: string, cost: number, chessId: number) =>
  ({ id, name, cost, chessId: String(chessId), inShop: cost > 0, traitIds: [], image: "" });
const db = {
  version: { season: "2026.S19" },
  units: [unit("ahri", "阿狸", 4, 1), unit("garen", "盖伦", 4, 2), unit("leona", "蕾欧娜", 4, 3), unit("graves", "格雷福斯", 4, 4), unit("drum", "邦戈鼓", 0, 5)],
  traits: [{ id: "kda", name: "K/DA" }],
  items: [
    { id: "gb", name: "鬼索的狂暴之刃", recipe: ["bow", "rod"] }, { id: "ie", name: "无尽之刃", recipe: [] }, { id: "lw", name: "最后的轻语", recipe: [] },
    { id: "bow", name: "反曲之弓", recipe: [] },
  ],
  augments: [{ id: "gc", name: "玻璃大炮" }],
} as unknown as GameDatabase;
const names = namesOf(db);

const box = (left: number, top: number, width = 40, height = 20) => ({ left, top, width, height });
const material = (lines: string[], more: Partial<Material["pictures"][number]["facts"]> = {}): Material => ({
  title: "图.png",
  pictures: [{ image: "data:image/jpeg;base64,AA==", facts: { width: 100, height: 100, icons: [], codes: [], lines: lines.map((text, i) => ({ text, score: 1, box: box(0, i * 30) })), ...more } }],
});
const source = { kind: "image" as const, title: "图.png", key: "k" };

describe("names", () => {
  it("knows nicknames and one wrong character, and no more", () => {
    expect(names.resolve("unit", "男枪")).toBe("graves");
    expect(names.resolve("item", "羊刀")).toBe("gb");
    expect(names.resolve("unit", "格雷福期")).toBe("graves");
    expect(names.resolve("unit", "阿理")).toBeNull();
    expect(names.resolve("unit", "格雷")).toBe("graves");
    expect(names.resolve("unit", "格")).toBeNull();
    expect(names.resolve("unit", "格雷福斯(KDA)")).toBe("graves");
    expect(names.resolve("unit", "(KDA)")).toBeNull();
    // What a trait puts on the board is no unit.
    expect(names.resolve("unit", "邦戈鼓")).toBeNull();
    expect(names.closest("董欧", ["ahri", "garen", "leona"])).toBe("leona");
    expect(names.closest("主C", ["ahri", "garen", "leona"])).toBeNull();
    expect(names.within("unit", "主C 阿狸，盖伦也行")).toEqual(["阿狸", "盖伦"]);
  });
});

describe("pictures", () => {
  it("puts icons side by side into groups and leaves out the components drawn under an item", () => {
    const icon = (itemId: string, left: number, top: number, size = 28) => ({ itemId, box: box(left, top, size, size) });
    const icons = withoutRecipes([icon("ie", 130, 101), icon("gb", 100, 100), icon("bow", 100, 128, 14), icon("lw", 300, 100), icon("bow", 100, 300)]);
    expect(iconGroups(icons).map((g) => g.items)).toEqual([["gb", "ie"], ["lw"], ["bow"]]);
  });

  it("ends a group where the next unit's items begin", () => {
    const row = [100, 128, 156, 190, 218].map((left) => ({ itemId: "gb", box: box(left, 10, 27, 27) }));
    expect(iconGroups(row).map((g) => g.items.length)).toEqual([3, 2]);
  });

  it("knows whose items they are by the name over or under them", () => {
    const line = (text: string, b: ReturnType<typeof box>) => ({ text, score: 1, box: b });
    const lines = [line("阿狸", box(95, 40, 30, 50)), line("盖伦", box(190, 40, 30, 50)), line("评级", box(100, 92, 30, 6))];
    expect(nameBy(box(100, 100, 81, 27), 27, lines, names)).toBe("阿狸");
    expect(nameBy(box(300, 100, 81, 27), 27, lines, names)).toBeNull();
    expect(nameBy(box(100, 300, 81, 27), 27, lines, names)).toBeNull();
  });

  it("knows a list of items by the portrait left of it", () => {
    const line = (text: string, b: ReturnType<typeof box>) => ({ text, score: 1, box: b });
    const lines = [line("阿狸主C", box(20, 100, 60, 20)), line("盖伦", box(20, 220, 60, 20)), line("蕾欧娜给他", box(90, 180, 60, 20))];
    expect(nameLeftOf(box(160, 60, 100, 40), 40, lines, names)).toBe("阿狸");
    expect(nameLeftOf(box(160, 170, 100, 40), 40, lines, names)).toBe("盖伦");
    expect(nameLeftOf(box(160, 400, 100, 40), 40, lines, names)).toBeNull();
  });

  it("decodes this season's codes only", () => {
    const table = { anchors: { 1: "ahri", 2: "garen" }, placeholders: [9] };
    expect(decodeCodes("02001002009000000000000000000000TFTSet19 02001000000000000000000000000000TFTSet18", db, table))
      .toEqual([{ code: "02001002009000000000000000000000TFTSet19", units: ["ahri", "garen"], maybe: [] }]);
  });
});

describe("toDrafts", () => {
  it("makes a guide of what holds up, and says what to doubt and what was left out", () => {
    const read = material(["主C 阿狸", "盖伦"], {
      icons: [{ itemId: "gb", box: box(0, 0) }],
      codes: [{ code: "C1", units: ["ahri", "garen", "leona"], maybe: [] }],
    });
    const { drafts, problems } = toDrafts([{
      name: "双C", quality: "A+", tempo: "fast8", patch: "19.1b",
      units: [
        { unit: "阿狸", star: 3, items: ["羊刀", "无尽之刃", "不存在的剑"], carry: true, at: [4, 1] },
        { unit: "盖伦", star: 7, at: [9, 1] }, { unit: "阿狸" }, { unit: "邦戈鼓" }, { unit: "德莱厄斯" }, { unit: "男枪" },
      ],
      augments: { recommended: ["玻璃大炮", "没有的海克斯"] }, statistics: { top4: "53.4%", win: 10.2, avgPlace: 4.38 },
      notes: { core: "速八", nonsense: "x" }, exits: [{ when: { kind: "health", below: 30 }, stabilize: true }, { when: { kind: "nope" }, text: "?" }],
    }, { name: "空的" }], read, names, db, source);
    expect(drafts).toHaveLength(1);
    expect(drafts[0]!.guide).toMatchObject({
      id: draftId("k", 0), name: "双C", quality: "A", tempo: "fast8", patch: "19.1b", season: "2026.S19",
      units: [{ unit: "阿狸", star: 3, items: ["鬼索的狂暴之刃", "无尽之刃"], carry: true }, { unit: "盖伦" }, { unit: "格雷福斯" }],
      codes: { late: "C1" }, augments: { recommended: ["玻璃大炮"] }, statistics: { top4: 0.534, win: 0.102, avgPlace: 4.38 }, notes: { core: "速八" },
      exits: [{ when: { kind: "health", below: 30 }, stabilize: true }],
    });
    expect(drafts[0]!.guide.sources).toEqual([{ kind: "image", title: "图.png" }]);
    expect(drafts[0]!.doubts).toEqual([
      { unit: "阿狸", text: "「无尽之刃」本机没有读到，只有模型这么看" },
      { unit: "格雷福斯", text: "本机没有读到这个弈子，只有模型这么看" },
      { text: "阵容码里还有：蕾欧娜" },
      { unit: "格雷福斯", text: "阵容码里没有这个弈子" },
    ]);
    expect(problems).toEqual(["「双C」里这些名字本赛季没有，没有写进去：不存在的剑、德莱厄斯、没有的海克斯", "「空的」没有读出成型弈子，没有导入"]);
  });

  it("places units by the names on the board, and adds one the model left out", () => {
    const on = (text: string, row: number, column: number) => ({ text, score: 1, box: box((column - 1) * 100 + (row % 2 ? 0 : 50), (row - 1) * 80, 40, 20) });
    const more = { ...db, units: [...db.units, unit("zac", "扎克", 4, 6)] } as GameDatabase;
    const read = material([], { lines: [on("阿狸", 4, 1), on("盖伦", 1, 1), on("蕾欧娜", 1, 7), on("扎克", 2, 3), on("格雷福斯", 3, 2)] });
    const units = [{ unit: "阿狸", carry: true, at: [3, 1] }, { unit: "盖伦" }, { unit: "蕾欧娜" }, { unit: "扎克" }];
    const [draft] = toDrafts([{ name: "x", units }], read, namesOf(more), more, source).drafts;
    expect(draft!.guide.units).toEqual([
      { unit: "阿狸", carry: true, at: [4, 1] }, { unit: "盖伦", at: [1, 1] }, { unit: "蕾欧娜", at: [1, 7] }, { unit: "扎克", at: [2, 3] }, { unit: "格雷福斯", at: [3, 2] },
    ]);
    expect(draft!.doubts).toEqual([{ unit: "格雷福斯", text: "模型没有写，是按棋盘上的名字加的" }]);
  });

  it("settles by the board whose items they are", () => {
    const more = { ...db, units: [...db.units, unit("zac", "扎克", 4, 6)] } as GameDatabase;
    const spots: [string, number, number][] = [["阿狸", 4, 1], ["盖伦", 1, 1], ["蕾欧娜", 1, 7], ["扎克", 2, 3], ["格雷福斯", 3, 2]];
    const xy = (row: number, column: number) => [(column - 1) * 100 + (row % 2 ? 0 : 50), (row - 1) * 80] as const;
    const read = material([], {
      lines: spots.map(([text, r, c]) => ({ text, score: 1, box: box(...xy(r, c), 40, 20) })),
      icons: [{ itemId: "gb", box: box(xy(4, 1)[0], xy(4, 1)[1] + 22, 20, 20) }, { itemId: "ie", box: box(xy(4, 1)[0] + 20, xy(4, 1)[1] + 22, 20, 20) }, { itemId: "lw", box: box(xy(1, 1)[0] + 10, 22, 20, 20) }],
    });
    const units = [{ unit: "阿狸", carry: true }, { unit: "盖伦" }, { unit: "蕾欧娜", items: ["鬼索的狂暴之刃", "无尽之刃"] }, { unit: "扎克", items: ["最后的轻语", "无尽之刃"] }, { unit: "格雷福斯" }];
    const guide = toDrafts([{ name: "x", units }], read, namesOf(more), more, source).drafts[0]!.guide;
    expect((guide.units as { unit: string; items?: string[] }[]).map((u) => u.items ?? null))
      .toEqual([["鬼索的狂暴之刃", "无尽之刃"], ["最后的轻语"], null, ["最后的轻语", "无尽之刃"], null]);
  });

  it("gives items to the unit that has them on the board, not to the one that carries them early", () => {
    const more = { ...db, units: [...db.units, unit("zac", "扎克", 4, 6)] } as GameDatabase;
    const xy = (row: number, column: number) => [(column - 1) * 100 + (row % 2 ? 0 : 50), (row - 1) * 80] as const;
    const spots: [string, number, number][] = [["阿狸", 4, 1], ["盖伦", 1, 1], ["蕾欧娜", 1, 7], ["扎克", 2, 3], ["格雷福斯", 3, 2]];
    const set = (left: number, top: number) => ["gb", "ie", "lw"].map((itemId, i) => ({ itemId, box: box(left + i * 20, top, 20, 20) }));
    const read = material([], {
      lines: [...spots.map(([text, r, c]) => ({ text, score: 1, box: box(...xy(r, c), 40, 20) })),
        { text: "盖伦", score: 1, box: box(100, 600) }, { text: "阿狸", score: 1, box: box(300, 600) }],
      // On the board only two of the three were made out.
      icons: [...set(xy(4, 1)[0], xy(4, 1)[1] + 22).slice(0, 2), ...set(95, 622), ...set(295, 622)],
    });
    const items = ["鬼索的狂暴之刃", "无尽之刃", "最后的轻语"];
    const units = [{ unit: "阿狸", items, carry: true }, { unit: "盖伦", items }, { unit: "蕾欧娜" }, { unit: "扎克" }, { unit: "格雷福斯" }];
    const guide = toDrafts([{ name: "x", units }], read, namesOf(more), more, source).drafts[0]!.guide;
    expect((guide.units as { items?: string[] }[]).map((u) => u.items ?? null)).toEqual([items, null, null, null, null]);
  });

  it("gives the same id to the same place in the same source", () => {
    expect(draftId("a", 0)).toBe(draftId("a", 0));
    expect(draftId("a", 0)).not.toBe(draftId("a", 1));
    expect(draftId("a", 0)).toMatch(/^7\d{9}$/);
  });
});

describe("structure", () => {
  const reply = (text: string) => new Response(`data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\ndata: [DONE]\n\n`);
  const config = { baseUrl: "https://x", apiKey: "k", model: "m", thinking: false };

  it("gives the model the picture and what was read, with the names to use", () => {
    const [system, user] = buildImportMessages(material(["阿狸"], { icons: [{ itemId: "gb", box: box(1, 2) }] }), names);
    expect(system!.content).toContain("弈子：阿狸、盖伦、蕾欧娜、格雷福斯\n");
    const parts = user!.content as { type: string; text?: string }[];
    expect(parts.map((p) => p.type)).toEqual(["text", "text", "image_url"]);
    expect(parts[1]!.text).toContain("[1, 2, 40, 20] 鬼索的狂暴之刃");
  });

  it("waits a little and asks again when the service is busy", async () => {
    vi.useFakeTimers();
    const answers = [new Response("busy", { status: 503 }), reply("{\"lineups\":[{\"name\":\"x\"}]}")];
    const said = structure({ config, names, material: material([]), fetch: async () => answers.shift()! });
    await vi.runAllTimersAsync();
    expect((await said).lineups).toEqual([{ name: "x" }]);
    vi.useRealTimers();
    await expect(structure({ config, names, material: material([]), fetch: async () => new Response("no key", { status: 401 }) })).rejects.toThrow("401");
  });

  it("asks again when the connection was dropped", async () => {
    let asked = 0;
    const fetch = async () => {
      if (asked++ === 0) throw new TypeError("fetch failed");
      return reply("{\"lineups\":[{\"name\":\"x\"}]}");
    };
    expect((await structure({ config, names, material: material([]), fetch })).lineups).toEqual([{ name: "x" }]);
    await expect(structure({ config, names, material: material([]), fetch: async () => { throw new TypeError("fetch failed"); } })).rejects.toThrow("fetch failed");
  });

  it("asks again when the answer is not the JSON asked for", async () => {
    const answers = ["抱歉", "```json\n{\"lineups\":[{\"name\":\"x\"}]}\n```"];
    const said = await structure({ config, names, material: material([]), fetch: async () => reply(answers.shift()!) });
    expect(said.lineups).toEqual([{ name: "x" }]);
    expect(parseLineupsJson("{\"lineups\": 3}")).toBeNull();
    await expect(structure({ config, names, material: material([]), fetch: async () => reply("不行") })).rejects.toThrow("不是要求的格式");
  });
});

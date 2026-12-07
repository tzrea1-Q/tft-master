import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { normalize, parseTencentJs, type GameDatabase } from "@tft-master/data";
import { describe, expect, it } from "vitest";
import { checkFormat, parseAdvice } from "./advice.ts";
import { checkAdvice, mustRewrite } from "./check.ts";
import { renderSituation } from "./situation.ts";

const db = {
  version: { version: "", season: "", time: "" },
  traits: [],
  units: ["甲", "乙"].map((name, index) => ({
    id: index === 0 ? "a" : "b", name, chessId: "", image: "", cost: 1, inShop: true,
    traitIds: [], role: "",
    stats: { life: 0, armor: 0, spellBlock: 0, attack: 0, attackSpeed: 0, attackRange: 0, magic: 0, startMagic: 0 },
    skill: { name: "", description: "" },
  })),
  items: [{ id: "item", tencentId: "", type: "", name: "木剑", description: "<b>攻击</b><br />提高", image: "", recipe: ["wood", "iron"] }],
  augments: [],
} satisfies GameDatabase;

it("parses wrapped headings, standalone directives and citation prefixes", () => {
  const text = "**【指令】**　\n上甲\n**【理由】**\n　甲在场 [假设\n【展开】卖甲";
  expect(parseAdvice(text)).toEqual({ directive: "上甲", reasons: ["甲在场 [假设"], expand: "卖甲" });
  expect(checkFormat(text)).toMatchObject({ ok: true, directiveLength: 2, reasons: 1, citations: 1 });
  expect(checkFormat("【指令】　\n【理由】理由").ok).toBe(false);
});

it("renders the board, sources and item options", () => {
  const text = renderSituation({
    label: "2-1", phase: "planning",
    board: { units: [{ unitId: "a", star: 2, items: ["item"] }], source: "file", at: 0 },
    health: 100, standing: 1, gold: { value: 0, source: "screen" }, level: null,
    bench: [{ key: "b", unitId: "b", star: 1, status: "inferred" }],
    history: [], purchases: [], advice: { traits: [], matches: [], targetUnitIds: [] },
    options: { kind: "item", ids: ["item"] }, question: "给谁？",
  }, db, { formatTime: () => "01:02:03" });
  expect(text).toContain("- 场上弈子（来自对局文件，01:02:03 备战阶段开始时）：甲2★[木剑]");
  expect(text).toContain("- 金币：0（屏幕识别）");
  expect(text).toContain("- 备战席：乙1★（推断）");
  expect(text).toContain("- **木剑** [DB-装备]：攻击 提高（合成：wood + iron）");
});

it("validates concrete actions once and ignores expansion and item descriptions", () => {
  const advice = parseAdvice("【指令】把木剑给甲，甲做木剑，卖掉乙，把乙放上场。\n【理由】乙带木剑，木剑有攻击力，甲差六张三星。\n【展开】卖甲");
  const result = checkAdvice(advice, { board: { units: [{ unitId: "a", star: 2, items: ["item", "item", "item"] }] }, bench: [] }, db);
  expect(result.actions.map((action) => action.kind)).toEqual(["giveItem", "sell", "field", "copiesToStar"]);
  expect(result.problems.map((problem) => problem.code)).toEqual(["itemSlotsFull", "unitNotOwned"]);
  const replacement = checkAdvice(parseAdvice("【指令】拿木剑，给甲换掉铁剑。"), { board: null, bench: [] }, {
    ...db, items: [...db.items, { id: "other", tencentId: "", type: "", name: "铁剑", description: "", image: "", recipe: [] }],
  });
  expect(replacement.actions).toEqual([{ kind: "giveItem", unitId: "a", itemId: "item" }]);
});

it("does not count fielding an unowned unit as an error, and rewrites only for hard problems", () => {
  const holdings = { board: { units: [{ unitId: "a", star: 1, items: [] }] }, bench: [] };
  const field = checkAdvice(parseAdvice("【指令】上乙\n【理由】乙是关键"), holdings, db);
  expect(field.actions).toEqual([{ kind: "field", unitId: "b" }]);
  expect(field.problems).toEqual([]);
  expect(mustRewrite({ actions: [], problems: [{ code: "roleMismatch", message: "" }] })).toBe(false);
  expect(mustRewrite({ actions: [], problems: [{ code: "itemSlotsFull", message: "" }] })).toBe(true);
});

const root = process.env.TFTM_COACH_EVAL_ROOT ?? fileURLToPath(new URL("../../../", import.meta.url));
const prototypes = resolve(root, ".scratch/tft-agent/prototypes");
const packs = resolve(prototypes, "agent-advice-07/packs");
const outputs = resolve(prototypes, "llm-eval-22/outputs");
const cache = resolve(root, "data/cache/gtimg-2026-12-04");
const modes = ["non-thinking", "thinking"] as const;
const models = ["deepseek-flash", "deepseek-v4-pro"] as const;
const ids = Array.from({ length: 10 }, (_, i) => String(i + 1).padStart(2, "0"));
const packPath = (id: string) => resolve(packs, `situation-${id}.md`);
const outputFile = (mode: typeof modes[number], model: typeof models[number], id: string) =>
  `${model}${mode === "non-thinking" ? "-nothink" : ""}-${id}-r0.txt`;

describe.runIf(
  ids.every((id) => existsSync(packPath(id)) && modes.every((mode) => models.every((model) => existsSync(resolve(outputs, mode, outputFile(mode, model, id))))))
    && ["chess", "race", "job", "equip", "hex"].every((name) => existsSync(resolve(cache, `${name}.js`))),
)("local 22 evaluation", () => {
  it("flags full slots for the three non-thinking flash answers", () => {
    const read = (name: string) => parseTencentJs(readFileSync(resolve(cache, `${name}.js`), "utf8"));
    const database = normalize({ chess: read("chess"), race: read("race"), job: read("job"), equip: read("equip"), hex: read("hex") });
    for (const id of ids) {
      const pack = readFileSync(packPath(id), "utf8");
      const board = /^- 场上弈子[^：]*：(.*)$/m.exec(pack)?.[1];
      expect(board).toBeDefined();
      const units = board!.split("、").map((piece) => {
        const [, name, star, items] = /^(.+?)(\d+)★(?:\[([^\]]+)\])?$/.exec(piece)!;
        return {
          unitId: database.units.find((entry) => entry.name === name)?.id ?? name!,
          star: Number(star),
          items: items?.split("/").map((name) => database.items.find((entry) => entry.name === name)?.id ?? name) ?? [],
        };
      });
      for (const mode of modes) {
        const folder = resolve(outputs, mode);
        for (const model of models) {
          const file = outputFile(mode, model, id);
          const answer = parseAdvice(readFileSync(resolve(folder, file), "utf8"));
          const { problems } = checkAdvice(answer, { board: { units }, bench: [] }, database);
          if (process.env.TFTM_COACH_EVAL_REPORT) console.log(JSON.stringify({ file, problems }));
          if (Number(id) < 8 || model !== "deepseek-flash") continue;
          const full = problems.filter((problem) => problem.code === "itemSlotsFull");
          if (mode === "non-thinking") expect(full.some((problem) => problem.message.includes("薇恩")), file).toBe(true);
          else expect(full, file).toEqual([]);
        }
      }
    }
  });
});

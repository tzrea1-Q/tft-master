// The coach's knowledge (issue 22): the game database, the strategy
// library and the season's engine numbers, rendered as the Markdown
// sections the 07/22 prototypes used, keyed so `slice` can pick what a
// situation needs. Port of build_p07.py's knowledge.md section.
//
// Everything here is built at runtime from data fetched from Tencent and cached
// locally (issue 14); none of the rendered text is committed.

import { tempoOf } from "@tft-master/core";
import { itemById, type GameDatabase, type Lineup, type SeasonConfig } from "@tft-master/data";

export interface Knowledge {
  /** Unit display name -> table row (`| 名字 | 费用 | 羁绊 | 定位 | 技能简述 |`). */
  units: Map<string, string>;
  /** Trait name -> heading line plus one line per tier. */
  traits: Map<string, string[]>;
  /** Completed item name -> table row (`| 成装 | 合成 | 效果 |`). */
  items: Map<string, string>;
  /** Component summary line. */
  components: string;
  /** Lineup id -> heading line plus its bullet lines, the notes left out. */
  lineups: Map<string, string[]>;
  /** Lineup id -> its notes, one line each, by the part of the guide they are (issue 28). */
  notes: Map<string, Map<keyof Lineup["notes"], string>>;
  /** Section 5: engine numbers, with the heading. */
  assumptions: string[];
  /** Data version line for the header. */
  source: string;
}

/** build_p07.py's strip(): drop tags except <br>, turn <br> into spaces. */
export function stripHtml(s: string | undefined): string {
  return (s ?? "")
    .replace(/<(?!br)[^>]+>/g, "")
    .replace(/<br\s*\/?>/g, " ")
    .replaceAll("  ", " ")
    .trim();
}

// Python slices by code point; Chinese text is in the BMP, but be exact anyway.
const cut = (s: string, n: number) => [...s].slice(0, n).join("");
// Python's default str ordering (code points), not locale order.
const byCodePoint = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

function itemName(db: GameDatabase, id: string): string {
  return itemById(db, id)?.name ?? id;
}

function engineSection(config: SeasonConfig | null): string[] {
  const lines = ["## 5. 引擎参数 [假设]", ""];
  if (!config) return [...lines, "本赛季没有维护商店概率与卡池参数，不要做概率估算。", ""];
  const status = { official: "官方", "third-party": "第三方整理，未经官方核实", assumed: "假设" };
  lines.push(
    `以下数值来自人工维护的 ${config.season} 配置（${config.patch}，核对于 ${config.verifiedOn}）。引用商店概率、卡池或经济参数时必须注明「按假设参数估算」。`,
    "",
    `商店概率（${status[config.shopOdds.status]}）：`,
    "",
    "| 等级 | 1费 | 2费 | 3费 | 4费 | 5费 |",
    "|---|---|---|---|---|---|",
  );
  for (const [level, row] of Object.entries(config.shopOdds.byLevel)) {
    const disputed = config.shopOdds.disputed?.[level];
    const note = disputed ? `（有分歧，另一来源为 ${disputed.alternative.join("/")}）` : "";
    lines.push(`| ${level} | ${row.map((p) => `${p}%`).join(" | ")} |${note}`);
  }
  const pool = Object.entries(config.poolCopies.byCost)
    .map(([cost, v]) => `${cost}费 ${v.copies}`)
    .join("、");
  const e = config.economy;
  lines.push(
    "",
    `每种弈子卡池张数：${pool}。每次刷新 ${e.rerollCost} 金、${e.shopSlots} 格。计算时只扣除玩家自己持有的张数（乐观上限）。`,
    "",
    `利息：每 ${e.interest.perGold} 金 +1，上限 ${e.interest.max}。`,
    "",
  );
  return lines;
}

export function buildKnowledge(
  db: GameDatabase,
  lineups: readonly Lineup[],
  config: SeasonConfig | null,
): Knowledge {
  const traitById = new Map(db.traits.map((t) => [t.id, t]));
  const shop = db.units
    .filter((u) => u.inShop)
    .filter((u, i, all) => all.findIndex((x) => x.id === u.id) === i)
    .sort((a, b) => a.cost - b.cost || byCodePoint(a.name, b.name));

  const units = new Map<string, string>();
  for (const u of shop) {
    const names = (kind: "origin" | "class") =>
      u.traitIds.flatMap((id) => {
        const t = traitById.get(id);
        return t && t.kind === kind ? [t.name] : [];
      });
    const traits = `${names("origin").join(",")}/${names("class").join(",")}`;
    units.set(u.name, `| ${u.name} | ${u.cost} | ${traits} | ${u.role} | ${cut(stripHtml(u.skill.description), 90)} |`);
  }

  const used = new Set(shop.flatMap((u) => u.traitIds));
  const traits = new Map<string, string[]>();
  for (const t of db.traits) {
    if (!used.has(t.id)) continue;
    const levels = [...t.levels].sort((a, b) => a.count - b.count);
    traits.set(t.name, [
      `- **${t.name}**（档位 ${levels.map((l) => l.count).join("/")}）：${cut(stripHtml(t.description), 220)}`,
      ...levels.map((l) => `  - (${l.count}) ${cut(stripHtml(l.text), 160)}`),
    ]);
  }

  const components = db.items
    .filter((i) => i.type === "1")
    .map((i) => `${i.name}(${stripHtml(i.description)})`)
    .join("、");
  const items = new Map<string, string>();
  for (const i of db.items) {
    if (i.type !== "2" || i.recipe.length === 0) continue;
    const recipe = i.recipe.map((id) => itemName(db, id)).join(" + ");
    items.set(i.name, `| ${i.name} | ${recipe} | ${cut(stripHtml(i.description), 120)} |`);
  }

  const unitName = (id: string) => db.units.find((u) => u.id === id)?.name ?? id;
  const augmentName = (id: string) => db.augments.find((a) => a.id === id)?.name ?? id;
  const NOTES: [keyof Lineup["notes"], string][] = [
    ["core", "核心"],
    ["opening", "开局留牌"],
    ["early", "前期"],
    ["augments", "海克斯"],
    ["carousel", "选秀"],
    ["middle", "中期"],
    ["rolling", "D牌节奏"],
    ["stabilize", "稳血或升9"],
    ["endgame", "收尾"],
    ["items", "装备"],
    ["positioning", "站位"],
    ["matchups", "克制/强度"],
  ];
  // Which units are to be unlocked is the season's to say, not the guide's (issue 28).
  const locked = new Set(config?.unlocks.units.map((u) => u.unit) ?? []);
  const lineupLines = new Map<string, string[]>();
  const lineupNotes = new Map<string, Map<keyof Lineup["notes"], string>>();
  for (const l of lineups) {
    const board = l.units
      .map((u) => {
        const gear = u.items.length ? `[${u.items.map((id) => itemName(db, id)).join("/")}]` : "";
        return `${unitName(u.unitId)}${u.star}★${gear}${u.carry ? "(主C)" : ""}`;
      })
      .join("、");
    const pace = [...(l.pace?.levels ?? []).map((g) => `${g.round} 升 ${g.level} 级`), ...(l.pace?.rollAt ? [`${l.pace.rollAt} 级搜牌`] : [])];
    const stats = l.statistics?.games !== undefined && l.statistics.top4 !== undefined
      ? `统计 前四 ${Math.round(l.statistics.top4 * 100)}%／${l.statistics.games} 局` : "";
    const lines = [
      `### [攻略#${l.id}] ${l.name}（${[l.quality && `评级 ${l.quality}`, !l.quality && l.grade && `评级 ${l.grade}`, stats, l.author && `作者 ${l.author}`, l.updatedAt && `更新 ${l.updatedAt}`, l.stale && `待复核：${l.stale}`].filter(Boolean).join("，")}）`,
      `- 成型：${board}`,
      `- 节奏：${(config && tempoOf(l, config)?.name) ?? l.tempo}${pace.length ? `，${pace.join("，")}` : ""}`,
    ];
    if (l.boards.early.length) lines.push(`- 前期过渡：${l.boards.early.map(unitName).join("、")}`);
    if (l.boards.middle.length) lines.push(`- 中期过渡：${l.boards.middle.map(unitName).join("、")}`);
    const { enter } = l;
    const conditions = [...enter.units.map(unitName), ...enter.items.map((id) => itemName(db, id)), ...enter.augments.map((id) => `海克斯「${augmentName(id)}」`)];
    if (conditions.length || enter.text) lines.push(`- 适合玩的开局：${[enter.text && cut(enter.text, 200), conditions.join("、")].filter(Boolean).join("；")}`);
    if (l.needsAugment.length) lines.push(`- 必须有海克斯：${l.needsAugment.map(augmentName).join(" 或 ")}，没有就不要玩`);
    if (l.components.length) lines.push(`- 选秀散件优先级：${l.components.map((id) => itemName(db, id)).join(" > ")}`);
    for (const g of l.gear) {
      const names = (ids: readonly string[]) => ids.map((id) => itemName(db, id)).join("/");
      const kinds = [["神器", g.artifacts], ["光明装", g.radiants], ["转职", g.emblems]] as const;
      const options = [...g.sets.map((set) => names(set)), ...kinds.flatMap(([kind, ids]) => (ids.length ? [`${kind} ${names(ids)}`] : []))];
      lines.push(`- ${unitName(g.unitId)}的装备，按优先级：${options.join("；")}`);
    }
    const { recommended, alternatives } = l.augments;
    if (recommended.length || alternatives.length) {
      lines.push(`- 推荐海克斯：${recommended.map(augmentName).join("、")}；可替换：${alternatives.map(augmentName).join("、")}`);
    }
    const unlocks = [...new Set(l.units.map((u) => u.unitId))].filter((id) => locked.has(id));
    if (unlocks.length) lines.push(`- 需解锁弈子：${unlocks.map(unitName).join("、")}`);
    const notes = new Map<keyof Lineup["notes"], string>();
    for (const [key, label] of NOTES) {
      const text = stripHtml(l.notes[key]);
      if (text) notes.set(key, `- ${label}：${cut(text, 400)}`);
    }
    lineupLines.set(l.id, lines);
    lineupNotes.set(l.id, notes);
  }

  return {
    units,
    traits,
    items,
    components,
    lineups: lineupLines,
    notes: lineupNotes,
    assumptions: engineSection(config),
    source: `腾讯官方静态数据（版本 ${db.version.version}，${db.version.season}）`,
  };
}

/** The whole knowledge pack as one Markdown document (for inspection; prompts use `slice`). */
export function renderKnowledge(k: Knowledge): string {
  return [
    "# 知识包（数据库 + 攻略库样本 + 引擎假设）",
    "",
    `> 来源标注：[DB-弈子] [DB-羁绊] [DB-装备] [DB-海克斯] = ${k.source}；[攻略#id] = 阵容攻略（腾讯官方推荐，或玩家自己收录的）；[假设] = 未经核实的引擎参数。`,
    "",
    "## 1. 弈子 [DB-弈子]",
    "",
    "| 弈子 | 费用 | 羁绊 | 定位 | 技能简述 |",
    "|---|---|---|---|---|",
    ...k.units.values(),
    "",
    "## 2. 羁绊 [DB-羁绊]",
    "",
    ...[...k.traits.values()].flat(),
    "",
    "## 3. 装备 [DB-装备]",
    "",
    `散件：${k.components}`,
    "",
    "| 成装 | 合成 | 效果 |",
    "|---|---|---|",
    ...k.items.values(),
    "",
    "## 4. 官方阵容推荐（攻略库样本）",
    "",
    ...[...k.lineups.entries()].flatMap(([id, lines]) => [...lines, ...(k.notes.get(id)?.values() ?? []), ""]),
    ...k.assumptions,
  ].join("\n");
}

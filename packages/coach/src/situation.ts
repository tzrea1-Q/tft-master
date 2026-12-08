import { AUTO_QUESTION, type Piece, type Resolved, type ShopSlot } from "@tft-master/core";
import { itemById, unitById, type GameDatabase } from "@tft-master/data";
import { focusLines, mayChange } from "./focus.ts";
import type { SituationInput } from "./types.ts";

const phases = { planning: "备战阶段", combat: "战斗阶段", draft: "选秀阶段" };
const planStatuses = { open: "未定", leaning: "倾向，还可能换", settled: "已定", locked: "玩家锁定" };
const statuses = { confirmed: "已确认", inferred: "推断", unknown: "去向未知" };
const stat = (value: Resolved<number> | null, ...notes: (string | false | null | undefined)[]) =>
  value ? `${value.value}（${[value.source === "screen" ? "屏幕识别" : "手动录入", ...notes].filter(Boolean).join("，")}）` : "未知";
const strip = (text: string) => text.replace(/<br\s*\/?>/gi, " ").replace(/<[^>]+>/g, "").replaceAll("  ", " ").trim();

export function renderSituation(input: SituationInput, db: GameDatabase, opts: { formatTime(at: number): string }): string {
  const { board, advice, options } = input;
  const label = input.label ?? "未知";
  const name = (id: string) => unitById(db, id)?.name ?? id;
  const item = (id: string) => itemById(db, id)?.name ?? id;
  const traitNames = new Map(db.traits.map((t) => [t.id, t.name]));
  const shopSlot = (slot: ShopSlot) => {
    if (slot.kind !== "unit") return slot.kind === "empty" ? "（空）" : "（不是弈子）";
    const unit = unitById(db, slot.unitId);
    if (!unit) return slot.unitId;
    return `${unit.name}（${unit.cost} 费，${unit.traitIds.map((id) => traitNames.get(id) ?? id).join("/")}）`;
  };
  const verdict = (i: number) => {
    const slot = advice.shop?.[i];
    return slot ? `：引擎规则建议${slot.buy ? "买" : "不买"}（${slot.word}，已有 ${slot.owned} 张）` : "";
  };
  const { plan } = advice;
  const asked = input.question !== AUTO_QUESTION;
  // What is not listed does not tempt the coach to leave the plan.
  const matches = asked || plan.lineupId === null || mayChange(input.label, plan) ? advice.matches : advice.matches.filter((m) => m.lineupId === plan.lineupId);
  // The rest goes by the gold there will be.
  const todo = advice.todo.filter((t) => !input.beforeIncome || t.kind === "unlock" || t.kind === "survive");
  // The numbers of units already in hand would only distract.
  const needs = advice.needs.filter((need) => need.odds && !need.unlock).slice(0, 4);
  const percent = (p: number) => `${Math.round(p * 100)}%`;
  const augment = (id: string) => db.augments.find((a) => a.id === id)?.name ?? id;
  const cards = advice.moments.flatMap((m) => {
    if (m.kind === "augment") {
      return m.routes.map((r) => `海克斯卡（攻略#${r.lineupId}）：首选 ${r.first.map(augment).join("、")}${r.others.length ? `；备选 ${r.others.map(augment).join("、")}` : ""}`);
    }
    return m.kind === "carousel" ? `选秀卡：${m.components.map((c) => `${item(c.itemId)}${c.makes ? `（${name(c.makes.unitId)}的${item(c.makes.itemId)}）` : ""}`).join(" > ")}` : [];
  });
  const boardText = (units: Piece[]) => units.map((unit) =>
    `${name(unit.unitId)}${unit.star}★${unit.items.length ? `[${unit.items.map(item).join("/")}]` : ""}`,
  ).join("、");
  const source = board?.source === "manual" ? "手动录入" :
    board?.at != null ? `来自对局文件，${opts.formatTime(board.at)} 进入战斗时` : "来自对局文件";
  const roles = [...new Set(board?.units.map((unit) => unit.unitId))].map((id) =>
    `${name(id)}=${unitById(db, id)?.role ?? ""}`,
  );
  return [
    `# 局面：${label} 回合`, "",
    "> 这是一局真实对局中的一个时刻。你只知道下面列出的信息（以及知识包），不知道这局之后发生了什么。", "",
    "## 对局状态",
    `- 回合：${label}（${input.phase ? phases[input.phase] : "未知"}）`,
    board ? `- 场上弈子（${source}）：${boardText(board.units)}` : "- 场上弈子：未知",
    // The game file is written before each combat, so while planning it lags one combat behind.
    `- 血量：${input.health ?? "未知"}；当前名次：${input.standing ?? "未知"}${
      input.phase === "planning" && input.health !== null ? "（上一场战斗前，现在可能更低）" : ""}`,
    `- 金币：${stat(input.gold, input.beforeIncome && "备战开始前，还会加上回合收入")}`,
    `- 等级：${stat(input.level, input.xp && `经验 ${input.xp.have}/${input.xp.need}`)}`,
    `- 备战席：${input.bench.map((unit) => `${name(unit.unitId)}${unit.star}★（${statuses[unit.status]}）`).join("、") || "未知（用户未录入）"}`,
    "- 对手信息：对局中不使用", "",
    ...(input.shop ? ["## 商店（屏幕识别）", "", ...input.shop.map((slot, i) => `${i + 1}. ${shopSlot(slot)}${verdict(i)}`), ""] : []),
    "## 对局过程（对局记录）", "", "每次进入战斗时的场上弈子：",
    ...input.history.slice(-8).map((record) =>
      `- ${opts.formatTime(record.at)}（血量 ${record.health}）：${boardText(record.board)}`),
    "", `日志中的购买记录（共 ${input.purchases.length} 次，最近 15 次）：${input.purchases.slice(-15)
      .map((purchase) => `${opts.formatTime(purchase.at)} ${name(purchase.unitId)}`).join("；")}`,
    "", "## 引擎输出（确定性计算）", "", "当前羁绊（场上不同弈子计数）：",
    ...advice.traits.map((trait) => `- ${trait.name} ${trait.count}（档位 ${trait.tiers.join("/")}，已激活 ${trait.active || "无"}）`),
    "", "与攻略阵容的匹配度（场上弈子 ∩ 成型弈子 / 成型弈子数）：",
    ...matches.map((match) =>
      `- [攻略#${match.lineupId}] ${match.name}：${Math.round(match.ratio * 100)}%；已有 ${match.have.map(name).join("、") || "无"}；缺 ${match.missing.map(name).join("、")}`),
    ...(plan.lineupId ? ["", `本局计划（玩家看得到）：[攻略#${plan.lineupId}] ${plan.name}（${[planStatuses[plan.status], plan.tempo].filter(Boolean).join("，")}）${
      plan.next ? `；下一步：${plan.next}` : ""}。`] : []),
    ...(todo.length ? ["", `引擎给玩家的本回合提醒，你的指令不要和它矛盾：${todo.map((t) => t.text).join("；")}`] : []),
    ...(cards.length ? ["", "玩家已经看到的卡片，你的指令不要和它矛盾：", ...cards.map((c) => `- ${c}`)] : []),
    ...(needs.length ? ["", `按当前等级搜 [攻略#${plan.lineupId}] 的弈子（卡池没被抢时的估算，引用要标 [假设]）：`,
      ...needs.map(({ unitId, star, missing, odds }) =>
        `- ${name(unitId)}：差 ${missing} 张到 ${star}★，每次刷新 ${percent(odds!.perRefresh)} 出现，平均花 ${Math.round(odds!.expectedGold)} 金`)] : []),
    "", `场上弈子定位：${roles.join("；")}`, "",
    ...(options ? ["## 可选项", "", ...options.ids.map((id) => {
      if (options.kind === "augment") {
        const augment = db.augments.find((entry) => entry.id === id);
        return `- **${augment?.name ?? id}** [DB-海克斯]：${augment ? strip(augment.description) : "（数据库无此条）"}`;
      }
      const entry = itemById(db, id);
      const recipe = entry?.recipe.length ? `（合成：${entry.recipe.map(item).join(" + ")}）` : "";
      return `- **${entry?.name ?? id}** [DB-装备]：${entry ? strip(entry.description) : "（数据库无此条）"}${recipe}`;
    }), ""] : []),
    ...(asked ? [] : focusLines(input.label, plan)),
    "## 用户的问题", "", input.question, "",
  ].join("\n");
}

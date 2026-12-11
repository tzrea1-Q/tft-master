// What a planning phase is about (issue 23): every one has its own task for the
// coach, and only some are for changing the route.

import { AUGMENT_ROUNDS, canChangeRoute, orderOf, type PlanView } from "@tft-master/core";

const AUGMENT = "玩家面前有三个海克斯，你看不到是哪三个：从玩家看到的海克斯卡里点名优先拿的 2 个，再说都没有时怎么挑";
const CAROUSEL = "这场打完就是选秀：指令里点名先抢哪个散件，顺序和玩家看到的选秀卡一致，再说给谁做什么装备";

/** Cuts the thinking by a third, and the directive to length (research/22, S16). */
const BRIEF = "指令只写最要紧的一件事，30 字以内，不写回合编号。不用反复权衡，直接给结论。";

/** The task of one planning phase; null when the round is unknown. */
export function taskOf(label: string | null): string | null {
  if (!label) return null;
  const at = orderOf(label);
  if (at < 201) return "开局留牌：留哪些弈子和对子，先上谁。散件先不合成，不推荐成型阵容";
  if (AUGMENT_ROUNDS.includes(label)) {
    return `选海克斯。${AUGMENT}。${label === "2-1" ? "再用一条理由说开局更像哪条路线" : "再用一条理由说路线沿用还是换"}`;
  }
  if (label.endsWith("-3")) return `选秀。${CAROUSEL}`;
  if (at < 302) return "前期运营：上谁最强、留哪些对子，拼连胜还是存钱给一个明确的选择";
  if (at < 401) return "中期准备：为计划留哪些牌、还差什么解锁条件，按节奏存钱还是升级";
  if (at < 405) return "大搜：升级还是搜牌、搜谁、搜到什么程度停手，搜不到怎么办";
  if (at < 505) return "按血量选一个：花钱稳血，还是存钱升级";
  return "收尾补强：换下谁、补谁；攻略写了站位就提醒一句";
}

/** Whether the coach may suggest another route then. A route the player locked is theirs to leave. */
export const mayChange = (label: string | null, plan: PlanView) =>
  plan.status !== "locked" && plan.lineupId !== null && canChangeRoute(label);

/** The task and what goes for the route, for the situation. */
export function focusLines(label: string | null, plan: PlanView): string[] {
  const task = taskOf(label);
  const route = plan.lineupId === null ? "路线还没定，只在列出的攻略里推荐。"
    : mayChange(label, plan)
      ? "这回合可以换路线：只有列出的另一套明显更合适才换，换的话在最后另起一行写【换路线】攻略#编号；不换就不写这一行。"
    : "这回合不换路线，只在计划里给建议。";
  return ["## 这回合的任务", "", ...(task ? [`- 重点：${task}。`] : []), `- 路线：${route}`, `- ${BRIEF}`, ""];
}

type NoteKey = "core" | "opening" | "early" | "augments" | "carousel" | "middle" | "rolling" | "stabilize" | "endgame" | "items" | "positioning" | "matchups";

/**
 * The parts of a guide's notes the round's task needs (issue 28): what the
 * lineup wins by, and the moment's own. All of them when the round is unknown.
 */
export function notesFor(label: string | null): NoteKey[] | null {
  if (!label) return null;
  const at = orderOf(label);
  const keys: NoteKey[] = ["core"];
  if (AUGMENT_ROUNDS.includes(label)) keys.push("augments");
  if (label.endsWith("-3")) keys.push("carousel", "items");
  if (at < 201) keys.push("opening");
  else if (at < 301) keys.push("early");
  else if (at < 401) keys.push("middle", "matchups");
  else if (at < 405) keys.push("rolling", "matchups");
  else if (at < 505) keys.push("stabilize", "positioning");
  else keys.push("endgame", "positioning");
  return keys;
}

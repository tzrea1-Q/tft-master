// The facts as text: what the coach is given to write the review from (S26),
// and what a person reads to check them. Opponents are "对手 n" here, always:
// names never go to the model or into a report.

import type { Contest, EngineDb, EngineLineup, KeyReason, Piece, ReviewFacts, ReviewFrameView } from "@tft-master/core";

const WHY: Record<KeyReason, string> = { loss: "掉血多", change: "换了目标", streak: "连胜连败断了", window: "决策窗口" };
const MISSING = { screen: "没有屏幕识别（金币、等级未知）", augments: "没有录入海克斯", opponents: "没有对手的棋盘" };

export function renderFacts(facts: ReviewFacts, db: EngineDb, lineups: readonly EngineLineup[]): string {
  const unit = (id: string) => db.units.find((u) => u.id === id)?.name ?? id;
  const units = (ids: readonly string[]) => (ids.length ? ids.map(unit).join("、") : "无");
  const item = (id: string) => db.items.find((i) => i.id === id)?.name ?? id;
  const augment = (id: string) => db.augments?.find((a) => a.id === id)?.name ?? id;
  const lineup = (id: string | null) => (id ? `「${lineups.find((l) => l.id === id)?.name ?? id}」` : "无");
  const who = (n: number) => (n === 0 ? "我" : `对手 ${n}`);
  const at = (a: { label: string | null }) => `[${a.label ?? "?"}]`;
  const contest = (c: Contest) => {
    const keys = c.keys.map((k) => {
      const taken = k.others.reduce((s, o) => s + o.copies, 0);
      return `${unit(k.unitId)}：卡池 ${k.pool} 张，我 ${k.mine} 张，对手场上至少 ${taken} 张${k.others.length ? `（${k.others.map((o) => `${who(o.n)} ${o.copies}`).join("，")}）` : ""}`;
    });
    return [`在玩这套的对手：${c.rivals.length ? c.rivals.map(who).join("、") : "无"}`, ...keys];
  };

  const out: string[] = [];
  out.push(`# 本局：第 ${facts.placement ?? "?"} 名，打到 ${facts.lastLabel ?? "?"}`);
  if (facts.missing.length) out.push(`缺：${facts.missing.map((m) => MISSING[m]).join("；")}`);

  out.push("", "## 血量");
  out.push(facts.rounds.filter((r) => r.health !== null).map((r) => `${r.at.label} ${r.health}${r.result === "loss" ? `（-${r.lost}）` : ""}`).join("，"));

  const o = facts.opening;
  if (o) {
    out.push("", `## 开局条件 ${at(o.at)}`);
    out.push(`对子和两星：${o.pairs.length ? o.pairs.map((p) => `${unit(p.unitId)}×${p.copies}`).join("、") : "无"}`);
    if (o.items.length) out.push(`装备：${o.items.map(item).join("、")}`);
    if (o.augments.length) out.push(`海克斯：${o.augments.map(augment).join("、")}`);
    if (o.routes.length) out.push(`当时推荐：${o.routes.map((r) => `${lineup(r.lineupId)} ${r.score}${r.reasons.length ? `（${r.reasons.join("，")}）` : ""}`).join("；")}`);
  }

  const l = facts.lineup;
  out.push("", "## 定阵");
  out.push(`最终的阵容：${lineup(l.played)}${l.since ? `，从 ${l.since.label} 起` : ""}`);
  for (const c of l.changes) out.push(`${at(c.at)} 目标 ${c.from ? `${lineup(c.from)} → ` : ""}${lineup(c.to)}`);
  if (l.signal) {
    out.push(`${at(l.signal.at)} 当时看得到的撞车信号：`, ...contest(l.signal).map((s) => `  ${s}`));
  } else if (l.played) {
    out.push("当时看得到的：没有对手明显在玩这套");
  }
  if (l.better) {
    const b = l.better;
    out.push(`${at(b.at)} 当时可以转的：${lineup(b.lineupId)}，推荐度 ${b.score}（最终的阵容当时 ${b.playedScore}），没有对手在玩；能留下 ${units(b.keep)}，要卖掉 ${units(b.drop)}`);
  }
  if (l.later) out.push(`${at(l.later.at)} 事后才知道的：`, ...contest(l.later).map((s) => `  ${s}`));
  for (const e of l.exits ?? []) {
    out.push(`${at(e.at)} ${lineup(e.lineupId)}的${e.text.replace(/^攻略的/, "攻略写的")}；${e.taken ? "当时转了" : "当时没有转"}`);
  }
  if (l.lobby.length) {
    out.push("各家的结局：");
    for (const p of l.lobby) out.push(`  第 ${p.standing} 名 ${who(p.n)}：${p.lineupId ? lineup(p.lineupId) : "认不出阵容"}`);
  }

  out.push("", "## 关键回合");
  for (const k of facts.keyRounds) {
    const d = k.did;
    const did = [
      d.bought.length ? `买了 ${units(d.bought)}` : "",
      d.skipped.length ? `必买没买 ${units(d.skipped)}` : "",
      d.added.length ? `上场 ${units(d.added)}` : "",
      d.removed.length ? `下场 ${units(d.removed)}` : "",
      d.starred.length ? `升星 ${units(d.starred)}` : "",
      d.level[0] !== null && d.level[1] !== null ? (d.level[1] > d.level[0] ? `升到 ${d.level[1]} 级` : `没升级（${d.level[1]} 级）`) : "",
      d.gold[1] !== null ? `剩 ${d.gold[1]} 金` : "",
      d.lineup[0] !== d.lineup[1] && d.lineup[1] ? `目标改成 ${lineup(d.lineup[1])}` : "",
    ].filter(Boolean);
    out.push(`${at(k.at)} ${k.why.map((w) => WHY[w]).join("、")}${k.lost ? `，这回合掉 ${k.lost} 血` : ""}`);
    out.push(`  做了：${did.length ? did.join("，") : "没有变化"}`);
    if (k.said.todo.length) out.push(`  引擎当时说：${k.said.todo.join("；")}`);
    if (k.said.mustBuy.length) out.push(`  商店当时标必买：${units(k.said.mustBuy)}`);
    if (k.said.coach.length) out.push(`  教练当时说：${k.said.coach.join("；")}`);
  }
  return out.join("\n");
}

/** One round in full, for a question about it: the player's board and what was said, everyone else's board. */
export function renderFrame(frame: ReviewFrameView, db: EngineDb, lineups: readonly EngineLineup[]): string {
  const unit = (id: string) => db.units.find((u) => u.id === id)?.name ?? id;
  const item = (id: string) => db.items.find((i) => i.id === id)?.name ?? id;
  const board = (units: readonly Piece[]) => (units.length
    ? units.map((u) => `${unit(u.unitId)}${u.star}★${u.items.length ? `（${u.items.map(item).join("、")}）` : ""}`).join("、")
    : "空");
  const lineup = lineups.find((l) => l.id === frame.lineupId)?.name;
  const me = [
    frame.health !== null ? `${frame.health} 血` : null,
    frame.level !== null ? `${frame.level} 级` : null,
    frame.gold !== null ? `${frame.gold} 金` : null,
    lineup ? `目标「${lineup}」` : null,
  ].filter(Boolean).join("，");
  const out = [`## [${frame.at.label ?? "?"}] 这回合的详情`, `我：${me}`, `  场上：${board(frame.board)}`];
  if (frame.bench.length) out.push(`  备战席：${frame.bench.map((b) => `${unit(b.unitId)}${b.star}★`).join("、")}`);
  if (frame.todo.length) out.push(`  引擎当时说：${frame.todo.join("；")}`);
  for (const c of frame.coach) if (c.directive) out.push(`  教练当时说：${c.directive}`);
  for (const o of frame.opponents ?? []) out.push(`对手 ${o.n}：${o.health} 血，场上：${board(o.board)}`);
  return out.join("\n");
}

/** Rounds a question may bring in full. */
const ROUNDS_ASKED = 3;

/**
 * What the coach goes by to answer a question about a game (S27): the facts, the diagnosis if
 * written, and in full the rounds the question names ("4-2" or "[4-2]"), at most three.
 */
export function renderQuestionContext(o: {
  facts: ReviewFacts;
  /** The round in full, by planning-phase index; null if the record has none. */
  frame: (roundIndex: number) => ReviewFrameView | null;
  notes: { diagnosis: readonly string[]; lessons: readonly string[] } | null;
  question: string;
  db: EngineDb;
  lineups: readonly EngineLineup[];
}): string {
  const labels = [...new Set([...o.question.matchAll(/(\d)\s*-\s*(\d)/g)].map((m) => `${m[1]}-${m[2]}`))];
  const rounds = labels.flatMap((label) => o.facts.rounds.find((r) => r.at.label === label) ?? []).slice(0, ROUNDS_ASKED);
  return [
    renderFacts(o.facts, o.db, o.lineups),
    ...(o.notes ? ["", "## 诊断", ...o.notes.diagnosis.map((d) => `- ${d}`), "## 教训", ...o.notes.lessons.map((l) => `- ${l}`)] : []),
    ...rounds.flatMap((r) => {
      const frame = o.frame(r.at.roundIndex);
      return frame ? ["", renderFrame(frame, o.db, o.lineups)] : [];
    }),
  ].join("\n");
}

// Regression eval (issue 22, S6): run the coach over the 07 situations and
// report latency, format compliance and engine-check hits next to the
// research/22 baseline. The packs and the Tencent data stay local.

import type { Holdings, Piece } from "@tft-master/core";
import type { GameDatabase } from "@tft-master/data";
import type { Answer } from "./answer.ts";

/** Own board from a pack's 场上弈子 line, e.g. "薇恩2★[无尽之刃/最后的轻语]、纳尔2★". */
export function holdingsFromPack(pack: string, db: GameDatabase): Holdings {
  const line = /^- 场上弈子[^：]*：(.*)$/m.exec(pack)?.[1] ?? "";
  const units: Piece[] = line
    .split("、")
    .flatMap((piece) => {
      const m = /^(.+?)(\d+)★(?:\[([^\]]+)\])?$/.exec(piece.trim());
      if (!m) return [];
      const [, name, star, items] = m;
      return [{
        unitId: db.units.find((u) => u.name === name)?.id ?? name!,
        star: Number(star),
        items: items ? items.split("/").map((n) => db.items.find((i) => i.name === n)?.id ?? n) : [],
      }];
    });
  return { board: { units }, bench: [] };
}

export interface EvalRow {
  id: string;
  answer: Answer | null;
  error: string | null;
}

export interface Baseline {
  label: string;
  ttft: [number, number];
  total: [number, number];
  outputTokens: number;
  format: string;
}

/** research/22, measured 2026-12-05 with run_eval.py. */
export const BASELINES: Record<"thinking" | "nothink", Baseline> = {
  thinking: { label: "flash 思考（research/22）", ttft: [8.0, 18.7], total: [9.4, 20.1], outputTokens: 1399, format: "10/10" },
  nothink: { label: "flash 不思考（research/22）", ttft: [1.0, 1.1], total: [2.4, 2.6], outputTokens: 218, format: "10/10" },
};

const median = (xs: number[]) => {
  if (xs.length === 0) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
};
const max = (xs: number[]) => (xs.length ? Math.max(...xs) : NaN);
const sec = (ms: number) => (Number.isFinite(ms) ? (ms / 1000).toFixed(1) : "—");

export interface Summary {
  runs: number;
  errors: number;
  ttftMs: [number, number];
  totalMs: [number, number];
  outputTokens: number;
  formatOk: number;
  /** Answers whose first version the engine objected to, by problem code. */
  checkHits: Record<string, number>;
  answersWithHits: number;
  rewrites: number;
  rewritesPassed: number;
  /** End-to-end time of answers that needed a rewrite (first + rewrite), ms. */
  rewriteTotalMs: [number, number];
}

/** Statistics over the first answers (comparable with research/22) plus the rewrite step. */
export function summarize(rows: EvalRow[]): Summary {
  const ok = rows.flatMap((r) => (r.answer ? [r.answer] : []));
  const firsts = ok.map((a) => a.first);
  const ttft = firsts.flatMap((f) => (f.chat.ttftMs === null ? [] : [f.chat.ttftMs]));
  const total = firsts.map((f) => f.chat.totalMs);
  const checkHits: Record<string, number> = {};
  for (const f of firsts) for (const p of f.check.problems) checkHits[p.code] = (checkHits[p.code] ?? 0) + 1;
  const rewritten = ok.filter((a) => a.rewrite);
  return {
    runs: rows.length,
    errors: rows.length - ok.length,
    ttftMs: [median(ttft), max(ttft)],
    totalMs: [median(total), max(total)],
    outputTokens: median(firsts.flatMap((f) => (f.chat.usage?.completionTokens == null ? [] : [f.chat.usage.completionTokens]))),
    formatOk: firsts.filter((f) => f.format.ok).length,
    checkHits,
    answersWithHits: firsts.filter((f) => f.check.problems.length > 0).length,
    rewrites: rewritten.length,
    rewritesPassed: rewritten.filter((a) => a.shown === a.rewrite).length,
    rewriteTotalMs: [
      median(rewritten.map((a) => a.first.chat.totalMs + a.rewrite!.chat.totalMs)),
      max(rewritten.map((a) => a.first.chat.totalMs + a.rewrite!.chat.totalMs)),
    ],
  };
}

/** Markdown report: one line per situation, then the summary next to the baseline. */
export function report(model: string, rows: EvalRow[], baseline: Baseline): string {
  const s = summarize(rows);
  const lines = [
    `# 评测：${model}（07 的 ${rows.length} 个局面）`,
    "",
    "| 局面 | 首字 | 完成 | 输出 token | 缓存命中 | 格式 | 引擎校验（首答） | 重写 |",
    "|---|---|---|---|---|---|---|---|",
  ];
  for (const r of rows) {
    if (!r.answer) {
      lines.push(`| ${r.id} | 出错：${r.error ?? ""} ||||||| `);
      continue;
    }
    const f = r.answer.first;
    const problems = f.check.problems.map((p) => p.message).join("；") || "—";
    const rewrite = r.answer.rewrite
      ? `${r.answer.shown === r.answer.rewrite ? "通过" : "仍有问题"}（+${sec(r.answer.rewrite.chat.totalMs)}s）`
      : "—";
    lines.push(
      `| ${r.id} | ${sec(f.chat.ttftMs ?? NaN)}s | ${sec(f.chat.totalMs)}s | ${f.chat.usage?.completionTokens ?? "—"} | ${f.chat.usage?.cacheHitTokens ?? "—"} | ${f.format.ok ? "✓" : "✗"} | ${problems} | ${rewrite} |`,
    );
  }
  const hits = Object.entries(s.checkHits).map(([code, n]) => `${code} ${n}`).join("、") || "无";
  lines.push(
    "",
    "| 配置 | 首字中位（最大） | 完成中位（最大） | 输出 token 中位 | 格式合规 |",
    "|---|---|---|---|---|",
    `| ${model}（本次） | ${sec(s.ttftMs[0])}s（${sec(s.ttftMs[1])}s） | ${sec(s.totalMs[0])}s（${sec(s.totalMs[1])}s） | ${Number.isFinite(s.outputTokens) ? s.outputTokens : "—"} | ${s.formatOk}/${s.runs - s.errors} |`,
    `| ${baseline.label} | ${baseline.ttft[0]}s（${baseline.ttft[1]}s） | ${baseline.total[0]}s（${baseline.total[1]}s） | ${baseline.outputTokens} | ${baseline.format} |`,
    "",
    `引擎校验命中：${s.answersWithHits}/${s.runs - s.errors} 个首答有问题（${hits}）。`,
    `后台重写：${s.rewrites} 次，${s.rewritesPassed} 次通过校验；含重写的端到端耗时中位 ${sec(s.rewriteTotalMs[0])}s（最大 ${sec(s.rewriteTotalMs[1])}s）。`,
    s.errors ? `出错：${s.errors} 次。` : "",
  );
  return lines.join("\n");
}

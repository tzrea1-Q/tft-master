// pnpm review:games [--only game10,game12] [--guides] [--llm [--ask "<question>" …]] [--no-thinking] [--out <dir>]
// Plays recorded games (data/games, local only) through the session into a
// game record, as the app records a game, and writes the review facts of each
// (issue 26, S24) for a person to check: <game>.md is what the coach is given,
// opponents as "对手 n". With --llm the review coach (S26) also writes each
// game's diagnosis to <game>.review.md, with the key in ~/.config/tft-master/llm.env;
// each --ask is then asked about every game in turn, as on the review page (S27), into <game>.chat.md.

import type { StateEvent } from "@tft-master/core";
import { loadCachedDatabase, loadLibrary, seasonConfig } from "@tft-master/data";
import { GameRecordStore } from "@tft-master/record";
import { askReview, DEEPSEEK_FLASH_PEAK, metered, parseLlmEnv, totalCost, writeReview, type LlmConfig } from "@tft-master/coach";
import type { ReviewFacts, ReviewFrameView } from "@tft-master/core";
import { frameView, renderFacts, renderQuestionContext, reviewFacts } from "@tft-master/review";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { recordedEvents } from "./recorded.ts";
import { Recorder } from "./recorder.ts";
import { Session } from "./session.ts";

const repo = fileURLToPath(new URL("../../../", import.meta.url));
const argv = process.argv.slice(2);
const flag = (name: string) => {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
};
const home = join(homedir(), ".cache", "tft-master");
const cached = await loadCachedDatabase(join(home, "data-cache"));
if (!cached) throw new Error("No game data cached: start the app or the dev server once");
const { db, lineupsRaw } = cached;
// --guides: the user's libraries, as the app finds them (the old guides/ folder is moved in first).
const own = argv.includes("--guides");
const library = await loadLibrary({ db, lineupsRaw, librariesDir: own ? join(home, "libraries") : null, guidesDir: own ? join(home, "guides") : null });
const season = seasonConfig(db.version.season);
if (!season) throw new Error(`No season config for ${db.version.season}`);
const only = flag("--only")?.split(",");
const gamesDir = join(repo, "data/games");
const games = readdirSync(gamesDir).filter((g) => !only || only.some((name) => g.endsWith(name))).sort();
const outDir = flag("--out") ?? join(repo, "data/review", `facts-${new Date().toISOString().replace(/\D/g, "").slice(0, 14)}`);
mkdirSync(outDir, { recursive: true });

const name = (id: string | null) => (id ? library.lineups.find((l) => l.id === id)?.name ?? id : "-");
const written: { game: string; facts: ReviewFacts; factsText: string; frame: (roundIndex: number) => ReviewFrameView | null }[] = [];
const questions = argv.flatMap((a, i) => (argv[i - 1] === "--ask" ? [a] : []));
const lines = ["| 局 | 名次 | 最终阵容 | 换目标 | 撞车信号 | 当时可转 | 事后 | 关键回合 | 缺 |", "|---|---|---|---|---|---|---|---|---|"];
for (const game of games) {
  let clock = 0;
  const session = new Session({ now: () => clock });
  session.setData(db, library, season);
  const store = new GameRecordStore(":memory:");
  const recorder = new Recorder({ session, store, source: "replay" });
  const { selfPuuid, events } = recordedEvents(join(gamesDir, game), game, db);
  recorder.setSelf(selfPuuid);
  let screen: StateEvent | null = null;
  for (const { event, raw } of events) {
    clock = event.at;
    if (event.type === "screen") {
      screen = event;
      continue;
    }
    // The app reads the screen all the time; what it shows last is what it shows here.
    if (event.type === "phaseEnd" && screen) session.apply({ ...screen, at: clock });
    if (event.type === "phaseEnd") screen = null;
    if (raw) recorder.rawSnapshot(raw);
    session.apply(event);
  }
  const gameId = recorder.currentGameId!;
  const facts = reviewFacts({
    game: store.game(gameId)!, frames: store.frames(gameId), events: store.events(gameId), lineups: library.lineups, season, db,
  });
  const factsText = renderFacts(facts, db, library.lineups);
  const frames = store.frames(gameId);
  written.push({ game, facts, factsText, frame: (roundIndex) => frameView(frames, roundIndex, selfPuuid) });
  writeFileSync(join(outDir, `${game}.md`), factsText + "\n");
  const { lineup: l } = facts;
  lines.push(`| ${[
    game, facts.placement ?? "?", name(l.played), l.changes.length,
    l.signal ? `${l.signal.at.label}（${l.signal.rivals.length} 家）` : "-",
    l.better ? `${name(l.better.lineupId)}` : "-",
    l.later ? `${l.later.at.label}（${l.later.rivals.length} 家）` : "-",
    facts.keyRounds.map((k) => k.at.label).join(" "),
    facts.missing.join(","),
  ].join(" | ")} |`);
}
if (argv.includes("--llm")) await writeReviews();
writeFileSync(join(outDir, "report.md"), lines.join("\n") + "\n");
console.log(`${lines.join("\n")}\n\n${outDir}`);

/** Asks the questions about one game in turn, each with the earlier ones, as the review page does. */
async function ask(
  game: string, facts: ReviewFacts, frame: (roundIndex: number) => ReviewFrameView | null,
  notes: { diagnosis: string[]; lessons: string[] }, config: LlmConfig,
): Promise<void> {
  const history: { question: string; answer: string }[] = [];
  const out: string[] = [];
  for (const question of questions) {
    const given = renderQuestionContext({ facts, frame, notes, question, db, lineups: library.lineups });
    const t0 = performance.now();
    const r = await askReview({ config, facts, given, question, history: history.slice(-3), db });
    history.push({ question, answer: r.text });
    out.push(`问：${question}（${((performance.now() - t0) / 1000).toFixed(1)} 秒${r.runs.length > 1 ? "，重写过" : ""}）`, r.text,
      ...r.problems.map((p) => `- 对不上：${p.message}`), "");
  }
  writeFileSync(join(outDir, `${game}.chat.md`), out.join("\n"));
}

async function writeReviews(): Promise<void> {
  const env = parseLlmEnv(readFileSync(join(homedir(), ".config/tft-master/llm.env"), "utf8"));
  if (!env.apiKey || !env.baseUrl || !env.model) throw new Error("No LLM key in ~/.config/tft-master/llm.env");
  const config: LlmConfig = { baseUrl: env.baseUrl, apiKey: env.apiKey, model: env.model, thinking: !argv.includes("--no-thinking") };
  const rows = ["", "| 局 | 首次问题 | 重写后 | 首字（秒） | 完成（秒） | 输入 / 输出 token | 成本（元） |", "|---|---|---|---|---|---|---|"];
  const done: { seconds: number; yuan: number; rewritten: boolean; left: number }[] = [];
  const results = await Promise.all(written.map(async ({ game, facts, factsText, frame }) => {
    try {
      const meter = metered();
      const r = await writeReview({ config, facts, factsText, db, fetch: meter.fetch });
      await new Promise((resolve) => setTimeout(resolve, 50));
      const yuan = totalCost(meter.usages, DEEPSEEK_FLASH_PEAK).yuan;
      if (questions.length) await ask(game, facts, frame, r.shown.notes, config);
      const runs = [r.first, ...(r.rewrite ? [r.rewrite] : [])];
      const seconds = (ms: number | null) => (ms === null ? "-" : (ms / 1000).toFixed(1));
      const tokens = runs.reduce((s, x) => [s[0]! + (x.chat.usage?.promptTokens ?? 0), s[1]! + (x.chat.usage?.completionTokens ?? 0)], [0, 0]);
      writeFileSync(join(outDir, `${game}.review.md`), [
        r.shown.chat.text.trim(), "",
        ...(r.shown.problems.length ? ["对不上的地方：", ...r.shown.problems.map((p) => `- ${p.message}`)] : []),
        ...(r.rewrite ? ["", "首次回答（被要求重写）：", r.first.chat.text.trim(), ...r.first.problems.map((p) => `- ${p.message}`)] : []),
      ].join("\n") + "\n");
      const totalMs = runs.reduce((s, x) => s + x.chat.totalMs, 0);
      done.push({ seconds: totalMs / 1000, yuan, rewritten: Boolean(r.rewrite), left: r.shown.problems.length });
      return `| ${[game, r.first.problems.length, r.rewrite ? r.rewrite.problems.length : "-", seconds(r.first.chat.ttftMs),
        seconds(totalMs), `${tokens[0]} / ${tokens[1]}`, yuan.toFixed(4)].join(" | ")} |`;
    } catch (error) {
      return `| ${game} | 出错：${String(error)} | | | | | |`;
    }
  }));
  const sorted = (xs: number[]) => [...xs].sort((a, b) => a - b);
  const mid = (xs: number[]) => sorted(xs)[Math.floor(xs.length / 2)] ?? NaN;
  lines.push(...rows, ...results.sort(), "",
    `合计 ${done.length} 局：完成中位 ${mid(done.map((d) => d.seconds)).toFixed(1)} 秒（最长 ${Math.max(...done.map((d) => d.seconds)).toFixed(1)}），` +
      `重写 ${done.filter((d) => d.rewritten).length} 局，显示的诊断仍对不上 ${done.filter((d) => d.left).length} 局；` +
      `成本（${DEEPSEEK_FLASH_PEAK.label}）每局中位 ${mid(done.map((d) => d.yuan)).toFixed(4)} 元，合计 ${done.reduce((s, d) => s + d.yuan, 0).toFixed(3)} 元。`);
}

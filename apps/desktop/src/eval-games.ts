// pnpm eval:games [--only game10,game12] [--guides] [--jobs 4] [--out <dir>]
// Plays recorded games (data/games, local only) through the session and the
// coach, as fast as the model answers, and reports whether the coach keeps to
// one lineup. Unlike `pnpm eval`, whose situations are fixed text, this goes
// through everything the app does. Asks a real LLM, about 25 times a game, with
// the key from ~/.config/tft-master/llm.env. At most --jobs games at a time
// (default 4: more ran into the account's rate limit in S17); each request is
// metered for the cost table.

import type { CoachView, StateEvent } from "@tft-master/core";
import { checkFormat, DEEPSEEK_FLASH_PEAK, metered, totalCost } from "@tft-master/coach";
import { loadCachedDatabase, loadLibrary, seasonConfig } from "@tft-master/data";
import { mkdirSync, mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Coach } from "./coach.ts";
import { recordedEvents } from "./recorded.ts";
import { SettingsStore } from "./llm-settings.ts";
import { Session } from "./session.ts";

const repo = fileURLToPath(new URL("../../../", import.meta.url));
const argv = process.argv.slice(2);
const flag = (name: string) => {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
};
const home = join(homedir(), ".cache", "tft-master");
const cacheDir = join(home, "data-cache");
const cached = await loadCachedDatabase(cacheDir);
if (!cached) throw new Error(`No game data in ${cacheDir}: start the app or the dev server once`);
const { db, lineupsRaw } = cached;
// --guides: the user's libraries, as the app finds them (the old guides/ folder is moved in first).
const own = argv.includes("--guides");
const library = await loadLibrary({ db, lineupsRaw, librariesDir: own ? join(home, "libraries") : null, guidesDir: own ? join(home, "guides") : null });
const only = flag("--only")?.split(",");
const gamesDir = join(repo, "data/games");
const games = readdirSync(gamesDir).filter((g) => !only || only.some((name) => g.endsWith(name))).sort();
const out = flag("--out") ?? join(repo, "data/eval", `games-${new Date().toISOString().replace(/\D/g, "").slice(0, 14)}`);
mkdirSync(out, { recursive: true });

const jobs = Math.max(1, Number(flag("--jobs") ?? 4));

interface Said { label: string; plan: string | null; cited: string[]; coach: CoachView }
interface Played { said: Said[]; requests: number; cost: ReturnType<typeof totalCost> }

async function play(game: string): Promise<Played> {
  const dir = join(gamesDir, game);
  let clock = 0;
  const session = new Session({ now: () => clock });
  const meter = metered();
  const coach = new Coach({
    session, autoAskAllowed: true, fetch: meter.fetch,
    store: new SettingsStore(mkdtempSync(join(tmpdir(), "tftm-eval-")), null, join(homedir(), ".config/tft-master/llm.env")),
  });
  if (!coach.configured) throw new Error("No LLM key in ~/.config/tft-master/llm.env");
  session.setData(db, library, seasonConfig(db.version.season));
  coach.setData(db, library.lineups);
  let shown: CoachView | null = null;
  session.subscribe((m) => {
    if (m.type === "coach") shown = m.coach;
  });

  const said: Said[] = [];
  let screen: StateEvent | null = null;
  for (const { event } of recordedEvents(dir, game, db).events) {
    clock = event.at;
    if (event.type === "screen") screen = event;
    if (event.type === "phaseEnd") {
      // The app reads the screen all the time; what it shows last is what it shows here.
      if (screen) session.apply({ ...screen, at: clock });
      screen = null;
    }
    session.apply(event);
    if (event.type !== "phaseEnd" && event.type !== "fileBoard") continue;
    if (event.type === "fileBoard" && event.health <= 0) break;
    await coach.idle();
    const view = shown as CoachView | null;
    if (!view?.label || view.id === said.at(-1)?.coach.id) continue;
    const cited = [...view.text.matchAll(/攻略#(\d+)/g)].map((m) => m[1]!);
    said.push({ label: view.label, plan: session.record().advice.plan.lineupId, cited, coach: view });
    console.log(`${game} ${view.label} ${view.totalSeconds?.toFixed(0)}s ${view.directive ?? view.error}`);
  }
  coach.stop();
  // Let the meter read the end of streams the coach stopped reading.
  await new Promise((r) => setTimeout(r, 200));
  return { said, requests: meter.requests, cost: totalCost(meter.usages, DEEPSEEK_FLASH_PEAK) };
}

const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] ?? NaN;
const quantile = (xs: number[], q: number) => [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(xs.length * q))] ?? NaN;
const changes = (ids: string[]) => ids.filter((id, i) => i > 0 && id !== ids[i - 1]).length;
const lines = [
  "| 局 | 回答 | 定方向后引用的首个阵容切换 | 计划切换 | 与计划不同 | 首字中位 | 完成中位（最大） | 格式合规 | 有校验问题 | 快速回答 | 出错 | 请求 | 成本（元） |",
  "|---|---|---|---|---|---|---|---|---|---|---|---|---|",
];
const results: { game: string; played: Played }[] = [];
const queue = [...games];
await Promise.all(Array.from({ length: Math.min(jobs, games.length) }, async () => {
  for (let game = queue.shift(); game; game = queue.shift()) {
    const played = await play(game);
    writeFileSync(join(out, `${game}.json`), JSON.stringify(played, null, 1));
    results.push({ game, played });
  }
}));
results.sort((a, b) => a.game.localeCompare(b.game));
for (const { game, played: { said, requests, cost } } of results) {
  const ok = said.filter((s) => !s.coach.error);
  const total = ok.map((s) => s.coach.totalSeconds ?? NaN);
  lines.push(`| ${[
    game, said.length,
    changes(ok.flatMap((s) => (s.plan ? s.cited.slice(0, 1) : []))),
    changes(said.flatMap((s) => s.plan ?? [])),
    ok.filter((s) => s.plan && s.cited[0] && s.cited[0] !== s.plan).length,
    median(ok.map((s) => s.coach.firstTokenSeconds ?? NaN)).toFixed(1), `${median(total).toFixed(1)}（${Math.max(...total).toFixed(1)}）`,
    `${ok.filter((s) => checkFormat(s.coach.text).ok).length}/${ok.length}`,
    ok.filter((s) => s.coach.problems.length || s.coach.rewritten).length, ok.filter((s) => s.coach.quick).length, said.length - ok.length,
    requests, cost.yuan.toFixed(3),
  ].join(" | ")} |`);
}

// All answers together.
const all = results.flatMap((r) => r.played.said);
const ok = all.filter((s) => !s.coach.error);
const first = ok.flatMap((s) => (s.coach.firstTokenSeconds === null ? [] : [s.coach.firstTokenSeconds]));
const done = ok.flatMap((s) => (s.coach.totalSeconds === null ? [] : [s.coach.totalSeconds]));
const spent = results.map((r) => r.played.cost);
const yuan = spent.reduce((s, c) => s + c.yuan, 0);
const seconds = (xs: number[]) => `${median(xs).toFixed(1)} / ${quantile(xs, 0.9).toFixed(1)} / ${Math.max(...xs).toFixed(1)}`;
lines.push(
  "",
  "| 合计 | 值 |",
  "|---|---|",
  `| 局数 / 回答 / 出错 | ${results.length} / ${all.length} / ${all.length - ok.length} |`,
  `| 首字（秒，中位 / 90% / 最大） | ${seconds(first)} |`,
  `| 完成（秒，中位 / 90% / 最大） | ${seconds(done)} |`,
  `| 格式合规 | ${ok.filter((s) => checkFormat(s.coach.text).ok).length}/${ok.length} |`,
  `| 显示的回答仍有校验问题 | ${ok.filter((s) => s.coach.problems.length).length}/${ok.length} |`,
  `| 重写过 | ${ok.filter((s) => s.coach.rewritten).length}/${ok.length} |`,
  `| 转成快速回答 | ${ok.filter((s) => s.coach.quick).length}/${ok.length} |`,
  `| 请求 | ${results.reduce((s, r) => s + r.played.requests, 0)} |`,
  `| token：输入（缓存命中）/ 输出 | ${spent.reduce((s, c) => s + c.prompt, 0)}（${spent.reduce((s, c) => s + c.cacheHit, 0)}）/ ${spent.reduce((s, c) => s + c.output, 0)} |`,
  `| 成本（${DEEPSEEK_FLASH_PEAK.label}） | 合计 ${yuan.toFixed(2)} 元，每局中位 ${median(spent.map((c) => c.yuan)).toFixed(3)} 元 |`,
);
writeFileSync(join(out, "report.md"), lines.join("\n"));
console.log(`\n${lines.join("\n")}\n\n${out}`);

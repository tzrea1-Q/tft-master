// pnpm eval:games [--only game10,game12] [--guides] [--out <dir>]
// Plays recorded games (data/games, local only) through the session and the
// coach, as fast as the model answers, and reports whether the coach keeps to
// one lineup. Unlike `pnpm eval`, whose situations are fixed text, this goes
// through everything the app does. Asks a real LLM, about 25 times a game, with
// the key from ~/.config/tft-master/llm.env.

import { fromGameFiles, type CoachView, type ShopSlot, type StateEvent } from "@tft-master/core";
import { checkFormat } from "@tft-master/coach";
import { loadCachedDatabase, loadLibrary, seasonConfig } from "@tft-master/data";
import { loadRecording } from "@tft-master/gamefiles";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Coach } from "./coach.ts";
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
const library = await loadLibrary({ db, lineupsRaw, cacheDir, guidesDir: argv.includes("--guides") ? join(home, "guides") : null });
const only = flag("--only")?.split(",");
const gamesDir = join(repo, "data/games");
const games = readdirSync(gamesDir).filter((g) => !only || only.some((name) => g.endsWith(name))).sort();
const out = flag("--out") ?? join(repo, "data/eval", `games-${new Date().toISOString().replace(/\D/g, "").slice(0, 14)}`);
mkdirSync(out, { recursive: true });

interface HudReading { gold: string | null; level: string | null; xp: string | null; shop: (string | null)[] }

/** What was on the screen, where the recording has screenshots that were read (`hud.json`, by local time). */
function screenEvents(dir: string, day: string): StateEvent[] {
  const file = join(dir, "hud.json");
  if (!existsSync(file)) return [];
  const ids = new Map(db.units.filter((u) => u.inShop).map((u) => [u.name, u.id]));
  return Object.entries(JSON.parse(readFileSync(file, "utf8")) as Record<string, HudReading>).flatMap(([time, hud]) => {
    if (!hud.level || hud.gold === null) return [];
    const [have, need] = hud.xp?.split("/").map(Number) ?? [];
    const shop = hud.shop.map((name): ShopSlot => {
      const unitId = name && ids.get(name);
      return unitId ? { kind: "unit", unitId } : { kind: "empty" };
    });
    return [{
      type: "screen", at: Date.parse(`${day}T${time.slice(0, 2)}:${time.slice(2, 4)}:${time.slice(4, 6)}+08:00`),
      gold: Number(hud.gold), level: Number(hud.level), xp: have !== undefined && need ? { have, need } : null, shop, stage: null,
    } satisfies StateEvent];
  });
}

interface Said { label: string; plan: string | null; cited: string[]; coach: CoachView }

async function play(game: string): Promise<Said[]> {
  const dir = join(gamesDir, game);
  let clock = 0;
  const session = new Session({ now: () => clock });
  const coach = new Coach({
    session, autoAskAllowed: true,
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
  const events = [...loadRecording(dir).events.flatMap(fromGameFiles), ...screenEvents(dir, game.slice(0, 10))].sort((a, b) => a.at - b.at);
  for (const event of events) {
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
  return said;
}

const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] ?? NaN;
const changes = (ids: string[]) => ids.filter((id, i) => i > 0 && id !== ids[i - 1]).length;
const lines = ["| 局 | 回答 | 定方向后引用的首个阵容切换 | 计划切换 | 与计划不同 | 首字中位 | 完成中位（最大） | 格式合规 | 有校验问题 | 快速回答 | 出错 |", "|---|---|---|---|---|---|---|---|---|---|---|"];
await Promise.all(games.map(async (game) => {
  const said = await play(game);
  writeFileSync(join(out, `${game}.json`), JSON.stringify(said, null, 1));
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
  ].join(" | ")} |`);
}));
writeFileSync(join(out, "report.md"), lines.join("\n"));
console.log(`\n${lines.join("\n")}\n\n${out}`);

// pnpm review:games [--only game10,game12] [--guides] [--out <dir>]
// Plays recorded games (data/games, local only) through the session into a
// game record, as the app records a game, and writes the review facts of each
// (issue 26, S24) for a person to check: <game>.md is what the coach will be
// given, opponents as "对手 n". No LLM is asked.

import type { StateEvent } from "@tft-master/core";
import { loadCachedDatabase, loadLibrary, seasonConfig } from "@tft-master/data";
import { GameRecordStore } from "@tft-master/record";
import { renderFacts, reviewFacts } from "@tft-master/review";
import { mkdirSync, readdirSync, writeFileSync } from "node:fs";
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
const library = await loadLibrary({ db, lineupsRaw, guidesDir: argv.includes("--guides") ? join(home, "guides") : null });
const season = seasonConfig(db.version.season);
if (!season) throw new Error(`No season config for ${db.version.season}`);
const only = flag("--only")?.split(",");
const gamesDir = join(repo, "data/games");
const games = readdirSync(gamesDir).filter((g) => !only || only.some((name) => g.endsWith(name))).sort();
const out = flag("--out") ?? join(repo, "data/review", `facts-${new Date().toISOString().replace(/\D/g, "").slice(0, 14)}`);
mkdirSync(out, { recursive: true });

const name = (id: string | null) => (id ? library.lineups.find((l) => l.id === id)?.name ?? id : "-");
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
  writeFileSync(join(out, `${game}.md`), renderFacts(facts, db, library.lineups) + "\n");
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
writeFileSync(join(out, "report.md"), lines.join("\n") + "\n");
console.log(`${lines.join("\n")}\n\n${out}`);

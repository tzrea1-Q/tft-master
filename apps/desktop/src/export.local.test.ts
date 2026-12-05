// S7 acceptance on real recordings (local only: data/ holds other players'
// names and is never committed or read in CI). Replays each recorded game into
// the game record, exports it, and checks that no identity value of any of the
// 8 players survives. Never prints the values themselves.

import { GameRecordStore, exportGameJson } from "@tft-master/record";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { Recorder } from "./recorder.ts";
import { replayInto } from "./replay.ts";
import { Session } from "./session.ts";

const games = fileURLToPath(new URL("../../../data/games", import.meta.url));
const dirs = existsSync(games)
  ? readdirSync(games).filter((d) => existsSync(join(games, d, "snapshots")) && existsSync(join(games, d, "final/TFT.log")))
  : [];

/** Every identity value in a recording's game files. */
function identities(dir: string): string[] {
  const values = new Set<string>();
  const files = [
    ...readdirSync(join(dir, "snapshots")).map((f) => join(dir, "snapshots", f)),
    join(dir, "final/TFTEoGStats.json"),
  ].filter((f) => f.endsWith(".json") && existsSync(f));
  for (const f of files) {
    const root = JSON.parse(readFileSync(f, "utf8").replace(/^\uFEFF/, "")) as {
      gameId?: number;
      statsBlock?: { players?: Record<string, unknown>[] };
    };
    if (root.gameId && root.gameId >= 1e6) values.add(String(root.gameId));
    for (const p of root.statsBlock?.players ?? []) {
      for (const key of ["PUUID", "riotIdGameName", "summonerName"]) {
        const v = p[key];
        if (typeof v === "string" && v.length >= 3) values.add(v);
      }
      if (typeof p.playerId === "number" && p.playerId >= 1e6) values.add(String(p.playerId));
      if (typeof p.riotIdGameName === "string" && p.riotIdTagLine != null) {
        values.add(`${p.riotIdGameName}#${String(p.riotIdTagLine)}`);
      }
    }
  }
  return [...values];
}

describe.runIf(dirs.length > 0)("anonymized export of real recordings (local only)", () => {
  it.each(dirs)("%s", async (name) => {
    const dir = join(games, name);
    const session = new Session();
    const store = new GameRecordStore(":memory:");
    const recorder = new Recorder({ session, store, source: "replay" });
    await replayInto(session, dir, {
      speed: Infinity,
      onSelf: (p) => recorder.setSelf(p),
      onRawSnapshot: (t) => recorder.rawSnapshot(t),
    });
    const gameId = recorder.currentGameId!;
    const frames = store.frames(gameId);
    expect(frames.filter((f) => f.raw).length).toBeGreaterThan(0);

    const json = exportGameJson(store, gameId);
    const secrets = identities(dir);
    expect(secrets.length).toBeGreaterThan(8);
    const leaked = secrets.filter((s) => json.includes(s)).length;
    expect(leaked, "identity values found in the export").toBe(0);

    const exported = JSON.parse(json) as { frames: { players: { player: string }[] | null }[] };
    const labels = new Set(exported.frames.flatMap((f) => (f.players ?? []).map((p) => p.player)));
    expect(labels.has("我")).toBe(true);
    expect([...labels].filter((l) => l.startsWith("对手 ")).length).toBe(7);
  });
});

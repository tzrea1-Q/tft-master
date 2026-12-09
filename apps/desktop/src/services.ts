// Everything behind the window: the session, the local server, the database and,
// for development, a replayed game. Shared by the Electron main process and the
// plain-Node dev server (serve.ts), which has no Electron.

import { fromGameFiles } from "@tft-master/core";
import { loadLibrary, seasonConfig, syncDatabase } from "@tft-master/data";
import { LiveGameFiles } from "@tft-master/gamefiles";
import { GameRecordStore } from "@tft-master/record";
import { vocabulary } from "@tft-master/vision/hud";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { artCache } from "./art.ts";
import { Coach } from "./coach.ts";
import { SettingsStore, type KeyCipher } from "./llm-settings.ts";
import { Recorder } from "./recorder.ts";
import { replayInto } from "./replay.ts";
import { ScreenWatch, type ScreenProcess } from "./screen/watch.ts";
import { startServer, type RunningServer } from "./server.ts";
import { Session } from "./session.ts";

export interface ServicesOptions {
  staticDir: string;
  /** Where the Tencent data is cached; null skips loading it (smoke test). */
  cacheDir: string | null;
  lan: boolean;
  port: number;
  replay: string | null;
  speed: number;
  /** Ask the coach automatically during a replay as well. */
  coachAuto: boolean;
  /** The game client's log directory to follow live; ignored while replaying. */
  liveDir: string | null;
  /** Where the coach's BYOK settings live. */
  settingsDir: string;
  /** safeStorage in Electron; null where keys cannot be stored encrypted. */
  cipher: KeyCipher | null;
  /** Developer env file with an LLM key (not used by packaged builds). */
  envFile: string | null;
  /** SQLite file for the game record; null records nothing (smoke test). */
  recordPath: string | null;
  /** Shows a folder to the user (Electron's shell); absent where nothing can. */
  openFolder?: ((dir: string) => void) | null;
  /** Starts the process that reads the screen; absent where that cannot be done. */
  startScreen?: (() => ScreenProcess) | null;
  log?: (line: string) => void;
}

export interface Services {
  session: Session;
  coach: Coach;
  recorder: Recorder | null;
  store: GameRecordStore | null;
  server: RunningServer;
  stop(): Promise<void>;
}

export async function startServices(opts: ServicesOptions): Promise<Services> {
  const log = opts.log ?? ((line: string) => console.info(line));
  const session = new Session();
  const coach = new Coach({
    session,
    store: new SettingsStore(opts.settingsDir, opts.cipher, opts.envFile),
    // A replay may run faster than real time: no automatic (paid) questions unless
    // asked for with --coach-auto; follow-ups always work.
    autoAskAllowed: opts.replay === null || opts.coachAuto,
    log,
  });
  // Every game is recorded while the app runs, whether or not the assistant is used (issue 12).
  if (opts.recordPath) mkdirSync(dirname(opts.recordPath), { recursive: true });
  const store = opts.recordPath ? new GameRecordStore(opts.recordPath) : null;
  const recorder = store
    ? new Recorder({ session, store, source: opts.replay ? "replay" : "live", log })
    : null;
  // A replay is not what is on the screen.
  const screen = new ScreenWatch({ session, start: opts.replay ? null : (opts.startScreen ?? null), settingsDir: opts.settingsDir, log });
  const guidesDir = join(opts.settingsDir, "guides");
  mkdirSync(guidesDir, { recursive: true });
  /** Reads the guides again; there is nothing to read them against until the database is in. */
  let reload: (() => Promise<void>) | null = null;
  const server = await startServer({
    session,
    staticDir: opts.staticDir,
    lan: opts.lan,
    port: opts.port,
    // Kept next to the database; nothing to show without one (smoke test).
    art: opts.cacheDir ? artCache({ dir: join(opts.settingsDir, "art") }) : null,
    onClient: (message, ctx) => {
      if (message.type === "guides") {
        if (!ctx.local) return;
        if (message.action === "open") opts.openFolder?.(guidesDir);
        else void reload?.();
      } else if (message.type !== "setScreen") coach.handle(message, ctx);
      else if (ctx.local) screen.setEnabled(message.enabled);
    },
  });
  if (server.lanUrls.length) log(`Second screen: ${server.lanUrls.join(" or ")}`);

  const { cacheDir } = opts;
  if (cacheDir) {
    void syncDatabase({ cacheDir })
      .then(async ({ db, source, lineupsRaw }) => {
        const season = seasonConfig(db.version.season);
        reload = async () => {
          const library = await loadLibrary({ db, lineupsRaw, guidesDir });
          session.setData(db, library, season);
          coach.setData(db, library.lineups);
          log(`${library.lineups.length} ${library.own ? "guides of one's own" : "official lineups"}`);
        };
        await reload();
        screen.setVocabulary(vocabulary(db, season));
        log(`Database loaded from ${source} (${db.version.version})`);
      })
      .catch((error: unknown) => log(`Database unavailable: ${String(error)}`));
  }

  let live: LiveGameFiles | null = null;
  if (!opts.replay && opts.liveDir) {
    live = new LiveGameFiles({
      dir: opts.liveDir,
      onEvent: (event) => {
        if (event.kind === "board") recorder?.rawSnapshot(event.raw);
        for (const e of fromGameFiles(event)) session.apply(e);
      },
      onSelf: (puuid) => recorder?.setSelf(puuid),
      onError: (error) => log(`Game files: ${String(error)}`),
    });
    live.start();
    log(`Following game files in ${opts.liveDir}`);
  }

  const abort = new AbortController();
  if (opts.replay) {
    log(`Replaying ${opts.replay} at ${opts.speed}x`);
    void replayInto(session, opts.replay, {
      speed: opts.speed,
      signal: abort.signal,
      onSelf: (puuid) => recorder?.setSelf(puuid),
      onRawSnapshot: (text) => recorder?.rawSnapshot(text),
    })
      .then(() => log("Replay finished"))
      .catch((error: unknown) => log(`Replay failed: ${String(error)}`));
  }

  return {
    session,
    coach,
    recorder,
    store,
    server,
    stop: async () => {
      abort.abort();
      live?.stop();
      screen.stop();
      coach.stop();
      recorder?.stop();
      await server.close();
      store?.close();
    },
  };
}

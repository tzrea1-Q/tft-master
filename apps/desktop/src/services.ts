// Everything behind the window: the session, the local server, the database and,
// for development, a replayed game. Shared by the Electron main process and the
// plain-Node dev server (serve.ts), which has no Electron.

import { parseLineups, syncDatabase } from "@tft-master/data";
import { GameRecordStore } from "@tft-master/record";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { Coach } from "./coach.ts";
import { SettingsStore, type KeyCipher } from "./llm-settings.ts";
import { Recorder } from "./recorder.ts";
import { replayInto } from "./replay.ts";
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
  /** Where the coach's BYOK settings live. */
  settingsDir: string;
  /** safeStorage in Electron; null where keys cannot be stored encrypted. */
  cipher: KeyCipher | null;
  /** Developer env file with an LLM key (not used by packaged builds). */
  envFile: string | null;
  /** SQLite file for the game record; null records nothing (smoke test). */
  recordPath: string | null;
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
    // A replay runs faster than real time: no automatic (paid) questions; follow-ups still work.
    autoAskAllowed: opts.replay === null,
    log,
  });
  // Every game is recorded while the app runs, whether or not the assistant is used (issue 12).
  if (opts.recordPath) mkdirSync(dirname(opts.recordPath), { recursive: true });
  const store = opts.recordPath ? new GameRecordStore(opts.recordPath) : null;
  const recorder = store
    ? new Recorder({ session, store, source: opts.replay ? "replay" : "live", log })
    : null;
  const server = await startServer({
    session,
    staticDir: opts.staticDir,
    lan: opts.lan,
    port: opts.port,
    onClient: (message, ctx) => coach.handle(message, ctx),
  });
  if (server.lanUrl) log(`Second screen: ${server.lanUrl}`);

  if (opts.cacheDir) {
    void syncDatabase({ cacheDir: opts.cacheDir })
      .then(({ db, source, lineupsRaw }) => {
        const lineups = lineupsRaw ? parseLineups(lineupsRaw) : [];
        session.setData(db, lineups);
        coach.setData(db, lineups);
        log(`Database loaded from ${source} (${db.version.version})`);
      })
      .catch((error: unknown) => log(`Database unavailable: ${String(error)}`));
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
      coach.stop();
      recorder?.stop();
      await server.close();
      store?.close();
    },
  };
}

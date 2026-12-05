// Everything behind the window: the session, the local server, the database and,
// for development, a replayed game. Shared by the Electron main process and the
// plain-Node dev server (serve.ts), which has no Electron.

import { parseLineups, syncDatabase } from "@tft-master/data";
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
  log?: (line: string) => void;
}

export interface Services {
  session: Session;
  server: RunningServer;
  stop(): Promise<void>;
}

export async function startServices(opts: ServicesOptions): Promise<Services> {
  const log = opts.log ?? ((line: string) => console.info(line));
  const session = new Session();
  const server = await startServer({ session, staticDir: opts.staticDir, lan: opts.lan, port: opts.port });
  if (server.lanUrl) log(`Second screen: ${server.lanUrl}`);

  if (opts.cacheDir) {
    void syncDatabase({ cacheDir: opts.cacheDir })
      .then(({ db, source, lineupsRaw }) => {
        session.setData(db, lineupsRaw ? parseLineups(lineupsRaw) : []);
        log(`Database loaded from ${source} (${db.version.version})`);
      })
      .catch((error: unknown) => log(`Database unavailable: ${String(error)}`));
  }

  const abort = new AbortController();
  if (opts.replay) {
    log(`Replaying ${opts.replay} at ${opts.speed}x`);
    void replayInto(session, opts.replay, { speed: opts.speed, signal: abort.signal })
      .then(() => log("Replay finished"))
      .catch((error: unknown) => log(`Replay failed: ${String(error)}`));
  }

  return {
    session,
    server,
    stop: async () => {
      abort.abort();
      await server.close();
    },
  };
}

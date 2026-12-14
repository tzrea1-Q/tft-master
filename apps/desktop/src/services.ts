// Everything behind the window: the session, the local server, the database and,
// for development, a replayed game. Shared by the Electron main process and the
// plain-Node dev server (serve.ts), which has no Electron.

import { fromGameFiles } from "@tft-master/core";
import { seasonConfig, syncDatabase, syncStats, type GameDatabase, type SeasonConfig } from "@tft-master/data";
import { LiveGameFiles } from "@tft-master/gamefiles";
import { GameRecordStore } from "@tft-master/record";
import type { Pixels } from "@tft-master/vision";
import { vocabulary } from "@tft-master/vision/hud";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import type { OpenArticle } from "./importer/article.ts";
import type { BilibiliAccount, OpenVideo } from "./importer/video.ts";
import { GuideImporter, type PictureFile, type Tell } from "./importer/importer.ts";
import type { ImportProcess } from "./importer/messages.ts";
import { itemIcons } from "./item-icons.ts";
import { artCache } from "./art.ts";
import { Coach } from "./coach.ts";
import { SettingsStore, type KeyCipher } from "./llm-settings.ts";
import { Recorder } from "./recorder.ts";
import { LibraryManager } from "./libraries.ts";
import { Reviews } from "./reviews.ts";
import { SecondScreen } from "./second-screen.ts";
import { replayInto } from "./replay.ts";
import { Snapshots } from "./screen/snapshots.ts";
import { ScreenWatch, type ScreenProcess } from "./screen/watch.ts";
import { startServer, type RunningServer } from "./server.ts";
import { Session } from "./session.ts";

export interface ServicesOptions {
  staticDir: string;
  /** Where the Tencent data is cached; null skips loading it (smoke test). */
  cacheDir: string | null;
  /** Open the page to phones for this start, whatever the settings say (`--lan`). */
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
  /** Asks where to save a file and saves it, or for a file to read (Electron's dialogs, S41); absent where nothing can. */
  saveFile?: ((name: string, text: string) => Promise<boolean>) | null;
  openFile?: (() => Promise<string | null>) | null;
  /** JPEG for the screenshots kept of key moments (Electron's encoder); without it none are kept. */
  encodeJpeg?: ((pixels: Pixels) => Uint8Array) | null;
  /** Starts the process that reads the screen; absent where that cannot be done. */
  startScreen?: (() => ScreenProcess) | null;
  /** Starts the process that reads guides' pictures (S36); absent: nothing can be imported. */
  startImporter?: (() => ImportProcess) | null;
  /** Opens articles to import from (S37); absent without windows. */
  openArticle?: OpenArticle | null;
  /** Opens Bilibili videos to import from, and the account to do so with (S38). */
  openVideo?: OpenVideo | null;
  bilibili?: BilibiliAccount | null;
  log?: (line: string) => void;
  /** Shown on the settings page. */
  appVersion?: string;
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
  const session = new Session(opts.appVersion ? { appVersion: opts.appVersion } : {});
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
  const reviews = new Reviews({ store, session, llm: () => coach.llmConfig, log });
  const recorder = store
    ? new Recorder({ session, store, source: opts.replay ? "replay" : "live", log })
    : null;
  // A replay is not what is on the screen.
  let snapshots: Snapshots | null = null;
  const screen = new ScreenWatch({
    session, start: opts.replay ? null : (opts.startScreen ?? null), settingsDir: opts.settingsDir, log,
    onCapture: (tag, at, pixels) => snapshots?.save(tag, at, pixels),
    onBench: (bench) => snapshots?.noteBench(bench),
  });
  // Screenshots of key moments, kept on this machine to improve recognition by (S22).
  const snapshotsDir = join(opts.settingsDir, "snapshots");
  const { encodeJpeg } = opts;
  if (!opts.replay && opts.startScreen && encodeJpeg) {
    snapshots = new Snapshots({
      session, dir: snapshotsDir, encode: encodeJpeg, log,
      capture: (tag) => screen.capture(tag),
      enabled: () => screen.keepsSnapshots,
    });
  }
  // Guides were kept in guides/ before issue 28; they are moved into a library on load.
  const guidesDir = join(opts.settingsDir, "guides");
  const librariesDir = join(opts.settingsDir, "libraries");
  mkdirSync(librariesDir, { recursive: true });
  /** The database and its season, once in: the libraries are read against them. */
  let loaded: { db: GameDatabase; season: SeasonConfig | null } | null = null;
  const libraries = new LibraryManager({
    dir: librariesDir, guidesDir, statePath: join(opts.settingsDir, "library.json"), log,
    ...(opts.saveFile && { saveFile: opts.saveFile }), ...(opts.openFile && { openFile: opts.openFile }),
    onLoad: (library, all) => {
      if (!loaded) return;
      session.setData(loaded.db, library, loaded.season, all);
      coach.setData(loaded.db, library.lineups);
      log(`${library.lineups.length} lineups from the library ${library.id}`);
    },
  });
  // Kept next to the database; nothing to show without one (smoke test).
  const art = opts.cacheDir ? artCache({ dir: join(opts.settingsDir, "art") }) : null;
  const importer = opts.startImporter && art
    ? new GuideImporter({ start: opts.startImporter, llm: () => coach.llmConfig, icons: (db) => itemIcons(db.items, art), openArticle: opts.openArticle ?? null, openVideo: opts.openVideo ?? null, dir: librariesDir, log })
    : null;
  const server = await startServer({
    session,
    staticDir: opts.staticDir,
    port: opts.port,
    art,
    ...(importer && { onImport: (body: unknown, tell: Tell, signal: AbortSignal) => {
      const { url } = (body ?? {}) as { url?: unknown };
      return typeof url === "string" ? importer.link(url.slice(0, 4000), tell, signal) : importer.pictures(pictureFiles(body), tell, signal);
    } }),
    onClient: (message, ctx) => {
      if (message.type === "guides") {
        if (!ctx.local) return;
        if (message.action === "open") opts.openFolder?.(librariesDir);
        else void libraries.reload();
      } else if (message.type === "library") {
        if (!ctx.local) return;
        if (message.action === "get") {
          const guide = libraries.guideOf(message.id, message.lineupId);
          if (guide) ctx.reply({ type: "libraryGuide", id: message.id, lineupId: message.lineupId, guide });
          else ctx.reply({ type: "libraryDone", action: "get", ok: false, error: "库里没有这套阵容", lineupId: message.lineupId });
        } else {
          void libraries.handle(message).then(({ error, lineupId }) =>
            ctx.reply({ type: "libraryDone", action: message.action, ok: !error, error, lineupId }));
        }
      } else if (message.type === "snapshots") {
        if (!ctx.local) return;
        if ("enabled" in message) screen.setSnapshots(message.enabled);
        else {
          mkdirSync(snapshotsDir, { recursive: true });
          opts.openFolder?.(snapshotsDir);
        }
      } else if (message.type === "review") {
        reviews.handle(message, ctx);
      } else if (message.type === "bilibili") {
        const account = opts.bilibili;
        if (!ctx.local || !account) return;
        void (message.action === "signIn" ? account.signIn() : account.signOut())
          .then(() => account.signedIn()).then((yes) => session.setBilibili(yes))
          .catch((error: unknown) => log(`Bilibili account: ${String(error)}`));
      } else if (message.type === "secondScreen") {
        if (!ctx.local) return;
        void ("enabled" in message ? secondScreen.setEnabled(message.enabled) : secondScreen.reset());
      } else if (message.type !== "setScreen") coach.handle(message, ctx);
      else if (ctx.local) screen.setEnabled(message.enabled);
    },
  });
  void opts.bilibili?.signedIn().then((yes) => session.setBilibili(yes)).catch(() => {});
  const secondScreen = new SecondScreen({ dir: opts.settingsDir, server, session, log });
  await secondScreen.start(opts.lan);

  const { cacheDir } = opts;
  /** The ranked statistics for the built-in library: once the database is in, then once a day (S34). */
  let statsTimer: ReturnType<typeof setInterval> | null = null;
  const refreshStats = async (season: string) => {
    if (!cacheDir) return;
    const fresh = await syncStats({ cacheDir, season });
    for (const note of fresh.notes) log(`Statistics: ${note}`);
    if (fresh.stats) log(`Statistics of ${fresh.stats.date} (${fresh.stats.lineups.length} lineups)`);
    await libraries.setFresh(fresh);
  };
  if (cacheDir) {
    void syncDatabase({ cacheDir })
      .then(async ({ db, source, lineupsRaw }) => {
        const season = seasonConfig(db.version.season);
        loaded = { db, season };
        importer?.setData(db, season?.teamCodes ?? null);
        await libraries.setData(db, lineupsRaw);
        // The official lineups are in use meanwhile; the statistics only add to them.
        void refreshStats(db.version.season).catch((error: unknown) => log(`Statistics unavailable: ${String(error)}`));
        statsTimer = setInterval(() => void refreshStats(db.version.season).catch(() => {}), 24 * 60 * 60 * 1000);
        statsTimer.unref?.();
        screen.setVocabulary(vocabulary(db, season));
        // The item bench is known by the icons the pages show (S21); fetched once, then kept.
        if (art && opts.startScreen && !opts.replay) {
          void itemIcons(db.items, art).then((icons) => {
            screen.setIcons(icons);
            log(`${icons.length} of ${db.items.length} item icons to read the item bench by`);
          });
        }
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
      if (statsTimer) clearInterval(statsTimer);
      live?.stop();
      screen.stop();
      importer?.stop();
      snapshots?.stop();
      coach.stop();
      recorder?.stop();
      await server.close();
      store?.close();
    },
  };
}

/** The pictures a page sent to import. */
function pictureFiles(body: unknown): PictureFile[] {
  const pictures = (body as { pictures?: unknown } | null)?.pictures;
  if (!Array.isArray(pictures) || !pictures.length || pictures.length > 6) throw new Error("一次导入 1 到 6 张图");
  return pictures.map((p: unknown) => {
    const { name, png } = (p ?? {}) as { name?: unknown; png?: unknown };
    if (typeof png !== "string") throw new Error("没有收到图片");
    return { name: typeof name === "string" && name.trim() ? name.trim().slice(0, 120) : "图片", png: new Uint8Array(Buffer.from(png, "base64")) };
  });
}

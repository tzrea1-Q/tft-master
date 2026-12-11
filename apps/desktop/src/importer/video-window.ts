// Opens a Bilibili video in a window of the app's own (S38). The site's own
// player asks for the subtitles and the streams, as it would in a browser, and
// signs what it has to; its answers are read through the DevTools protocol of
// our own window. Nothing is signed, decrypted or got around here, and one
// video is opened at a time. Signing in is up to the user, on the site's page,
// and kept in a partition of its own.
//
// The streams are then fetched as the player would and taken apart by the
// browser's decoders in a second hidden window, which never loads a site.

import { BrowserWindow, session, type Session } from "electron";
import { setTimeout as sleep } from "node:timers/promises";
import {
  inPage, needsCheck, pickAudio, pickVideo, streams, subtitleLines, subtitleUrl, videoFacts,
  type Line, type Stream, type Streams, type VideoFacts,
} from "./bilibili.ts";
import { pageCalls } from "./page-calls.ts";
import type { BilibiliAccount, OpenVideo, SoundPiece, Still } from "./video.ts";

const PARTITION = "persist:bilibili";
const SITE = "https://www.bilibili.com/";
const SIGN_IN = "https://passport.bilibili.com/login";
const LOAD_MS = 30_000;
/** Signed in, subtitles may be told a moment after the streams. */
const SUBTITLES_MS = 4_000;
const CHECK_MS = 5 * 60_000;
const FETCH_MS = 120_000;
const CALL_MS = 120_000;
const MAX_SECONDS = 40 * 60;
const MAX_VIDEO = 250 * 1024 * 1024;

function partition(): Session {
  const own = session.fromPartition(PARTITION);
  own.setPermissionRequestHandler((_contents, _permission, answer) => answer(false));
  own.setPermissionCheckHandler(() => false);
  if (!own.listenerCount("will-download")) own.on("will-download", (event) => event.preventDefault());
  return own;
}

const signedIn = async (own: Session) => (await own.cookies.get({ url: SITE, name: "SESSDATA" })).length > 0;

export function bilibiliAccount(): BilibiliAccount {
  let open: BrowserWindow | null = null;
  return {
    signedIn: () => signedIn(partition()),
    async signIn() {
      if (open) return open.focus();
      const own = partition();
      const webPreferences = { session: own, sandbox: true, contextIsolation: true, nodeIntegration: false };
      const win = new BrowserWindow({ width: 900, height: 720, title: "登录 B 站", webPreferences });
      open = win;
      if (process.platform !== "darwin") win.removeMenu();
      // Signing in with WeChat or QQ opens a window of theirs.
      win.webContents.setWindowOpenHandler(({ url }) => (/^https:/.test(url) ? { action: "allow", overrideBrowserWindowOptions: { webPreferences } } : { action: "deny" }));
      const closed = new Promise<void>((resolve) => void win.once("closed", resolve));
      const check = setInterval(() => void signedIn(own).then((yes) => void (yes && !win.isDestroyed() && win.close())), 1000);
      void win.loadURL(SIGN_IN).catch(() => {});
      await closed;
      clearInterval(check);
      open = null;
    },
    async signOut() {
      await partition().clearStorageData();
    },
  };
}

interface Told {
  facts: VideoFacts | null;
  streams: Streams | null;
  /** Undefined until the player has been told about subtitles. */
  subtitles: string | null | undefined;
  check: boolean;
  missing: boolean;
}

/** `preload` as for `openMedia`. */
export function videoOpener(preload: string): OpenVideo {
  return async (url, { signal, say }) => {
    signal?.throwIfAborted();
    const own = partition();
    say("正在打开视频…");
    const opened = await lookUp(own, url, say, signal);
    const { facts } = opened;
    if (facts.seconds > MAX_SECONDS) throw new Error(`视频有 ${Math.round(facts.seconds / 60)} 分钟，太长了，只能导入 ${MAX_SECONDS / 60} 分钟以内的`);
    const picked = { sound: pickAudio(opened.streams), picture: pickVideo(opened.streams, MAX_VIDEO) };
    const subtitles = opened.subtitles ? await fetchLines(own, opened.subtitles, signal) : null;

    const media = openMedia(preload, signal);
    let playing: Promise<unknown> | null = null;
    const play = () => (playing ??= fetchStream(own, picked.picture!, signal).then((file) => media.open(file)));
    return {
      ...facts,
      url: opened.url, page: opened.page, subtitles, signedIn: await signedIn(own),
      height: picked.picture?.height ?? 0,
      close: media.close,
      async sound() {
        return picked.sound ? media.sound(await fetchStream(own, picked.sound, signal)) : [];
      },
      async stills() {
        if (!picked.picture) return [];
        await play();
        return media.stills();
      },
      async frame(at) {
        await play();
        return media.frame(at);
      },
    };
  };
}

/** Takes sound and pictures apart with the browser's decoders, in a hidden window that loads no site. */
export interface Media {
  sound(file: Uint8Array): Promise<SoundPiece[]>;
  /** The video `stills` and `frame` are of. */
  open(file: Uint8Array): Promise<{ width: number; height: number; seconds: number }>;
  stills(): Promise<Still[]>;
  frame(at: number): Promise<Uint8Array>;
  close(): void;
}

/** `preload` is media-page.js as the build bundles it. */
export function openMedia(preload: string, signal?: AbortSignal): Media {
  const win = new BrowserWindow({
    show: false, webPreferences: { preload, sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false },
  });
  const close = () => void (win.isDestroyed() || win.destroy());
  signal?.addEventListener("abort", close, { once: true });
  const ask = pageCalls(win, "media", () => new Error(signal?.aborted ? "已取消" : "视频的处理中断了，请再试一次"));
  let loaded: Promise<void> | null = null;
  const call = async <T>(name: string, ...args: unknown[]): Promise<T> => {
    await (loaded ??= win.loadURL("data:text/html,<title>media</title>"));
    const value = await ask<T>(name, args, CALL_MS);
    if (value === null) throw new Error("视频太久没有处理完");
    return value;
  };
  return {
    sound: (file) => call("sound", file), open: (file) => call("open", file), stills: () => call("stills"), frame: (at) => call("frame", at), close,
  };
}

/** Opens the video's page until its player has been told all that is needed, then closes it. */
async function lookUp(own: Session, url: string, say: (text: string) => void, signal?: AbortSignal) {
  const win = new BrowserWindow({
    width: 1200, height: 900, show: false, title: "导入 B 站视频",
    webPreferences: { session: own, sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false },
  });
  const { webContents } = win;
  const close = () => void (win.isDestroyed() || win.destroy());
  signal?.addEventListener("abort", close, { once: true });
  try {
    if (process.platform !== "darwin") win.removeMenu();
    webContents.setAudioMuted(true);
    webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    let failed: string | null = null;
    webContents.on("did-fail-load", (_event, code, description, _url, isMainFrame) => {
      if (isMainFrame && code !== -3) failed = description || String(code);
    });
    // The protocol needs a page to attach to.
    await win.loadURL("about:blank");
    const told = await listen(win);
    void win.loadURL(url).catch(() => {});

    let until = Date.now() + LOAD_MS;
    let complete: number | null = null;
    let asked = false;
    while (Date.now() < until) {
      await sleep(300);
      if (win.isDestroyed()) throw new Error(signal?.aborted ? "已取消" : "视频的窗口关掉了，没有读完");
      if (failed) throw new Error(`视频打不开：${failed}`);
      if (told.missing) throw new Error("视频不存在，或者看不了");
      if (told.check && !told.streams && !asked) {
        asked = true;
        until = Date.now() + CHECK_MS;
        say("B 站要确认是你本人在看，请在弹出的窗口里完成，之后会接着读");
        win.show();
      }
      if (!told.facts || !told.streams) continue;
      complete ??= Date.now();
      if (told.subtitles === undefined && Date.now() - complete < SUBTITLES_MS) continue;
      const at = new URL(webContents.getURL());
      return {
        facts: told.facts, streams: told.streams, subtitles: told.subtitles ?? null,
        url: `${at.origin}${at.pathname}`, page: Number(at.searchParams.get("p") ?? 1) || 1,
      };
    }
    throw new Error(told.check ? "没有等到验证完成，请再试一次" : told.facts ? "这个视频现在放不了，可能要付费或者充电" : "这个页面上没有读到视频");
  } finally {
    close();
  }
}

/** Notes what the site tells its own player. Only the first answer of each kind: the player goes on to other videos. */
async function listen(win: BrowserWindow): Promise<Told> {
  const told: Told = { facts: null, streams: null, subtitles: undefined, check: false, missing: false };
  const { debugger: protocol } = win.webContents;
  const wanted = new Map<string, string>();
  const page = () => Number(new URL(win.webContents.getURL()).searchParams.get("p") ?? 1) || 1;
  const note = (path: string, body: string) => {
    if (path === "document") {
      const state = inPage(body, "__INITIAL_STATE__") as { videoData?: unknown } | null;
      told.facts ??= videoFacts(state?.videoData, page());
      told.streams ??= streams(inPage(body, "__playinfo__"));
      return;
    }
    const answer = JSON.parse(body) as unknown;
    if (/\/playurl$/.test(path)) {
      told.streams ??= streams(answer);
      if (needsCheck(answer)) told.check = true;
    } else if (/\/player\/(wbi\/)?v2$/.test(path)) {
      told.subtitles ??= subtitleUrl(answer);
    } else {
      told.facts ??= videoFacts(answer, page());
      if (!told.facts && [-404, 62002, 62004].includes((answer as { code: number }).code)) told.missing = true;
    }
  };
  protocol.on("message", (_event, method, params: { requestId: string; type?: string; response?: { url: string; status: number } }) => {
    if (method === "Network.responseReceived" && params.response) {
      const { hostname, pathname } = new URL(params.response.url);
      if (params.type === "Document" && hostname === "www.bilibili.com") wanted.set(params.requestId, "document");
      else if (hostname === "api.bilibili.com" && /^\/x\/(player\/(wbi\/)?(v2|playurl)|web-interface\/(wbi\/)?view(\/detail)?)$/.test(pathname)) {
        if (params.response.status === 412) told.check = true;
        wanted.set(params.requestId, pathname);
      }
    } else if (method === "Network.loadingFinished") {
      const path = wanted.get(params.requestId);
      if (!path) return;
      wanted.delete(params.requestId);
      protocol.sendCommand("Network.getResponseBody", { requestId: params.requestId })
        .then(({ body, base64Encoded }: { body: string; base64Encoded: boolean }) => note(path, base64Encoded ? Buffer.from(body, "base64").toString("utf8") : body))
        // The page went on and the answer with it, or it was not what it usually is: the next one may do.
        .catch(() => {});
    }
  });
  protocol.attach("1.3");
  await protocol.sendCommand("Network.enable", { maxTotalBufferSize: 50_000_000, maxResourceBufferSize: 10_000_000 });
  return told;
}

async function fetchStream(own: Session, stream: Stream, signal?: AbortSignal): Promise<Uint8Array> {
  for (const url of stream.urls) {
    signal?.throwIfAborted();
    const timeout = AbortSignal.timeout(FETCH_MS);
    try {
      const response = await own.fetch(url, { headers: { Referer: SITE }, signal: signal ? AbortSignal.any([signal, timeout]) : timeout });
      if (response.ok) return new Uint8Array(await response.arrayBuffer());
    } catch {
      // It is in other places as well.
    }
  }
  signal?.throwIfAborted();
  throw new Error("视频下载不下来，请再试一次");
}

async function fetchLines(own: Session, url: string, signal?: AbortSignal): Promise<Line[] | null> {
  try {
    const response = await own.fetch(url, { headers: { Referer: SITE }, ...(signal && { signal }) });
    const lines = response.ok ? subtitleLines(await response.json()) : [];
    return lines.length ? lines : null;
  } catch {
    // Without them the sound is listened to.
    signal?.throwIfAborted();
    return null;
  }
}

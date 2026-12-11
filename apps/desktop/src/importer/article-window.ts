// Opens an article in a window of the app's own (S37), the way the user would in
// a browser: the site's scripts run, its cookies are kept apart from the app's,
// and when the site asks for a check that a person is there, the window is shown
// and the user passes it. Nothing is signed, decrypted or got around.

import { BrowserWindow, session } from "electron";
import { setTimeout as sleep } from "node:timers/promises";
import type { ArticlePicture, OpenArticle } from "./article.ts";

/** What article2md says of the page. */
interface Extracted {
  status: "ok" | "verify" | "gone" | "empty";
  title: string;
  byline: string;
  published: string;
  markdown: string;
  images: string[];
  /** The page and all it needs have loaded. */
  complete: boolean;
}

const PARTITION = "persist:articles";
const LOAD_MS = 45_000;
const VERIFY_MS = 5 * 60_000;
const POLL_MS = 700;
/** Without a sign that the page is complete (trackers that never answer), the text has to stay the same this long. */
const STILL_MS = 5_000;
const CALL_MS = 20_000;
const FETCH_MS = 15_000;
const MAX_IMAGE = 20 * 1024 * 1024;

/** `preload` is article-page.js as the build bundles it. */
export function articleOpener(preload: string): OpenArticle {
  return async (url, { signal, say }) => {
    signal?.throwIfAborted();
    const own = session.fromPartition(PARTITION);
    // Sites answer in the reader's language, and it is the Chinese pages article2md knows.
    own.setUserAgent(own.getUserAgent(), "zh-CN,zh");
    own.setPermissionRequestHandler((_contents, _permission, answer) => answer(false));
    own.setPermissionCheckHandler(() => false);
    if (!own.listenerCount("will-download")) own.on("will-download", (event) => event.preventDefault());

    const win = new BrowserWindow({
      width: 900, height: 900, show: false, title: "导入文章",
      webPreferences: {
        session: own, preload, sandbox: true, contextIsolation: true, nodeIntegration: false,
        // Pictures load as they come into view, also while the window is not shown.
        backgroundThrottling: false,
      },
    });
    const { webContents } = win;
    if (process.platform !== "darwin") win.removeMenu();
    webContents.setAudioMuted(true);
    webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    webContents.on("will-navigate", (event) => {
      if (!/^https?:/.test(event.url)) event.preventDefault();
    });

    let nextId = 1;
    const waiting = new Map<number, (answer: { value?: unknown; error?: string }) => void>();
    const gone = () => new Error(signal?.aborted ? "已取消" : "文章的窗口关掉了，没有读完");
    win.on("closed", () => {
      for (const answer of waiting.values()) answer({ error: "closed" });
    });
    webContents.ipc.on("article", (_event, id: number, answer: { value?: unknown; error?: string }) => waiting.get(id)?.(answer));
    /** Null when the page does not answer: it is still loading, or went on to another. */
    const ask = async <T>(name: string, ...args: unknown[]): Promise<T | null> => {
      if (win.isDestroyed()) throw gone();
      const id = nextId++;
      const answer = await new Promise<{ value?: unknown }>((resolve) => {
        const timer = setTimeout(() => resolve({}), name === "extract" ? POLL_MS * 3 : CALL_MS);
        waiting.set(id, (a) => {
          clearTimeout(timer);
          resolve(a);
        });
        webContents.send("article", id, name, ...args);
      });
      waiting.delete(id);
      if (win.isDestroyed()) throw gone();
      return (answer.value as T | undefined) ?? null;
    };

    const close = () => void (win.isDestroyed() || win.destroy());
    signal?.addEventListener("abort", close, { once: true });
    try {
      say("正在打开文章…");
      let failed: string | null = null;
      webContents.on("did-fail-load", (_event, code, description, _url, isMainFrame) => {
        // -3: the page went on to another before it was done.
        if (isMainFrame && code !== -3) failed = description || String(code);
      });
      void win.loadURL(url).catch(() => {});
      const article = await settled(() => {
        if (failed) throw new Error(`文章打不开：${failed}`);
        return ask<Extracted>("extract");
      }, () => {
        say("网站要确认是你本人在看，请在弹出的窗口里完成，之后会接着读");
        win.show();
      });
      if (win.isVisible()) win.hide();
      const referrer = webContents.getURL();
      return {
        title: article.title, author: article.byline, published: article.published, markdown: article.markdown, images: article.images,
        close,
        async picture(image) {
          // Electron's fetch does not take pictures written into the page.
          const asked = image.startsWith("data:") ? fetch(image) : own.fetch(image, { referrer, signal: AbortSignal.timeout(FETCH_MS) });
          const response = await asked.catch(() => null);
          const bytes = response?.ok ? await response.arrayBuffer().catch(() => null) : null;
          return bytes && bytes.byteLength <= MAX_IMAGE ? ask<ArticlePicture>("picture", new Uint8Array(bytes)) : null;
        },
      };
    } catch (error) {
      close();
      throw error;
    }
  };
}

/** The article once it no longer changes: pages fill themselves in, and the user may have to pass a check first. */
async function settled(extract: () => Promise<Extracted | null>, verify: () => void): Promise<Extracted> {
  let until = Date.now() + LOAD_MS;
  let last: { page: Extracted; since: number } | null = null;
  let asked = false;
  while (Date.now() < until) {
    await sleep(POLL_MS);
    const page = await extract();
    if (!page) continue;
    if (page.status === "gone") throw new Error("文章已经删除或过期了");
    if (page.status === "verify" && !asked) {
      asked = true;
      until = Date.now() + VERIFY_MS;
      verify();
    }
    const same = last !== null && last.page.status === page.status && last.page.markdown === page.markdown;
    const since: number = same ? last!.since : Date.now();
    last = { page, since };
    if (page.status === "ok" && same && (page.complete || Date.now() - since >= STILL_MS)) return page;
  }
  if (last?.page.status === "ok") return last.page;
  throw new Error(last?.page.status === "verify" ? "没有等到验证完成，请再试一次" : "这个页面上没有读到文章");
}

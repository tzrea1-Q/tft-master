// Importing guides (S36): pictures are read in a process of their own, the
// model puts what they say on the guide skeleton, and the page shows the result
// for the user to check. Nothing goes into a library before the user saves it.
// The pictures are kept next to the libraries, to check a guide against later.

import type { LlmConfig, Usage } from "@tft-master/coach";
import { costOf, DEEPSEEK_FLASH_PEAK } from "@tft-master/coach";
import type { ImportDraft, ImportEvent, ImportResult } from "@tft-master/core";
import type { GameDatabase, GuideSource, TeamCodeTable } from "@tft-master/data";
import { MAX_LINEUPS, namesOf, outline, SPEECH_YUAN_PER_HOUR, structure, toDrafts, transcribe, type Material } from "@tft-master/importer";
import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { videoUrl } from "./bilibili.ts";
import { articleKey, articleText, articleUrl, type ArticlePage, type OpenArticle } from "./article.ts";
import type { FromImporter, ImportProcess } from "./messages.ts";
import type { ReadPicture } from "./picture.ts";
import { clock, transcript, type OpenVideo } from "./video.ts";

export interface ImporterOptions {
  start: () => ImportProcess;
  /** The model's settings; null without a key. */
  llm: () => LlmConfig | null;
  /** The season's item icons, fetched when first needed. */
  icons: (db: GameDatabase) => Promise<[string, Uint8Array][]>;
  /** Opens an article to read; absent where there is no window to open it in. */
  openArticle?: OpenArticle | null;
  openVideo?: OpenVideo | null;
  /** The libraries' folder: sources are kept in `sources/` in it. */
  dir: string;
  fetch?: typeof fetch;
  log?: (line: string) => void;
}

export interface PictureFile {
  name: string;
  png: Uint8Array;
}

/** Called as an import gets on. */
export type Tell = (event: Extract<ImportEvent, { say: string } | { drafts: ImportDraft[] }>) => void;

interface FoundPicture {
  /** The same picture has the same one when the source is imported again. */
  id: string;
  /** A small JPEG, to tell what it is about. */
  small: Uint8Array;
  /** Said of it when the pictures are sorted. */
  label?: string;
  png: () => Promise<Uint8Array>;
}

/** An article or a video: text and pictures that may be about several lineups. */
interface Source {
  kind: "article" | "video";
  title: string;
  origin: GuideSource;
  pictures: FoundPicture[];
  /** What it says, with the places of these of its pictures. */
  text: (shown: readonly number[]) => string;
  /** The whole of what it says, as kept next to the libraries. */
  file: string;
  /** What a lineup is known by when the source is imported again. */
  key: (lineup: { name: string | null; first: FoundPicture | undefined }) => string;
  problems: string[];
  /** Yuan spent so far other than on the model. */
  spent: number;
}

const IDLE_MS = 3 * 60_000;
const READ_MS = 120_000;
const MODEL_MS = 180_000;
/** Of one article. */
const MAX_PICTURES = 60;
const FETCH_AT_ONCE = 4;

const sha256 = (file: Uint8Array) => createHash("sha256").update(file).digest("hex");

/** Waits for the model as long as it may take, and says it plainly when it does not work out. */
async function answered<T>(ask: (signal: AbortSignal) => Promise<T>, signal?: AbortSignal): Promise<T> {
  const timeout = AbortSignal.timeout(MODEL_MS);
  try {
    return await ask(signal ? AbortSignal.any([signal, timeout]) : timeout);
  } catch (error) {
    if (timeout.aborted) throw new Error("模型太久没有答完，请再试一次", { cause: error });
    throw new Error(`模型没有整理成功：${error instanceof Error ? error.message : String(error)}`, { cause: error });
  }
}

/** An article's pictures that may be guides, in its order and each once. */
async function picturesOf(page: ArticlePage, say: (text: string) => void, signal?: AbortSignal): Promise<(FoundPicture & { url: string })[]> {
  const urls = page.images.slice(0, MAX_PICTURES);
  const found: (FoundPicture & { url: string } | null)[] = urls.map(() => null);
  let next = 0;
  let got = 0;
  await Promise.all(Array.from({ length: Math.min(FETCH_AT_ONCE, urls.length) }, async () => {
    while (next < urls.length) {
      signal?.throwIfAborted();
      const i = next++;
      const picture = await page.picture(urls[i]!);
      say(`正在取文章里的图，${++got} / ${urls.length}…`);
      if (picture) found[i] = { url: urls[i]!, id: sha256(picture.png), small: picture.small, png: async () => picture.png };
    }
  }));
  const seen = new Set<string>();
  return found.filter((f) => f !== null).filter((f) => !seen.has(f.id) && Boolean(seen.add(f.id)));
}

export class GuideImporter {
  private readonly opts: ImporterOptions;
  private season: { db: GameDatabase; teamCodes: TeamCodeTable | null } | null = null;
  private child: { process: ImportProcess; ready: Promise<void> } | null = null;
  private waiting = new Map<number, { done: (p: ReadPicture) => void; fail: (e: Error) => void }>();
  private nextId = 1;
  private idle: ReturnType<typeof setTimeout> | null = null;

  constructor(opts: ImporterOptions) {
    this.opts = opts;
  }

  setData(db: GameDatabase, teamCodes: TeamCodeTable | null): void {
    this.season = { db, teamCodes };
    this.stop();
  }

  /** The lineups in one or more pictures of the same guide. Throws with what to tell the user. */
  async pictures(files: readonly PictureFile[], tell: Tell, signal?: AbortSignal): Promise<ImportResult> {
    const started = performance.now();
    const hash = createHash("sha256");
    for (const f of files) hash.update(f.png);
    const key = hash.digest("hex");
    const title = files.map((f) => f.name).join("、");
    const llm = this.config();
    const pictures: ReadPicture[] = [];
    for (const f of files) {
      tell({ say: files.length > 1 ? `正在识别第 ${pictures.length + 1} / ${files.length} 张图…` : "正在识别…" });
      pictures.push(await this.read(f.png, signal));
    }
    const kept = await Promise.all(files.map((f) => this.keep(f.png, "png")));
    tell({ say: "正在整理，一般要半分钟…" });
    const { drafts, problems, usages } = await this.structure({ title, pictures }, { key, kind: "image", title, files: kept }, llm, signal);
    tell({ drafts });
    return this.result(drafts.length, problems, usages, started);
  }

  /** The lineups in what a link leads to: a video on Bilibili, or an article. */
  async link(pasted: string, tell: Tell, signal?: AbortSignal): Promise<ImportResult> {
    const video = videoUrl(pasted);
    return video ? this.video(video, tell, signal) : this.article(pasted, tell, signal);
  }

  /** The lineups in an article, each told as soon as it is ready (S37). */
  private async article(pasted: string, tell: Tell, signal?: AbortSignal): Promise<ImportResult> {
    const started = performance.now();
    const url = articleUrl(pasted);
    const llm = this.config();
    if (!this.opts.openArticle) throw new Error("从链接导入要在桌面程序里做");
    const say = (text: string) => tell({ say: text });
    const page = await this.opts.openArticle(url, { ...(signal && { signal }), say });
    let found: (FoundPicture & { url: string })[];
    try {
      found = await picturesOf(page, say, signal);
    } finally {
      page.close();
    }
    const text = (shown: readonly number[]) => articleText(page.markdown, shown.map((i) => found[i]!.url));
    const title = page.title || "文章";
    if (!found.length && !this.mentionsLineup(text([]))) throw new Error("这个页面上没有看到阵容攻略");
    return this.lineups({
      kind: "article", title, pictures: found, text, problems: [], spent: 0,
      file: await this.keepText(title, url, [page.author, page.published], page.markdown),
      origin: { kind: "article", title, url, ...(page.author && { author: page.author }), ...(page.published && { publishedAt: page.published }) },
      // Wherever in the article the picture then is.
      key: ({ first }) => `${articleKey(url)} ${first?.id ?? ""}`,
    }, llm, tell, started, signal);
  }

  /** The lineups in a video: what is said in it, and the pictures it shows (S38). */
  private async video(url: string, tell: Tell, signal?: AbortSignal): Promise<ImportResult> {
    const started = performance.now();
    const llm = this.config();
    if (!this.opts.openVideo) throw new Error("从链接导入要在桌面程序里做");
    const say = (text: string) => tell({ say: text });
    const video = await this.opts.openVideo(url, { ...(signal && { signal }), say });
    try {
      const problems: string[] = [];
      let spent = 0;
      let lines = video.subtitles;
      if (!lines) {
        say("没有字幕，正在取视频的声音…");
        const pieces = await video.sound();
        spent = (pieces.reduce((sum, p) => sum + p.seconds, 0) / 3600) * SPEECH_YUAN_PER_HOUR;
        say("正在听视频里说了什么…");
        try {
          lines = await transcribe({
            config: llm, pieces, ...(signal && { signal }), ...(this.opts.fetch && { fetch: this.opts.fetch }),
            on: (done) => say(`正在听视频里说了什么，${done} / ${pieces.length}…`),
          });
        } catch (error) {
          signal?.throwIfAborted();
          lines = [];
          spent = 0;
          problems.push(`没有听出视频里说了什么，只看了画面：${error instanceof Error ? error.message : String(error)}`);
        }
      }
      const said = video.subtitles ? transcript(lines) : lines.map((l) => `[${clock(l.from)}] ${l.text}`).join("\n");
      say("正在找画面里的阵容图…");
      const stills = await video.stills();
      if (!stills.length && !this.mentionsLineup(said)) throw new Error("这个视频里没有听到或看到阵容");
      if (!video.signedIn && video.height < 720) problems.push("没有登录 B 站，只能看清晰度低的画面，也读不了字幕。在「设置」里登录后再导入会更准");
      const about = video.description ? `简介：${video.description}\n\n${said}` : said;
      const link = video.page > 1 ? `${video.url}?p=${video.page}` : video.url;
      return await this.lineups({
        kind: "video", title: video.title, problems, spent, text: () => about,
        pictures: stills.map((still) => ({
          id: clock(still.at), small: still.small, label: `${clock(still.from)} 到 ${clock(still.to)}`, png: () => video.frame(still.at),
        })),
        file: await this.keepText(video.title, link, [video.author, video.published], about),
        origin: {
          kind: "video", title: video.title, url: link, ...(video.author && { author: video.author }), ...(video.published && { publishedAt: video.published }),
        },
        // Which moment is taken depends on how sharp the picture was to be had.
        key: ({ name }) => `${video.bvid} ${video.page} ${name ?? ""}`,
      }, llm, tell, started, signal);
    } finally {
      video.close();
    }
  }

  private mentionsLineup(text: string): boolean {
    return namesOf(this.ready().db).within("unit", text).length >= 4;
  }

  private keepText(title: string, url: string, by: string[], body: string): Promise<string> {
    const heading = [`# ${title}`, url, by.filter(Boolean).join(" ")].filter(Boolean).join("\n\n");
    return this.keep(new TextEncoder().encode(`${heading}\n\n${body}`), "md");
  }

  /** Sorts a source's pictures by lineup, then reads and structures one lineup at a time, telling each as soon as it is ready. */
  private async lineups(source: Source, llm: LlmConfig, tell: Tell, started: number, signal?: AbortSignal): Promise<ImportResult> {
    const { title, pictures: found, problems } = source;
    const say = (text: string) => tell({ say: text });
    const usages: Usage[] = [];
    let entries: { name: string | null; pictures: number[] }[] = [{ name: null, pictures: found.map((_, i) => i) }];
    if (found.length > 1 || source.kind === "video") {
      say(`正在看 ${found.length} 张图分别讲哪套阵容…`);
      const sorted = await answered((s) => outline({
        config: llm, kind: source.kind, title, text: source.text(found.map((_, i) => i)),
        pictures: found.map((f) => ({ url: `data:image/jpeg;base64,${Buffer.from(f.small).toString("base64")}`, ...(f.label && { label: f.label }) })),
        signal: s, ...(this.opts.fetch && { fetch: this.opts.fetch }),
      }), signal);
      usages.push(...sorted.usages);
      entries = sorted.lineups.slice(0, MAX_LINEUPS);
      if (!entries.length) throw new Error(source.kind === "video" ? "视频里没有找到阵容" : "文章里没有找到阵容");
      for (const { name } of sorted.lineups.slice(MAX_LINEUPS)) problems.push(`阵容太多，「${name}」没有导入`);
    }

    const read = new Map<number, { picture: ReadPicture; file: string }>();
    const keys = new Set<string>();
    const asked: Promise<void>[] = [];
    let failure: unknown = null;
    let count = 0;
    for (const [n, entry] of entries.entries()) {
      const left = (error: unknown) => {
        if (signal?.aborted) throw error;
        failure = error;
        problems.push(`「${entry.name ?? title}」没有导入：${error instanceof Error ? error.message : String(error)}`);
      };
      try {
        for (const [k, i] of entry.pictures.entries()) {
          if (read.has(i)) continue;
          say([
            entries.length > 1 ? `共 ${entries.length} 套阵容，正在读第 ${n + 1} 套${entry.name ? `「${entry.name}」` : ""}` : "正在读图",
            entry.pictures.length > 1 ? `（图 ${k + 1} / ${entry.pictures.length}）` : "", "…",
          ].join(""));
          const png = await found[i]!.png();
          read.set(i, { picture: await this.read(png, signal), file: await this.keep(png, "png") });
        }
      } catch (error) {
        left(error);
        continue;
      }
      const seen = entry.pictures.map((i) => read.get(i)!);
      const pictures = seen.map((r) => r.picture);
      let key = source.key({ name: entry.name, first: found[entry.pictures[0] ?? -1] });
      while (keys.has(key)) key += "+";
      keys.add(key);
      const before = asked.at(-1);
      asked.push((async () => {
        try {
          const got = await this.structure(
            {
              // Their places in the text go by the pictures sent along, not by those in the source.
              title, text: source.text(entry.pictures), pictures, ...(source.kind === "video" && { spoken: true }),
              ...(entry.name && entries.length > 1 && { only: entry.name }),
            },
            { ...source.origin, key, files: [...seen.map((r) => r.file), source.file] }, llm, signal,
          );
          usages.push(...got.usages);
          problems.push(...got.problems);
          // In the source's order, though a later one may be done first.
          await before?.catch(() => {});
          count += got.drafts.length;
          tell({ drafts: got.drafts.map((d) => ({ ...d, pictures: pictures.map((p) => p.image) })) });
        } catch (error) {
          left(error);
        }
      })());
      // Kept from being reported as unhandled while the next one is read; looked at below.
      asked.at(-1)!.catch(() => {});
    }
    say(entries.length > 1 ? "图都读完了，正在整理最后几套…" : "正在整理，一般要半分钟…");
    await Promise.all(asked);
    if (!count && failure) throw failure;
    return this.result(count, problems, usages, started, source.spent);
  }

  /** What a source says, put on the skeleton. Shared by every kind of source. */
  async structure(
    material: Material, source: GuideSource & { key: string }, llm: LlmConfig, signal?: AbortSignal,
  ): Promise<{ drafts: ImportDraft[]; problems: string[]; usages: Usage[] }> {
    const { db } = this.ready();
    const names = namesOf(db);
    const said = await answered((s) => structure({ config: llm, names, material, signal: s, ...(this.opts.fetch && { fetch: this.opts.fetch }) }), signal);
    const lineups = material.only ? said.lineups.slice(0, 1) : said.lineups;
    const { drafts, problems } = toDrafts(lineups, material, names, db, { ...source, fetchedAt: new Date().toISOString() });
    if (!lineups.length) problems.push(material.only ? `「${material.only}」没有整理出来` : "没有找到阵容");
    return { drafts, problems, usages: said.usages };
  }

  private result(lineups: number, problems: string[], usages: Usage[], started: number, spent = 0): ImportResult {
    const seconds = Math.round((performance.now() - started) / 1000);
    this.opts.log?.(`Imported ${lineups} lineups in ${seconds} s`);
    return { problems, seconds, yuan: usages.length || spent ? usages.reduce((sum, u) => sum + costOf(u, DEEPSEEK_FLASH_PEAK), spent) : null };
  }

  /** Without thinking, whatever the coach is set to: as accurate on what is laid out for it here, and far faster and cheaper (S36). */
  config(): LlmConfig {
    this.ready();
    const llm = this.opts.llm();
    if (!llm) throw new Error("先在「设置」里填好教练的 API Key，导入要用它整理内容");
    return { ...llm, thinking: false };
  }

  read(png: Uint8Array, signal?: AbortSignal): Promise<ReadPicture> {
    signal?.throwIfAborted();
    const id = this.nextId++;
    return new Promise<ReadPicture>((resolve, reject) => {
      const timer = setTimeout(() => finish(() => {
        this.stop();
        reject(new Error("图片太久没有读完"));
      }), READ_MS);
      const finish = (then: () => void) => {
        clearTimeout(timer);
        this.waiting.delete(id);
        this.rest();
        then();
      };
      this.waiting.set(id, { done: (p) => finish(() => resolve(p)), fail: (e) => finish(() => reject(e)) });
      signal?.addEventListener("abort", () => this.waiting.get(id)?.fail(new Error("已取消")), { once: true });
      const child = this.start();
      child.ready.then(() => child.process.send({ type: "read", id, png }), (error: unknown) => this.waiting.get(id)?.fail(error as Error));
    });
  }

  /** Keeps a picture or an article's text next to the libraries; returns its path in their folder. */
  async keep(file: Uint8Array, kind: "png" | "md"): Promise<string> {
    const path = `sources/${sha256(file).slice(0, 16)}.${kind}`;
    await mkdir(join(this.opts.dir, "sources"), { recursive: true });
    await writeFile(join(this.opts.dir, path), file);
    return path;
  }

  stop(): void {
    if (this.idle) clearTimeout(this.idle);
    this.idle = null;
    const { child } = this;
    this.child = null;
    child?.process.kill();
    for (const { fail } of [...this.waiting.values()]) fail(new Error("识别中断了，请再试一次"));
  }

  private ready() {
    if (!this.season) throw new Error("游戏数据还没准备好，稍等再试");
    return this.season;
  }

  private start() {
    if (this.idle) clearTimeout(this.idle);
    this.idle = null;
    if (this.child) return this.child;
    const season = this.ready();
    const process = this.opts.start();
    const ready = this.opts.icons(season.db).then((icons) => process.send({ type: "season", ...season, icons }));
    const child = { process, ready };
    process.onMessage((m: FromImporter) => {
      const waiting = this.waiting.get(m.id);
      if (m.type === "read") waiting?.done(m.picture);
      else waiting?.fail(new Error(`图片读不了：${m.message}`));
    });
    process.onExit(() => {
      if (this.child === child) this.stop();
    });
    this.child = child;
    return child;
  }

  private rest(): void {
    if (this.waiting.size || !this.child) return;
    if (this.idle) clearTimeout(this.idle);
    this.idle = setTimeout(() => this.stop(), IDLE_MS);
    this.idle.unref?.();
  }
}

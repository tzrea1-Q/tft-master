// Importing guides (S36): pictures are read in a process of their own, the
// model puts what they say on the guide skeleton, and the page shows the result
// for the user to check. Nothing goes into a library before the user saves it.
// The pictures are kept next to the libraries, to check a guide against later.

import type { LlmConfig } from "@tft-master/coach";
import { costOf, DEEPSEEK_FLASH_PEAK } from "@tft-master/coach";
import type { ImportResult } from "@tft-master/core";
import type { GameDatabase, GuideSource, TeamCodeTable } from "@tft-master/data";
import { namesOf, structure, toDrafts, type Material } from "@tft-master/importer";
import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { FromImporter, ImportProcess } from "./messages.ts";
import type { ReadPicture } from "./picture.ts";

export interface ImporterOptions {
  start: () => ImportProcess;
  /** The model's settings; null without a key. */
  llm: () => LlmConfig | null;
  /** The season's item icons, fetched when first needed. */
  icons: (db: GameDatabase) => Promise<[string, Uint8Array][]>;
  /** The libraries' folder: sources are kept in `sources/` in it. */
  dir: string;
  fetch?: typeof fetch;
  log?: (line: string) => void;
}

export interface PictureFile {
  name: string;
  png: Uint8Array;
}

const IDLE_MS = 3 * 60_000;
const READ_MS = 120_000;
const MODEL_MS = 180_000;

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
  async pictures(files: readonly PictureFile[], signal?: AbortSignal): Promise<ImportResult> {
    const started = performance.now();
    const hash = createHash("sha256");
    for (const f of files) hash.update(f.png);
    const key = hash.digest("hex");
    const title = files.map((f) => f.name).join("、");
    const llm = this.config();
    const pictures: ReadPicture[] = [];
    for (const f of files) pictures.push(await this.read(f.png, signal));
    const kept = await Promise.all(files.map((f) => this.keep(f.png)));
    return this.structure({ title, pictures }, { key, kind: "image", title, files: kept }, llm, started, signal);
  }

  /** What a source says, put on the skeleton. Shared by every kind of source. */
  async structure(
    material: Material, source: GuideSource & { key: string }, llm: LlmConfig, started: number, signal?: AbortSignal,
  ): Promise<ImportResult> {
    const { db } = this.ready();
    const names = namesOf(db);
    const timeout = AbortSignal.timeout(MODEL_MS);
    let said;
    try {
      said = await structure({
        config: llm, names, material, signal: signal ? AbortSignal.any([signal, timeout]) : timeout, ...(this.opts.fetch && { fetch: this.opts.fetch }),
      });
    } catch (error) {
      if (timeout.aborted) throw new Error("模型太久没有答完，请再试一次", { cause: error });
      throw new Error(`模型没有整理成功：${error instanceof Error ? error.message : String(error)}`, { cause: error });
    }
    const { drafts, problems } = toDrafts(said.lineups, material, names, db, { ...source, fetchedAt: new Date().toISOString() });
    if (!said.lineups.length) problems.push("没有找到阵容");
    const seconds = Math.round((performance.now() - started) / 1000);
    this.opts.log?.(`Imported ${source.kind}: ${drafts.length} lineups in ${seconds} s`);
    return {
      drafts, problems, seconds,
      yuan: said.usages.length ? said.usages.reduce((sum, u) => sum + costOf(u, DEEPSEEK_FLASH_PEAK), 0) : null,
    };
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

  /** Keeps a picture next to the libraries; returns its path in their folder. */
  async keep(png: Uint8Array): Promise<string> {
    const path = `sources/${createHash("sha256").update(png).digest("hex").slice(0, 16)}.png`;
    await mkdir(join(this.opts.dir, "sources"), { recursive: true });
    await writeFile(join(this.opts.dir, path), png);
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

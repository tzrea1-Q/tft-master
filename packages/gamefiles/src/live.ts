// Live game files (issue 15): follows TFT.log and TFTEoGStats.json in the
// client's log directory (%LOCALAPPDATA%\TFT\Saved\Logs) while a game runs.
//
// Zero-touch: this only polls files the client writes. Every read opens the
// file, reads, and closes it (Node opens with shared read/write/delete on
// Windows, so the client is never blocked). The game process is never touched.

import { closeSync, fstatSync, openSync, readFileSync, readSync, statSync } from "node:fs";
import { join } from "node:path";
import { GameFileFormatError, isPlaceholder, ownSnapshot, parseEogStats, type EogStats, type OwnSnapshot } from "./eog.ts";
import { parseLogLine, type LogEvent } from "./log.ts";
import { identifySelf, SelfNotFoundError } from "./self.ts";

export const LOG_FILE = "TFT.log";
export const EOG_FILE = "TFTEoGStats.json";

/** A board snapshot from TFTEoGStats.json; `raw` is the full text (all 8 players). */
export type LiveBoardEvent = { kind: "board"; at: number; snapshot: OwnSnapshot; raw: string };
/** The client opened a new log: it does so for each game, so a new game is loading (S22). */
export interface LiveGameStartEvent {
  kind: "gameStart";
  at: number;
}

export type LiveEvent = LogEvent | LiveBoardEvent | LiveGameStartEvent;

export interface LiveSourceOptions {
  /** The client's log directory. */
  dir: string;
  onEvent: (event: LiveEvent) => void;
  /** The local player's PUUID, once the log and a snapshot identify it. */
  onSelf?: (puuid: string) => void;
  /** Unexpected read or format problems (the source keeps polling). */
  onError?: (error: unknown) => void;
  intervalMs?: number;
  now?: () => number;
}

/** The client writes the snapshot within ~2 s of the log line that ends the planning phase (issue 19). */
const PHASE_WAIT_MS = 3000;
/** Keep at most this much log text for identifying the local player. */
const MAX_LOG_TEXT = 32 * 1024 * 1024;

interface Pending {
  stamp: string;
  at: number;
  raw: string;
  stats: EogStats;
}

export class LiveGameFiles {
  private readonly opts: LiveSourceOptions;
  private readonly now: () => number;
  private timer: ReturnType<typeof setInterval> | null = null;
  private started = false;

  private logOffset = 0;
  private logIdentity = "";
  private partial: Buffer = Buffer.alloc(0);
  private logText = "";

  private eogStamp = "";
  private pending: Pending | null = null;
  private self: string | null = null;
  private lastPlanningEnd = -Infinity;
  /** Start of the current or last game (first event after the previous end); null before any. */
  private gameStart: number | null = null;
  private gameEnded = false;

  constructor(opts: LiveSourceOptions) {
    this.opts = opts;
    this.now = opts.now ?? Date.now;
  }

  get selfPuuid(): string | null {
    return this.self;
  }

  start(): void {
    if (this.timer) return;
    this.poll();
    this.timer = setInterval(() => this.poll(), this.opts.intervalMs ?? 500);
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /** One polling step: new log lines first, then a changed snapshot. */
  poll(): void {
    try {
      this.readLog();
      this.readEog();
    } catch (error) {
      this.opts.onError?.(error);
    }
  }

  private readLog(): void {
    const path = join(this.opts.dir, LOG_FILE);
    let size: number;
    let identity: string;
    try {
      const st = statSync(path);
      size = st.size;
      identity = `${st.birthtimeMs}/${st.ino}`;
    } catch {
      return; // No client log yet.
    }
    // A new client session writes a new log: start over.
    if (identity !== this.logIdentity || size < this.logOffset) {
      // One log a game: a log that replaces another is the next game's, even if the last one's end was missed.
      if (this.started && this.logIdentity !== undefined) {
        this.gameStart = null;
        this.gameEnded = false;
        this.opts.onEvent({ kind: "gameStart", at: this.now() });
      }
      this.logIdentity = identity;
      this.logOffset = 0;
      this.partial = Buffer.alloc(0);
      this.logText = "";
      this.self = null;
    }
    if (size === this.logOffset) {
      this.finishStartup();
      return;
    }

    const fd = openSync(path, "r");
    let chunk: Buffer;
    try {
      const length = Math.min(fstatSync(fd).size, size) - this.logOffset;
      chunk = Buffer.alloc(Math.max(0, length));
      const read = readSync(fd, chunk, 0, chunk.length, this.logOffset);
      chunk = chunk.subarray(0, read);
    } finally {
      closeSync(fd);
    }
    this.logOffset += chunk.length;

    // Decode only complete lines, so multi-byte characters are never split.
    const data = Buffer.concat([this.partial, chunk]);
    const end = data.lastIndexOf(0x0a);
    if (end < 0) {
      this.partial = data;
      this.finishStartup();
      return;
    }
    this.partial = data.subarray(end + 1);
    const text = data.subarray(0, end + 1).toString("utf8");
    this.logText = (this.logText + text).slice(-MAX_LOG_TEXT);

    const events: LogEvent[] = [];
    for (const line of text.split(/\r?\n/)) {
      const e = parseLogLine(line);
      if (e) events.push(e);
    }
    if (!this.started) {
      // Started mid-session: replay only the game in progress, if any.
      const lastEnd = events.findLastIndex((e) => e.kind === "gameEnd");
      const current = events.slice(lastEnd + 1);
      for (const e of current) this.emitLog(e);
      this.started = true;
      return;
    }
    for (const e of events) this.emitLog(e);
  }

  private finishStartup(): void {
    this.started = true;
  }

  private emitLog(e: LogEvent): void {
    if (e.kind === "gameEnd") {
      // The client may post the end-of-game stats more than once.
      if (this.gameEnded) return;
      this.gameEnded = true;
    } else if (this.gameStart === null || this.gameEnded) {
      this.gameStart = e.at;
      this.gameEnded = false;
    }
    if (e.kind === "phaseEnd" && e.phase === "planning") this.lastPlanningEnd = e.at;
    this.opts.onEvent(e);
  }

  private readEog(): void {
    const path = join(this.opts.dir, EOG_FILE);
    let stamp: string;
    let mtime: number;
    try {
      const st = statSync(path);
      stamp = `${st.mtimeMs}/${st.size}`;
      mtime = st.mtimeMs;
    } catch {
      return;
    }
    if (stamp !== this.eogStamp && stamp !== this.pending?.stamp) {
      // A snapshot left over from an earlier game is not this game's board. (The
      // final write after the game's end still belongs to it: it has the placement.)
      if (this.gameStart === null || mtime < this.gameStart - PHASE_WAIT_MS) {
        this.eogStamp = stamp;
        return;
      }
      const raw = readFileSync(path, "utf8");
      const stats = parseOrNull(raw);
      // The empty file written for the next game must not replace this game's
      // final snapshot, even one still waiting below. A file caught mid-write
      // (null) is read again next time.
      if (stats && isPlaceholder(stats)) this.eogStamp = stamp;
      else if (stats) this.pending = { stamp, at: mtime, raw, stats };
    }
    if (!this.pending) return;

    // Let the line that ends this snapshot's planning phase arrive first. None
    // follows after the game's end.
    const waited = this.now() - this.pending.at;
    const early = this.lastPlanningEnd < this.pending.at - PHASE_WAIT_MS && waited < PHASE_WAIT_MS;
    if (early && !this.gameEnded) return;

    const { stats } = this.pending;
    if (!this.self) {
      try {
        this.self = identifySelf(stats, this.logText);
        this.opts.onSelf?.(this.self);
      } catch (error) {
        if (error instanceof SelfNotFoundError) return; // More log may settle it; keep the snapshot pending.
        throw error;
      }
    }
    const { at, raw } = this.pending;
    this.eogStamp = this.pending.stamp;
    this.pending = null;
    try {
      this.opts.onEvent({ kind: "board", at, raw, snapshot: ownSnapshot(stats, this.self) });
    } catch (error) {
      if (!(error instanceof GameFileFormatError)) throw error;
      this.opts.onError?.(error); // The local player is missing from this write.
    }
  }
}

function parseOrNull(raw: string): EogStats | null {
  try {
    return parseEogStats(raw);
  } catch (error) {
    if (error instanceof GameFileFormatError) return null;
    throw error;
  }
}

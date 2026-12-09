// The main process's side of looking at the screen: turns it on and off with the
// setting, and puts what it finds into the session.

import { SCREEN_READING_TTL_MS, type ScreenStatus } from "@tft-master/core";
import type { BenchSlot, HudReading, Vocabulary } from "@tft-master/vision";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Session } from "../session.ts";
import type { FromScreen, Look, ToScreen } from "./messages.ts";

/** The process that looks at the screen (Electron's utilityProcess; a stub in tests). */
export interface ScreenProcess {
  send(message: ToScreen): void;
  onMessage(listener: (message: FromScreen) => void): void;
  onExit(listener: (code: number) => void): void;
  kill(): void;
}

export interface ScreenWatchOptions {
  session: Session;
  /** Starts the process; null where the screen cannot be read (not Windows). */
  start: (() => ScreenProcess) | null;
  settingsDir: string;
  log?: (line: string) => void;
}

/** With another window in front, the last reading of the phase holds for this long at most. */
const AWAY_HOLD_MS = 60_000;

export class ScreenWatch {
  private process: ScreenProcess | null = null;
  private vocabulary: Vocabulary | null = null;
  private icons: [string, Uint8Array][] | null = null;
  private enabled: boolean;
  private status: ScreenStatus["state"] = "starting";
  private error: string | null = null;
  /** The last reading, and the phase it was made in. */
  private last: { hud: HudReading; readAt: number; phaseAt: number | null } | null = null;
  private expiry: ReturnType<typeof setTimeout> | undefined;
  private readonly opts: ScreenWatchOptions;

  constructor(opts: ScreenWatchOptions) {
    this.opts = opts;
    this.enabled = this.load();
    this.publish();
  }

  setVocabulary(vocabulary: Vocabulary): void {
    this.vocabulary = vocabulary;
    this.run();
  }

  /** The item icons to know the item bench by; without them the bench is not read. */
  setIcons(icons: [string, Uint8Array][]): void {
    this.icons = icons;
    this.process?.send({ type: "icons", icons });
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    try {
      mkdirSync(this.opts.settingsDir, { recursive: true });
      writeFileSync(this.settingsPath, JSON.stringify({ enabled }));
    } catch (error) {
      this.opts.log?.(`Saving the screen setting failed: ${String(error)}`);
    }
    this.status = "starting";
    this.error = null;
    this.run();
    this.publish();
  }

  stop(): void {
    const { process } = this;
    this.process = null;
    process?.kill();
  }

  private get settingsPath(): string {
    return join(this.opts.settingsDir, "screen-settings.json");
  }

  private load(): boolean {
    try {
      return !existsSync(this.settingsPath) || (JSON.parse(readFileSync(this.settingsPath, "utf8")) as { enabled?: boolean }).enabled !== false;
    } catch {
      return true;
    }
  }

  private run(): void {
    const { start } = this.opts;
    if (!start || !this.vocabulary) return;
    if (!this.enabled) {
      this.stop();
      return;
    }
    if (this.process) return;
    const process = start();
    this.process = process;
    process.onMessage((message) => {
      if (this.process === process) this.receive(message);
    });
    process.onExit((code) => {
      if (this.process !== process) return; // Stopped on purpose.
      this.process = null;
      this.fail(`识别进程退出（${code}）`);
    });
    process.send({ type: "vocabulary", units: [...this.vocabulary.units], xpToNextLevel: { ...this.vocabulary.xpToNextLevel } });
    if (this.icons) process.send({ type: "icons", icons: this.icons });
    process.send({ type: "look", on: true });
  }

  private receive(message: FromScreen): void {
    if (message.type === "error") this.fail(message.message);
    if (message.type === "look") this.see(message.look);
  }

  private see(look: Look): void {
    const { session } = this.opts;
    const phaseAt = session.view().round?.phaseAt ?? null;
    if (look.kind === "hud") {
      this.last = { hud: look.hud, readAt: look.at, phaseAt };
      this.put(look.at, look.hud, look.bench);
    } else if (look.kind === "away" && this.last?.phaseAt === phaseAt && look.at - this.last.readAt <= AWAY_HOLD_MS) {
      // Reading the assistant or asking it something, the player is not spending gold.
      this.put(look.at, this.last.hud);
    } else {
      this.last = null;
    }
    this.setStatus(look.kind === "hud" ? "reading" : look.kind);
  }

  private put(at: number, hud: HudReading, bench: BenchSlot[] | null = null): void {
    // An item seen on the bench once per copy; what cannot be named is left out.
    const items = bench?.flatMap((s) => (s.kind === "item" ? Array<string>(s.count).fill(s.itemId) : []));
    this.opts.session.apply({ type: "screen", at, ...hud, ...(items ? { items } : {}) });
    clearTimeout(this.expiry);
    // Nothing else may happen meanwhile to take an expired reading off the page.
    this.expiry = setTimeout(() => this.opts.session.refresh(), SCREEN_READING_TTL_MS + 100);
    this.expiry.unref();
  }

  private fail(message: string): void {
    this.opts.log?.(`Screen: ${message}`);
    this.error = message;
    this.status = "error";
    this.publish();
  }

  private setStatus(status: ScreenStatus["state"]): void {
    if (status === this.status) return;
    this.status = status;
    this.error = null;
    this.publish();
  }

  private publish(): void {
    this.opts.session.setScreen({
      enabled: this.enabled,
      state: !this.opts.start ? "unsupported" : this.enabled ? this.status : "off",
      error: this.error,
    });
  }
}

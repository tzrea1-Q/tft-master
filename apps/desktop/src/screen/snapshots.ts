// Screenshots of key moments of a game, kept on this machine (S22): what the
// screen looked like where recognition is to be improved (the augment choice, the
// bench, the shop), for the user to hand over. They show other players' names, so
// they never leave the machine by themselves.

import { AUGMENT_ROUNDS, type StateEvent } from "@tft-master/core";
import type { BenchSlot, Pixels } from "@tft-master/vision";
import { mkdirSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Session } from "../session.ts";

export interface SnapshotOptions {
  session: Session;
  /** One folder per game in here. */
  dir: string;
  /** Asks for a screenshot; it comes back to `save`. */
  capture: (tag: string) => void;
  /** Whether screenshots are kept at all (the setting). */
  enabled: () => boolean;
  encode: (pixels: Pixels) => Uint8Array;
  now?: () => number;
  /** Games kept; older folders are deleted. */
  keepGames?: number;
  log?: (line: string) => void;
}

/** After a planning phase begins: the shop and the bench, once the round's income is in. */
const START_MS = 3000;
/** In the augment rounds the choice comes up a little after planning begins, and stays until chosen. */
const AUGMENT_MS = [6000, 12_000, 20_000, 30_000];
const KEEP_GAMES = 10;

export class Snapshots {
  private timers: ReturnType<typeof setTimeout>[] = [];
  private round = -1;
  private benchRound = -1;
  /** This game's folder; null until its first screenshot. */
  private folder: string | null = null;
  private readonly opts: SnapshotOptions;
  private readonly now: () => number;

  constructor(opts: SnapshotOptions) {
    this.opts = opts;
    this.now = opts.now ?? Date.now;
    opts.session.onEvent((event) => this.onEvent(event));
  }

  /** A look at the item bench: what could not be named on it is worth a screenshot, once a round. */
  noteBench(bench: readonly BenchSlot[]): void {
    const round = this.opts.session.view().round;
    if (!round || this.benchRound === round.index || !bench.some((s) => s.kind === "other")) return;
    this.benchRound = round.index;
    this.ask("bench");
  }

  /** A screenshot that came back. */
  save(tag: string, at: number, pixels: Pixels | null): void {
    if (!pixels || !this.opts.enabled()) return;
    try {
      const label = this.opts.session.view().round?.label ?? "x";
      this.folder ??= join(this.opts.dir, stamp(at, true));
      mkdirSync(this.folder, { recursive: true });
      const file = join(this.folder, `${stamp(at, false)}_${label}_${tag}.jpg`);
      writeFileSync(`${file}.tmp`, this.opts.encode(pixels));
      renameSync(`${file}.tmp`, file);
      this.prune();
    } catch (error) {
      this.opts.log?.(`Keeping a screenshot failed: ${String(error)}`);
    }
  }

  stop(): void {
    for (const t of this.timers) clearTimeout(t);
    this.timers = [];
  }

  private onEvent(event: StateEvent): void {
    if (event.type === "gameStart" || event.type === "gameEnd") {
      this.stop();
      this.folder = null;
      this.round = -1;
      this.benchRound = -1;
      return;
    }
    const round = this.opts.session.view().round;
    if (!round || round.phase !== "planning" || round.index === this.round) return;
    this.round = round.index;
    this.stop();
    const late = this.now() - round.phaseAt;
    this.later(START_MS - late, "start");
    if (round.label && AUGMENT_ROUNDS.includes(round.label)) for (const ms of AUGMENT_MS) this.later(ms - late, "augment");
  }

  private later(ms: number, tag: string): void {
    if (ms < 0) return;
    const index = this.round;
    const timer = setTimeout(() => {
      // Still the planning phase it was meant for.
      const round = this.opts.session.view().round;
      if (round?.index === index && round.phase === "planning") this.ask(tag);
    }, ms);
    timer.unref?.();
    this.timers.push(timer);
  }

  private ask(tag: string): void {
    if (this.opts.enabled()) this.opts.capture(tag);
  }

  private prune(): void {
    const games = readdirSync(this.opts.dir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
    for (const old of games.slice(0, Math.max(0, games.length - (this.opts.keepGames ?? KEEP_GAMES)))) {
      rmSync(join(this.opts.dir, old), { recursive: true, force: true });
    }
  }
}

/** Local date and time: 20261209-1305 for a game's folder, 130512 for a file. */
function stamp(at: number, day: boolean): string {
  const d = new Date(at);
  const two = (n: number) => String(n).padStart(2, "0");
  const time = `${two(d.getHours())}${two(d.getMinutes())}`;
  return day ? `${d.getFullYear()}${two(d.getMonth() + 1)}${two(d.getDate())}-${time}` : `${time}${two(d.getSeconds())}`;
}

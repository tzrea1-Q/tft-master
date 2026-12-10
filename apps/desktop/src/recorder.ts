// Records every game while the app runs (issue 12, S7): one frame per planning
// phase with the merged own state, the raw game-file snapshot and the coach's
// answers, plus the log events and manual entries. The raw snapshot holds all
// 8 players; it is only written to disk here and never read during the game.

import type { Advice, CoachView, StateEvent } from "@tft-master/core";
import type { CoachEntry, GameRecordStore, RecordSource } from "@tft-master/record";
import type { Session } from "./session.ts";

export interface RecorderOptions {
  session: Session;
  store: GameRecordStore;
  source: RecordSource;
  log?: (line: string) => void;
}

/** What the assistant showed, kept as a "shown" event whenever it changes: frames hold the advice as a phase ended, the review wants what the player saw. */
export interface Shown {
  lineupId: string | null;
  status: string;
  todo: string[];
  /** Units the shop marked a must (S22). */
  mustBuy: string[];
}

/** Log, screen and manual events worth keeping; board snapshots live in the frames. */
const EVENT_KINDS = new Set<StateEvent["type"]>(["phaseEnd", "purchase", "starUp", "gameEnd", "manual", "screen"]);

function entry(c: CoachView): CoachEntry {
  return {
    id: c.id,
    question: c.question,
    status: c.status,
    directive: c.directive,
    reasons: c.reasons,
    expand: c.expand,
    problems: c.problems,
    rewritten: c.rewritten,
    error: c.error,
    quick: c.quick,
    firstTokenSeconds: c.firstTokenSeconds,
    totalSeconds: c.totalSeconds,
  };
}

export class Recorder {
  private gameId: number | null = null;
  private ended = false;
  private selfPuuid: string | null = null;
  /** Raw snapshot waiting for the game file's board event it belongs to. */
  private pendingRaw: string | null = null;
  private frameAt = new Map<number, number>();
  /** Label of the planning phase that opened each frame. A carousel (x-4) does
   * not open a planning phase, so it must not relabel the x-3 frame it falls in. */
  private frameLabel = new Map<number, string | null>();
  private coach = new Map<number, Map<number, CoachEntry>>();
  private shown: string | null = null;
  /** The lineups last kept for the game: a library read again mid-game is kept again. */
  private kept: readonly unknown[] | null = null;
  private readonly opts: RecorderOptions;
  private readonly unsubscribe: (() => void)[] = [];

  constructor(opts: RecorderOptions) {
    this.opts = opts;
    this.unsubscribe.push(opts.session.onEvent((event) => this.safely(() => this.onEvent(event))));
    this.unsubscribe.push(
      opts.session.subscribe((message) => {
        if (message.type === "coach" && message.coach) {
          const c = message.coach;
          this.safely(() => this.onCoach(c));
        }
      }),
    );
  }

  /** The local player's PUUID, so an export can tell "我" from the opponents. */
  setSelf(puuid: string): void {
    this.selfPuuid = puuid;
    if (this.gameId !== null) this.opts.store.updateGame(this.gameId, { selfPuuid: puuid });
  }

  /** The TFTEoGStats.json text behind the next game-file board event. */
  rawSnapshot(text: string): void {
    this.pendingRaw = text;
  }

  get currentGameId(): number | null {
    return this.gameId;
  }

  stop(): void {
    for (const u of this.unsubscribe) u();
  }

  // A recording failure must never break the assistant.
  private safely(fn: () => void): void {
    try {
      fn();
    } catch (error) {
      this.opts.log?.(`Game record write failed: ${String(error)}`);
    }
  }

  private onEvent(event: StateEvent): void {
    const { store } = this.opts;
    // What is on the screen neither starts a game nor belongs to one that is over.
    if (event.type === "screen" && (this.gameId === null || this.ended)) return;
    const newGame = event.type === "gameStart" || (event.type === "phaseEnd" && event.phase === "draft" && this.ended);
    if (this.gameId === null || newGame) {
      this.gameId = store.startGame({
        source: this.opts.source,
        startedAt: event.at,
        dataVersion: this.opts.session.database?.version.version ?? null,
        selfPuuid: this.selfPuuid,
      });
      this.ended = false;
      this.frameAt.clear();
      this.frameLabel.clear();
      this.coach.clear();
      this.shown = null;
      this.kept = null;
    }
    const gameId = this.gameId;
    const lineups = this.opts.session.lineupsInUse;
    if (lineups.length && lineups !== this.kept && !this.ended) {
      store.saveLineups(gameId, this.opts.session.libraryId, lineups);
      this.kept = lineups;
    }
    const record = this.opts.session.record();
    const round = record.view.round;
    const roundIndex = round?.index ?? 0;

    if (EVENT_KINDS.has(event.type)) {
      const { type, at, ...data } = event;
      store.addEvent({ gameId, at, roundIndex, kind: type, data });
    }
    if (!this.ended) this.noteShown(gameId, event.at, roundIndex, record.advice);
    if (event.type === "fileBoard" && this.ended && event.standing >= 1) {
      // The client's final write after the end carries the final placement.
      store.updateGame(gameId, { placement: event.standing });
    }
    if (event.type === "gameEnd") {
      this.ended = true;
      store.updateGame(gameId, {
        endedAt: event.at,
        placement: record.view.standing,
      });
    }

    if (!round || roundIndex < 1) return;
    if (!this.frameAt.has(roundIndex)) {
      this.frameAt.set(roundIndex, event.at);
      this.frameLabel.set(roundIndex, round.label);
    }
    const raw = event.type === "fileBoard" ? this.pendingRaw : null;
    if (event.type === "fileBoard") this.pendingRaw = null;
    store.saveFrame({
      gameId,
      roundIndex,
      label: this.frameLabel.get(roundIndex) ?? round.label,
      at: this.frameAt.get(roundIndex)!,
      state: record.view,
      advice: record.advice,
      raw,
      coach: [...(this.coach.get(roundIndex)?.values() ?? [])],
    });
    // Only a round that came to combat counts: the log opens one more after the player's last.
    if (round.phase === "combat" && (record.view.health ?? 1) > 0) store.updateGame(gameId, { lastLabel: round.label });
  }

  private noteShown(gameId: number, at: number, roundIndex: number, advice: Advice): void {
    const shown: Shown = {
      lineupId: advice.plan.lineupId,
      status: advice.plan.status,
      todo: advice.todo.map((t) => t.text),
      mustBuy: (advice.shop ?? []).flatMap((slot) => (slot?.strong ? [slot.unitId] : [])),
    };
    if (!shown.lineupId && !shown.todo.length && !shown.mustBuy.length) return;
    const key = JSON.stringify(shown);
    if (key === this.shown) return;
    this.shown = key;
    this.opts.store.addEvent({ gameId, at, roundIndex, kind: "shown", data: shown });
  }

  private onCoach(c: CoachView): void {
    if (this.gameId === null || (c.status !== "done" && c.status !== "error")) return;
    const record = this.opts.session.record();
    const round = record.view.round;
    if (!round || round.index < 1) return;
    // File the answer under the phase it was asked in, even if it finished later.
    const asked = [...this.frameLabel].findLast(([, label]) => label === c.label)?.[0];
    const index = asked ?? round.index;
    const answers = this.coach.get(index) ?? new Map<number, CoachEntry>();
    answers.set(c.id, entry(c));
    this.coach.set(index, answers);
    if (index !== round.index) {
      const frame = this.opts.store.frame(this.gameId, index);
      if (frame) this.opts.store.saveFrame({ ...frame, raw: null, coach: [...answers.values()] });
      return;
    }
    this.opts.store.saveFrame({
      gameId: this.gameId,
      roundIndex: index,
      label: this.frameLabel.get(index) ?? round.label,
      at: this.frameAt.get(index) ?? Date.now(),
      state: record.view,
      advice: record.advice,
      raw: null,
      coach: [...answers.values()],
    });
  }
}

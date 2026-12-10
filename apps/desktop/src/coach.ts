// The coach in the main process (issue 22, S6): asks the LLM about each planning
// phase ("接下来怎么打？") and on every follow-up question, streams the answer to
// every page, flags what the engine rejects at once and has the model rewrite
// once in the background. A slow model is cut short, by what is left of the
// planning phase.
//
// A planning phase lasts 20 to 50 s and the model thinks for about 13 s, so the
// question is sent one combat early, as soon as the game file shows the board the
// player took into it, and the answer is kept back until planning starts. Unless
// the player bought something meanwhile, nothing more is known by then.

import { answer, buildKnowledge, deadlinesFor, mayChange, parseAdvice, renderSituation, type Deadlines, type Knowledge, type LlmConfig, type ParsedAdvice, type SituationInput } from "@tft-master/coach";
import { AUTO_QUESTION, nextPlanningLabel, planningSeconds, type ClientMessage, type CoachView, type StateEvent, type StateView } from "@tft-master/core";
import { seasonConfig, type GameDatabase, type Lineup } from "@tft-master/data";
import type { LlmSettings, SettingsStore } from "./llm-settings.ts";
import type { GameRecord, Session } from "./session.ts";

export interface CoachOptions {
  session: Session;
  store: SettingsStore;
  /** False while replaying a recording: no automatic (paid) questions. */
  autoAskAllowed: boolean;
  fetch?: typeof fetch;
  deadlines?: Deadlines;
  now?: () => number;
  formatTime?: (at: number) => string;
  log?: (line: string) => void;
}

/** With less of the planning phase left than this, no answer can come in time to act on. */
const MIN_LEFT_MS = 10_000;

/** For an answer prepared during combat, which mostly lasts over 30 s. */
const AHEAD_DEADLINES: Deadlines = { quickAfterMs: 20_000, giveUpAfterMs: 60_000 };

/** One question and its answer so far. Nobody sees it until it is shown. */
interface Run {
  controller: AbortController;
  view: CoachView;
  shown: boolean;
  done: Promise<void>;
}

/**
 * What the answer depends on. Not the health: it lags one combat behind anyway.
 * Not the gold or level either: income changes them every round, as the prepared
 * question says.
 */
const gist = (s: SituationInput) => JSON.stringify([s.label, s.phase, s.board, s.bench, s.purchases.length, s.lockedLineup, s.advice.plan.lineupId]);

const localTime = (at: number) => new Date(at).toLocaleTimeString("zh-CN", { hour12: false });

export class Coach {
  private settings: LlmSettings;
  private knowledge: Knowledge | null = null;
  private db: GameDatabase | null = null;
  private nextId = 1;
  /** The question whose answer is on the page. */
  private current: Run | null = null;
  /** The next planning phase's question, asked during the combat before it. */
  private ahead: { round: number; gist: string; run: Run } | null = null;
  private askedRound = -1;
  private autoAskTimer: ReturnType<typeof setTimeout> | undefined;
  private readonly opts: CoachOptions;
  private readonly now: () => number;

  constructor(opts: CoachOptions) {
    this.opts = opts;
    this.now = opts.now ?? Date.now;
    this.settings = opts.store.load();
    this.publishSettings();
    opts.session.onEvent((event) => this.onEvent(event));
  }

  setData(db: GameDatabase, lineups: readonly Lineup[]): void {
    this.db = db;
    this.knowledge = buildKnowledge(db, lineups, seasonConfig(db.version.season));
  }

  get configured(): boolean {
    return Boolean(this.settings.apiKey && this.settings.baseUrl && this.settings.model);
  }

  /** The model as set up, for other writers than the coach in a game (the review, S26); null until it is. */
  get llmConfig(): LlmConfig | null {
    const { apiKey, baseUrl, model, thinking } = this.settings;
    return apiKey && baseUrl && model ? { apiKey, baseUrl, model, thinking } : null;
  }

  handle(message: Exclude<ClientMessage, { type: "manual" }>, ctx: { local: boolean }): void {
    if (message.type === "ask") {
      void this.ask(message.question);
      return;
    }
    // Only the desktop window may change settings; a phone on the LAN cannot.
    if (message.type !== "setLlm" || !ctx.local) return;
    const { baseUrl, model, thinking, autoAsk, apiKey } = message;
    try {
      this.opts.store.save({ baseUrl, model, thinking, autoAsk }, apiKey);
      this.settings = this.opts.store.load();
      // The store may be unable to keep a key (no safeStorage): use it for this run anyway.
      if (apiKey && this.settings.apiKey !== apiKey) this.settings = { ...this.settings, apiKey, keySource: null };
    } catch (error) {
      this.opts.log?.(`Saving LLM settings failed: ${String(error)}`);
      this.settings = { ...this.settings, baseUrl, model, thinking, autoAsk, ...(apiKey ? { apiKey } : {}) };
    }
    this.publishSettings();
  }

  private publishSettings(): void {
    const { baseUrl, model, thinking, autoAsk, keySource } = this.settings;
    this.opts.session.setSettings({ configured: this.configured, baseUrl, model, thinking, autoAsk, keySource });
  }

  private onEvent(event: StateEvent): void {
    if (event.type === "gameEnd" || event.type === "gameStart") {
      // Nothing said about a game is any use once it is over (S22).
      this.stop();
      this.ahead = null;
      this.current = null;
      this.askedRound = -1;
      this.opts.session.setCoach(null);
      return;
    }
    if (event.type !== "phaseEnd" && event.type !== "fileBoard") return;
    // The log may be catching up on several rounds at once: only the last one matters.
    clearTimeout(this.autoAskTimer);
    this.autoAskTimer = setTimeout(() => this.autoAsk(), 0);
  }

  private autoAsk(): void {
    if (!this.settings.autoAsk || !this.opts.autoAskAllowed) return;
    const record = this.opts.session.record();
    const { round, board, health } = record.view;
    // Without a board (round 1-2, or a game joined late) there is nothing to go by yet.
    if (!round || !board) return;
    if (health !== null && health <= 0) return; // Knocked out, watching the others.

    if (round.phase === "combat" && board.round === round.index && this.ahead?.round !== round.index) {
      const label = nextPlanningLabel(round.label);
      const later = label === null ? record : this.opts.session.record(label);
      const next: SituationInput = { ...this.situation(later, AUTO_QUESTION), phase: "planning", shop: null, beforeIncome: true };
      this.ahead?.run.controller.abort();
      const run = this.begin(next, later, this.opts.deadlines ?? AHEAD_DEADLINES);
      this.ahead = run && { round: round.index, gist: gist(next), run };
    }

    if (round.phase === "planning" && round.index !== this.askedRound) {
      this.askedRound = round.index;
      const { ahead } = this;
      this.ahead = null;
      if (ahead && ahead.run.view.status !== "error" && ahead.gist === gist(this.situation(record, AUTO_QUESTION))) {
        this.show(ahead.run);
      } else {
        ahead?.run.controller.abort();
        void this.ask(AUTO_QUESTION);
      }
    }
  }

  /** The answer must come while the player can still act on it. */
  private deadlines({ round }: StateView): Deadlines {
    if (this.opts.deadlines) return this.opts.deadlines;
    const length = planningSeconds(round?.label ?? null) * 1000;
    const left = round?.phase === "planning" ? Math.min(length, length - (this.now() - round.phaseAt)) : 0;
    // Asked in combat or at the last moment, it is for the next planning phase.
    return deadlinesFor(left >= MIN_LEFT_MS ? left : planningSeconds(null) * 1000);
  }

  /** Asks the coach; a newer question cancels the one in flight. Resolves when done. */
  async ask(question: string): Promise<void> {
    const record = this.opts.session.record();
    const run = this.begin(this.situation(record, question), record, this.deadlines(record.view));
    if (!run) return;
    this.show(run);
    await run.done;
  }

  /** Puts a question's answer, so far and from now on, on the page. */
  private show(run: Run): void {
    this.current?.controller.abort();
    this.current = run;
    run.shown = true;
    run.view = { ...run.view, id: this.nextId++ };
    this.opts.session.setCoach(run.view);
  }

  private situation(record: GameRecord, question: string): SituationInput {
    const { view } = record;
    const fileBoard = view.board?.source === "file";
    return {
      label: view.round?.label ?? null,
      phase: view.round?.phase ?? null,
      board: view.board && {
        units: view.board.units,
        source: view.board.source,
        at: fileBoard ? (record.boards.at(-1)?.at ?? null) : null,
      },
      health: view.health,
      standing: view.standing,
      gold: view.gold,
      level: view.level,
      xp: view.xp,
      shop: view.shop,
      lockedLineup: view.lockedLineup,
      bench: view.bench,
      history: fileBoard ? record.boards.slice(0, -1) : record.boards,
      purchases: record.purchases,
      advice: record.advice,
      question,
    };
  }

  /** Sends a question to the model. Null when the coach is not set up. */
  private begin(situation: SituationInput, record: GameRecord, deadlines: Deadlines): Run | null {
    if (!this.configured || !this.knowledge || !this.db) return null;
    const run: Run = {
      controller: new AbortController(),
      shown: false,
      done: Promise.resolve(),
      view: {
        id: 0,
        label: situation.label,
        question: situation.question,
        status: "thinking",
        text: "",
        directive: null,
        reasons: [],
        expand: null,
        route: null,
        problems: [],
        rewritten: false,
        quick: false,
        error: null,
        firstTokenSeconds: null,
        totalSeconds: null,
      },
    };
    run.done = this.follow(run, this.knowledge, this.db, situation, record, deadlines);
    return run;
  }

  private async follow(
    run: Run, knowledge: Knowledge, db: GameDatabase, situation: SituationInput, record: GameRecord, deadlines: Deadlines,
  ): Promise<void> {
    const t0 = this.now();
    const seconds = () => (this.now() - t0) / 1000;
    const { signal } = run.controller;
    const update = (patch: Partial<CoachView>) => {
      if (signal.aborted) return;
      run.view = { ...run.view, ...patch };
      if (run.shown) this.opts.session.setCoach(run.view);
    };
    const { plan, matches } = situation.advice;
    const routes = mayChange(situation.label, plan) ? matches.filter((m) => m.lineupId !== plan.lineupId) : [];
    const parts = ({ changeTo, ...parsed }: ParsedAdvice): Partial<CoachView> => {
      const route = routes.find((m) => m.lineupId === changeTo);
      return { ...parsed, route: route ? { lineupId: route.lineupId, name: route.name } : null };
    };
    const { baseUrl, model, thinking, apiKey } = this.settings;
    try {
      const result = await answer({
        config: { baseUrl, model, thinking, apiKey: apiKey! },
        knowledge,
        db,
        situation: renderSituation(situation, db, { formatTime: this.opts.formatTime ?? localTime }),
        holdings: { board: record.view.board, bench: record.view.bench },
        ...(this.opts.fetch ? { fetch: this.opts.fetch } : {}),
        signal,
        deadlines,
        onText: (stage, text) => {
          if (stage !== "first") return;
          update({
            status: "streaming",
            text,
            ...parts(parseAdvice(text)),
            firstTokenSeconds: run.view.firstTokenSeconds ?? seconds(),
          });
        },
        onFirst: (first, willRewrite, quick) => {
          if (quick) this.opts.log?.(`Coach: no answer in time, answered without thinking (${situation.question === AUTO_QUESTION ? "automatic" : "follow-up"})`);
          update({
            status: willRewrite ? "rewriting" : "done",
            quick,
            text: first.chat.text,
            ...parts(first.parsed),
            problems: first.check.problems.map(({ code, message }) => ({ code, message })),
            totalSeconds: willRewrite ? null : seconds(),
          });
        },
      });
      if (run.view.status === "rewriting") {
        const shown = result.shown;
        update({
          status: "done",
          text: shown.chat.text,
          ...parts(shown.parsed),
          problems: shown.check.problems.map(({ code, message }) => ({ code, message })),
          rewritten: shown === result.rewrite,
          totalSeconds: seconds(),
        });
      }
    } catch (error) {
      update({ status: "error", error: String(error instanceof Error ? error.message : error).slice(0, 200) });
    }
  }

  /** Resolves once every question asked so far is answered (for the eval). */
  async idle(): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve, 1));
    await Promise.all([this.ahead?.run.done, this.current?.done]);
  }

  stop(): void {
    clearTimeout(this.autoAskTimer);
    this.ahead?.run.controller.abort();
    this.current?.controller.abort();
  }
}

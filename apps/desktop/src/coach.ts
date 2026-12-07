// The coach in the main process (issue 22, S6): asks the LLM once per planning
// phase ("接下来怎么打？") and on every follow-up question, streams the answer
// to every page, flags what the engine rejects at once and has the model
// rewrite once in the background. A slow model is cut short (DEADLINES).

import { answer, buildKnowledge, DEADLINES, parseAdvice, renderSituation, type Deadlines, type Knowledge, type SituationInput } from "@tft-master/coach";
import { AUTO_QUESTION, type ClientMessage, type CoachView, type StateEvent } from "@tft-master/core";
import { seasonConfig, type GameDatabase, type Lineup } from "@tft-master/data";
import type { LlmSettings, SettingsStore } from "./llm-settings.ts";
import type { Session } from "./session.ts";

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

const localTime = (at: number) => new Date(at).toLocaleTimeString("zh-CN", { hour12: false });

export class Coach {
  private settings: LlmSettings;
  private knowledge: Knowledge | null = null;
  private db: GameDatabase | null = null;
  private nextId = 1;
  private inFlight: AbortController | null = null;
  private askedRound = -1;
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

  handle(message: Exclude<ClientMessage, { type: "manual" }>, ctx: { local: boolean }): void {
    if (message.type === "ask") {
      void this.ask(message.question);
      return;
    }
    // Only the desktop window may change settings; a phone on the LAN cannot.
    if (!ctx.local) return;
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
    if (event.type !== "fileBoard" || !this.settings.autoAsk || !this.opts.autoAskAllowed) return;
    const round = this.opts.session.record().view.round;
    if (round?.phase !== "planning" || round.index === this.askedRound) return;
    this.askedRound = round.index;
    void this.ask(AUTO_QUESTION);
  }

  /** Asks the coach; a newer question cancels the one in flight. Resolves when done. */
  async ask(question: string): Promise<void> {
    if (!this.configured || !this.knowledge || !this.db) return;
    this.inFlight?.abort();
    const controller = new AbortController();
    this.inFlight = controller;
    const record = this.opts.session.record();
    const t0 = this.now();
    let view: CoachView = {
      id: this.nextId++,
      label: record.view.round?.label ?? null,
      question,
      status: "thinking",
      text: "",
      directive: null,
      reasons: [],
      expand: null,
      problems: [],
      rewritten: false,
      quick: false,
      error: null,
      firstTokenSeconds: null,
      totalSeconds: null,
    };
    const publish = (patch: Partial<CoachView>) => {
      if (controller.signal.aborted) return;
      view = { ...view, ...patch };
      this.opts.session.setCoach(view);
    };
    publish({});

    const fileBoard = record.view.board?.source === "file";
    const input: SituationInput = {
      label: record.view.round?.label ?? null,
      phase: record.view.round?.phase ?? null,
      board: record.view.board && {
        units: record.view.board.units,
        source: record.view.board.source,
        at: fileBoard ? (record.boards.at(-1)?.at ?? null) : null,
      },
      health: record.view.health,
      standing: record.view.standing,
      gold: record.view.gold,
      level: record.view.level,
      bench: record.view.bench,
      history: fileBoard ? record.boards.slice(0, -1) : record.boards,
      purchases: record.purchases,
      advice: record.advice,
      question,
    };
    const { baseUrl, model, thinking, apiKey } = this.settings;
    try {
      const result = await answer({
        config: { baseUrl, model, thinking, apiKey: apiKey! },
        knowledge: this.knowledge,
        db: this.db,
        situation: renderSituation(input, this.db, { formatTime: this.opts.formatTime ?? localTime }),
        holdings: { board: record.view.board, bench: record.view.bench },
        ...(this.opts.fetch ? { fetch: this.opts.fetch } : {}),
        signal: controller.signal,
        deadlines: this.opts.deadlines ?? DEADLINES,
        onText: (stage, text) => {
          if (stage !== "first") return;
          publish({
            status: "streaming",
            text,
            ...parseAdvice(text),
            firstTokenSeconds: view.firstTokenSeconds ?? (this.now() - t0) / 1000,
          });
        },
        onFirst: (run, willRewrite, quick) => {
          if (quick) this.opts.log?.(`Coach: no answer in time, answered without thinking (${question === AUTO_QUESTION ? "automatic" : "follow-up"})`);
          publish({
            status: willRewrite ? "rewriting" : "done",
            quick,
            text: run.chat.text,
            ...run.parsed,
            problems: run.check.problems.map(({ code, message }) => ({ code, message })),
            totalSeconds: willRewrite ? null : (this.now() - t0) / 1000,
          });
        },
      });
      if (view.status === "rewriting") {
        const shown = result.shown;
        publish({
          status: "done",
          text: shown.chat.text,
          ...shown.parsed,
          problems: shown.check.problems.map(({ code, message }) => ({ code, message })),
          rewritten: shown === result.rewrite,
          totalSeconds: (this.now() - t0) / 1000,
        });
      }
    } catch (error) {
      if (controller.signal.aborted) return;
      publish({ status: "error", error: String(error instanceof Error ? error.message : error).slice(0, 200) });
    } finally {
      if (this.inFlight === controller) this.inFlight = null;
    }
  }

  stop(): void {
    this.inFlight?.abort();
  }
}

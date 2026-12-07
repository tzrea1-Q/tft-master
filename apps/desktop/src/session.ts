// One game session in the main process: folds every source's events into the
// state model, keeps the game record the coach reads (boards per planning
// phase, purchases), and tells subscribers (WebSocket clients) what to render.

import {
  advise,
  initialState,
  NO_ADVICE,
  reduce,
  view,
  type Advice,
  type Catalog,
  type CoachView,
  type EngineLineup,
  type GameState,
  type LlmSettingsView,
  type ManualAction,
  type ServerMessage,
  type StateEvent,
  type StateView,
} from "@tft-master/core";
import type { GameDatabase } from "@tft-master/data";
import { buildCatalog } from "./catalog.ts";

type Listener = (message: ServerMessage) => void;

interface Subscriber {
  send: Listener;
  /** A loopback connection (the desktop window). */
  local: boolean;
}

export interface SessionOptions {
  now?: () => number;
  secondScreenUrls?: string[];
}

export interface BoardRecord {
  at: number;
  round: number;
  health: number;
  board: { unitId: string; star: number; items: string[] }[];
}

/** What the coach reads about the game so far. */
export interface GameRecord {
  view: StateView;
  advice: Advice;
  /** The board each planning phase ended with, from the game files, oldest first. */
  boards: BoardRecord[];
  purchases: { at: number; unitId: string }[];
}

export class Session {
  private state: GameState = initialState();
  private db: GameDatabase | null = null;
  private lineups: readonly EngineLineup[] = [];
  private catalog: Catalog = buildCatalog(null);
  private boards: BoardRecord[] = [];
  private purchases: { at: number; unitId: string }[] = [];
  private coach: CoachView | null = null;
  private settings: Omit<LlmSettingsView, "editable"> | null = null;
  private readonly subscribers = new Set<Subscriber>();
  private readonly eventListeners = new Set<(event: StateEvent) => void>();
  private readonly now: () => number;
  secondScreenUrls: string[];

  constructor(opts: SessionOptions = {}) {
    this.now = opts.now ?? Date.now;
    this.secondScreenUrls = opts.secondScreenUrls ?? [];
  }

  get database(): GameDatabase | null {
    return this.db;
  }

  /** Database and strategy lineups arrived (or changed): resend the catalog and advice. */
  setData(db: GameDatabase, lineups: readonly EngineLineup[]): void {
    this.db = db;
    this.lineups = lineups;
    this.catalog = buildCatalog(db);
    this.broadcast(this.hello());
    this.broadcast(this.snapshot());
  }

  apply(event: StateEvent): void {
    // Mirrors `reduce`: the first carousel after the end-of-game stats starts a new game.
    if (this.state.ended && event.type === "phaseEnd" && event.phase === "draft") {
      this.boards = [];
      this.purchases = [];
    }
    this.state = reduce(this.state, event);
    if (event.type === "fileBoard") {
      // Further writes in the same round (somebody was knocked out) only bring the health up to date.
      const round = this.state.fileRound;
      const last = this.boards.at(-1);
      if (last?.round === round) last.health = event.health;
      else this.boards.push({ at: event.at, round, health: event.health, board: event.board });
    }
    if (event.type === "purchase") this.purchases.push({ at: event.at, unitId: event.unitId });
    this.broadcast(this.snapshot());
    for (const l of this.eventListeners) l(event);
  }

  manual(action: ManualAction): void {
    this.apply({ type: "manual", at: this.now(), action });
  }

  /** Called after every applied event (the coach's auto-ask listens here). */
  onEvent(listener: (event: StateEvent) => void): () => void {
    this.eventListeners.add(listener);
    return () => this.eventListeners.delete(listener);
  }

  record(): GameRecord {
    const v = view(this.state, this.now());
    return { view: v, advice: this.advice(v), boards: [...this.boards], purchases: [...this.purchases] };
  }

  setCoach(coach: CoachView | null): void {
    this.coach = coach;
    this.broadcast({ type: "coach", coach });
  }

  setSettings(settings: Omit<LlmSettingsView, "editable">): void {
    this.settings = settings;
    for (const s of this.subscribers) s.send(this.settingsFor(s));
  }

  hello(): ServerMessage {
    return { type: "hello", catalog: this.catalog, secondScreenUrls: this.secondScreenUrls };
  }

  snapshot(): ServerMessage {
    const v = view(this.state, this.now());
    return { type: "state", view: v, advice: this.advice(v) };
  }

  /** Sends the catalog, state, coach answer and settings to the new subscriber, then every change. */
  subscribe(listener: Listener, opts: { local?: boolean } = {}): () => void {
    const sub: Subscriber = { send: listener, local: opts.local ?? false };
    this.subscribers.add(sub);
    listener(this.hello());
    listener(this.snapshot());
    if (this.coach) listener({ type: "coach", coach: this.coach });
    if (this.settings) listener(this.settingsFor(sub));
    return () => this.subscribers.delete(sub);
  }

  private advice(v: StateView): Advice {
    return this.db ? advise(v, this.db, this.lineups) : NO_ADVICE;
  }

  private settingsFor(sub: Subscriber): ServerMessage {
    return { type: "settings", llm: { ...this.settings!, editable: sub.local } };
  }

  private broadcast(message: ServerMessage): void {
    for (const s of this.subscribers) s.send(message);
  }
}

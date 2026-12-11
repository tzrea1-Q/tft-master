// One game session in the main process: folds every source's events into the
// state model, keeps the game record the coach reads (boards per planning
// phase, purchases), and tells subscribers (WebSocket clients) what to render.

import {
  advise,
  initialState,
  NO_ADVICE,
  NO_PLAN,
  reduce,
  updatePlan,
  view,
  type Advice,
  type Catalog,
  type CoachView,
  type EngineLineup,
  type EngineSeason,
  type GameState,
  type LlmSettingsView,
  type ManualAction,
  type PlanState,
  type ScreenStatus,
  type SecondScreenStatus,
  type ServerMessage,
  type StateEvent,
  type StateView,
} from "@tft-master/core";
import type { GameDatabase, Library } from "@tft-master/data";
import { buildCatalog } from "./catalog.ts";

type Listener = (message: ServerMessage) => void;

interface Subscriber {
  send: Listener;
  /** A loopback connection (the desktop window). */
  local: boolean;
}

export interface SessionOptions {
  now?: () => number;
  /** Shown on the settings page. */
  appVersion?: string;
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
  private readonly appVersion: string | null;
  private state: GameState = initialState();
  private db: GameDatabase | null = null;
  private lineups: readonly EngineLineup[] = [];
  private library: string | null = null;
  private season: EngineSeason | null = null;
  private catalog: Catalog = buildCatalog(null, null);
  private plan: PlanState = NO_PLAN;
  private boards: BoardRecord[] = [];
  private purchases: { at: number; unitId: string }[] = [];
  private coach: CoachView | null = null;
  private settings: Omit<LlmSettingsView, "editable"> | null = null;
  private screen: ScreenStatus | null = null;
  private secondScreen: SecondScreenStatus | null = null;
  private bilibili: boolean | null = null;
  private readonly subscribers = new Set<Subscriber>();
  private readonly eventListeners = new Set<(event: StateEvent) => void>();
  private readonly now: () => number;

  constructor(opts: SessionOptions = {}) {
    this.now = opts.now ?? Date.now;
    this.appVersion = opts.appVersion ?? null;
  }

  get database(): GameDatabase | null {
    return this.db;
  }

  /** What the engine goes by, for working out a review; null until the database is in. */
  get engineData(): { db: GameDatabase; lineups: readonly EngineLineup[]; season: EngineSeason } | null {
    return this.db && this.season ? { db: this.db, lineups: this.lineups, season: this.season } : null;
  }

  /** The lineups advice goes by now, kept with each game (issue 28). */
  get lineupsInUse(): readonly EngineLineup[] {
    return this.lineups;
  }

  /** The strategy library in use, by id; null until one is in. */
  get libraryId(): string | null {
    return this.library;
  }

  /** Database and strategy lineups arrived (or changed): resend the catalog and advice. */
  setData(db: GameDatabase, library: Library, season: EngineSeason | null = null, libraries?: readonly Library[]): void {
    this.season = season;
    this.db = db;
    this.lineups = library.lineups;
    this.library = library.id;
    this.catalog = buildCatalog(db, library, season, libraries);
    this.updatePlan();
    this.broadcast(this.hello());
    this.broadcast(this.snapshot());
  }

  apply(event: StateEvent): void {
    if (event.type === "screen") {
      // The screen is read every second or two and mostly says what it said before.
      const before = JSON.stringify(this.view());
      const next = reduce(this.state, event);
      const same = JSON.stringify(view(next, this.now())) === before;
      this.state = next;
      if (!same) this.publish(event);
      return;
    }
    // Mirrors `reduce`: the game ends for the player, a new one loads, or (its loading
    // missed) the first carousel after the end-of-game stats starts it.
    const over = event.type === "gameEnd" || event.type === "gameStart";
    if (over || (this.state.ended && event.type === "phaseEnd" && event.phase === "draft")) {
      this.boards = [];
      this.purchases = [];
      this.plan = NO_PLAN;
    }
    const before = this.view();
    this.state = reduce(this.state, event);
    const fought = before.round?.phase === "combat" && this.state.ended === false && this.view().round?.phase !== "combat";
    if (fought) this.updatePlan(before.gold?.value ?? null);
    if (event.type === "fileBoard") {
      // Further writes in the same round (somebody was knocked out) only bring the health up to date.
      const round = this.state.fileRound;
      const last = this.boards.at(-1);
      if (last?.round === round) last.health = event.health;
      else this.boards.push({ at: event.at, round, health: event.health, board: event.board });
    }
    if (event.type === "purchase") this.purchases.push({ at: event.at, unitId: event.unitId });
    this.publish(event);
  }

  private publish(event: StateEvent): void {
    this.updatePlan();
    this.refresh();
    for (const l of this.eventListeners) l(event);
  }

  /** Sends the state again: what the screen said may have expired. */
  refresh(): void {
    this.broadcast(this.snapshot());
  }

  view(): StateView {
    return view(this.state, this.now());
  }

  manual(action: ManualAction): void {
    this.apply({ type: "manual", at: this.now(), action });
  }

  /** Called after every applied event (the coach's auto-ask listens here). */
  onEvent(listener: (event: StateEvent) => void): () => void {
    this.eventListeners.add(listener);
    return () => this.eventListeners.delete(listener);
  }

  /** `planningLabel`: as it will be in that planning phase, as far as that is known. */
  record(planningLabel?: string): GameRecord {
    const now = this.view();
    const v: StateView = planningLabel && now.round ? { ...now, shop: null, round: { ...now.round, label: planningLabel, phase: "planning" } } : now;
    const plan = planningLabel ? this.planFor(v) : this.plan;
    return { view: v, advice: this.advice(v, plan), boards: [...this.boards], purchases: [...this.purchases] };
  }

  setCoach(coach: CoachView | null): void {
    this.coach = coach;
    this.broadcast({ type: "coach", coach });
  }

  setSettings(settings: Omit<LlmSettingsView, "editable">): void {
    this.settings = settings;
    for (const s of this.subscribers) s.send(this.settingsFor(s));
  }

  setScreen(screen: ScreenStatus): void {
    this.screen = screen;
    for (const s of this.subscribers) s.send({ type: "screen", screen: { ...screen, editable: s.local } });
  }

  /** The page open to phones (S28), as the settings page shows it. */
  setSecondScreen(status: SecondScreenStatus): void {
    this.secondScreen = status;
    for (const s of this.subscribers) s.send({ type: "secondScreen", secondScreen: { ...status, editable: s.local } });
  }

  /** The user's Bilibili account (S38): nothing for a phone to know. */
  setBilibili(signedIn: boolean): void {
    this.bilibili = signedIn;
    for (const s of this.subscribers) if (s.local) s.send({ type: "bilibili", signedIn });
  }

  hello(): ServerMessage {
    return { type: "hello", catalog: this.catalog, ...(this.appVersion ? { appVersion: this.appVersion } : {}) };
  }

  snapshot(): ServerMessage {
    const v = this.view();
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
    if (this.screen) listener({ type: "screen", screen: { ...this.screen, editable: sub.local } });
    if (this.secondScreen) listener({ type: "secondScreen", secondScreen: { ...this.secondScreen, editable: sub.local } });
    if (this.bilibili !== null && sub.local) listener({ type: "bilibili", signedIn: this.bilibili });
    return () => this.subscribers.delete(sub);
  }

  private advice(v: StateView, plan = this.plan): Advice {
    return this.db ? advise(v, this.db, this.lineups, this.season, plan) : NO_ADVICE;
  }

  /** `combatGold` is the gold a combat just ended with, if one did. */
  private updatePlan(combatGold: number | null = null): void {
    this.plan = this.planFor(this.view(), combatGold);
  }

  private planFor(v: StateView, combatGold: number | null = null): PlanState {
    return this.db ? updatePlan(this.plan, v, this.db, this.lineups, this.season, combatGold) : this.plan;
  }

  private settingsFor(sub: Subscriber): ServerMessage {
    return { type: "settings", llm: { ...this.settings!, editable: sub.local } };
  }

  private broadcast(message: ServerMessage): void {
    for (const s of this.subscribers) s.send(message);
  }
}

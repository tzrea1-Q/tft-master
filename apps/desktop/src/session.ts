// One game session in the main process: folds every source's events into the
// state model and tells subscribers (WebSocket clients) what to render.

import {
  advise,
  initialState,
  NO_ADVICE,
  reduce,
  view,
  type Catalog,
  type EngineLineup,
  type GameState,
  type ManualAction,
  type ServerMessage,
  type StateEvent,
} from "@tft-master/core";
import type { GameDatabase } from "@tft-master/data";
import { buildCatalog } from "./catalog.ts";

type Listener = (message: ServerMessage) => void;

export interface SessionOptions {
  now?: () => number;
  secondScreenUrl?: string | null;
}

export class Session {
  private state: GameState = initialState();
  private db: GameDatabase | null = null;
  private lineups: readonly EngineLineup[] = [];
  private catalog: Catalog = buildCatalog(null);
  private readonly listeners = new Set<Listener>();
  private readonly now: () => number;
  secondScreenUrl: string | null;

  constructor(opts: SessionOptions = {}) {
    this.now = opts.now ?? Date.now;
    this.secondScreenUrl = opts.secondScreenUrl ?? null;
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
    this.state = reduce(this.state, event);
    this.broadcast(this.snapshot());
  }

  manual(action: ManualAction): void {
    this.apply({ type: "manual", at: this.now(), action });
  }

  hello(): ServerMessage {
    return { type: "hello", catalog: this.catalog, secondScreenUrl: this.secondScreenUrl };
  }

  snapshot(): ServerMessage {
    const v = view(this.state, this.now());
    return { type: "state", view: v, advice: this.db ? advise(v, this.db, this.lineups) : NO_ADVICE };
  }

  /** Sends the catalog and current state to the new subscriber, then every change. */
  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    listener(this.hello());
    listener(this.snapshot());
    return () => this.listeners.delete(listener);
  }

  private broadcast(message: ServerMessage): void {
    for (const l of this.listeners) l(message);
  }
}

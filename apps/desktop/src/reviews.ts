// Answers the review page (issue 26): the recorded games, the facts of one
// (S25), one of its rounds, and the coach's diagnosis (S26). Facts are worked
// out when asked, from the game record. The diagnosis is written the first time
// a game is opened with an LLM set up, streamed to the pages that are open on
// it, and kept in the record; it is written again only when asked.

import { renderFacts, reviewFacts, frameView, gameView, reviewable } from "@tft-master/review";
import { writeReview, type LlmConfig } from "@tft-master/coach";
import type { ClientMessage, ReviewDiagnosis, ReviewFacts, ServerMessage } from "@tft-master/core";
import type { GameRecordStore, GameReview, GameRow } from "@tft-master/record";
import type { ClientContext } from "./server.ts";
import type { Session } from "./session.ts";

export interface ReviewsOptions {
  store: GameRecordStore | null;
  session: Session;
  /** The model as set up now; null without one. */
  llm: () => LlmConfig | null;
  log?: (line: string) => void;
  fetch?: typeof fetch;
  now?: () => number;
}

type Reply = (message: ServerMessage) => void;
type Message = Extract<ClientMessage, { type: "review" }>;

/** How often a diagnosis being written is sent on, at most. */
const STREAM_MS = 250;

const kept = (r: GameReview): ReviewDiagnosis => ({
  status: "done", diagnosis: r.diagnosis, lessons: r.lessons, problems: r.problems, error: null, createdAt: r.createdAt,
});

export class Reviews {
  private readonly writing = new Map<number, { listeners: Set<Reply>; last: ReviewDiagnosis }>();
  private readonly opts: ReviewsOptions;

  constructor(opts: ReviewsOptions) {
    this.opts = opts;
  }

  /** A broken record answers with an error; it never takes the app down. */
  handle(message: Message, ctx: ClientContext): void {
    try {
      this.answer(message, ctx.reply);
    } catch (error) {
      this.opts.log?.(`Review failed: ${String(error)}`);
      if (message.action === "list") ctx.reply({ type: "reviewList", games: [] });
      else if (message.action === "frame") ctx.reply({ type: "reviewFrame", gameId: message.gameId, frame: null });
      else ctx.reply({ type: "review", gameId: message.gameId, facts: null, reason: "这局的记录读不了", diagnosis: null, canWrite: false });
    }
  }

  /** Resolves once nothing is being written (tests). */
  async idle(): Promise<void> {
    while (this.writing.size) await new Promise((r) => setTimeout(r, 5));
  }

  private answer(message: Message, reply: Reply): void {
    const { store, session } = this.opts;
    if (message.action === "list") {
      const lineups = session.engineData?.lineups ?? [];
      const games = store?.games().flatMap((game) => {
        const last = store.lastFrame(game.id);
        // A game the app saw nothing of but its start has nothing to review.
        return last ? [gameView(game, last, lineups)] : [];
      }) ?? [];
      reply({ type: "reviewList", games });
      return;
    }
    const { gameId } = message;
    if (message.action === "frame") {
      const game = store?.game(gameId) ?? null;
      const frame = game && store ? frameView(store.frames(gameId), message.roundIndex, game.selfPuuid) : null;
      reply({ type: "reviewFrame", gameId, frame });
      return;
    }
    const canWrite = this.opts.llm() !== null;
    const worked = this.facts(gameId);
    if ("reason" in worked) {
      reply({ type: "review", gameId, facts: null, reason: worked.reason, diagnosis: null, canWrite: false });
      return;
    }
    const running = this.writing.get(gameId);
    const stored = store!.review(gameId);
    if (message.action === "open") {
      reply({ type: "review", gameId, facts: worked.facts, reason: null, diagnosis: running?.last ?? (stored ? kept(stored) : null), canWrite });
      if (running) running.listeners.add(reply);
      else if (!stored && canWrite) this.write(gameId, worked.facts, reply);
      return;
    }
    // Asked to write it (again).
    if (running) running.listeners.add(reply);
    else if (canWrite) this.write(gameId, worked.facts, reply);
  }

  private facts(gameId: number): { game: GameRow; facts: ReviewFacts } | { reason: string } {
    const { store, session } = this.opts;
    const game = store?.game(gameId) ?? null;
    if (!game || !store) return { reason: "找不到这局的记录" };
    const data = session.engineData;
    if (!data) return { reason: "游戏数据还没加载，稍后再试" };
    const events = store.events(gameId);
    const frames = store.frames(gameId);
    if (!reviewable(events, frames)) return { reason: "这局是旧版本记录的，缺复盘要用的数据" };
    return { game, facts: reviewFacts({ game, frames, events, lineups: data.lineups, season: data.season, db: data.db }) };
  }

  private write(gameId: number, facts: ReviewFacts, reply: Reply): void {
    const config = this.opts.llm();
    const data = this.opts.session.engineData;
    if (!config || !data) return;
    const now = this.opts.now ?? Date.now;
    const entry = {
      listeners: new Set([reply]),
      last: { status: "writing", diagnosis: [], lessons: [], problems: [], error: null, createdAt: null } as ReviewDiagnosis,
    };
    this.writing.set(gameId, entry);
    let sentAt = 0;
    const send = (diagnosis: ReviewDiagnosis, force = false) => {
      entry.last = diagnosis;
      if (!force && now() - sentAt < STREAM_MS) return;
      sentAt = now();
      for (const listener of entry.listeners) {
        try {
          listener({ type: "reviewDiagnosis", gameId, diagnosis });
        } catch {
          entry.listeners.delete(listener);
        }
      }
    };
    send(entry.last, true);

    const started = now();
    void writeReview({
      config, facts, factsText: renderFacts(facts, data.db, data.lineups), db: data.db,
      ...(this.opts.fetch ? { fetch: this.opts.fetch } : {}),
      onText: (_stage, text) => {
        // The rewrite starts over: what is shown follows whichever is being written.
        const m = /【诊断】([\s\S]*?)(?:【教训】([\s\S]*))?$/.exec(text);
        const bullets = (part: string | undefined) => (part ?? "").split("\n").map((l) => l.replace(/^\s*(?:[-*•]|\d+[.、)])\s*/, "").trim()).filter(Boolean);
        if (m) send({ ...entry.last, diagnosis: bullets(m[1]), lessons: bullets(m[2]) });
      },
    }).then((r) => {
      const runs = [r.first, ...(r.rewrite ? [r.rewrite] : [])];
      const review: GameReview = {
        gameId, createdAt: now(), model: config.model, text: r.shown.chat.text,
        diagnosis: r.shown.notes.diagnosis, lessons: r.shown.notes.lessons, problems: r.shown.problems.map((p) => p.message),
        seconds: Math.round((now() - started) / 100) / 10,
        usage: {
          promptTokens: runs.reduce((s, x) => s + (x.chat.usage?.promptTokens ?? 0), 0),
          completionTokens: runs.reduce((s, x) => s + (x.chat.usage?.completionTokens ?? 0), 0),
        },
      };
      this.opts.store?.saveReview(review);
      this.opts.log?.(`Review of game ${gameId} written in ${review.seconds} s${review.problems.length ? `, ${review.problems.length} left at odds with the facts` : ""}`);
      send(kept(review), true);
    }, (error: unknown) => {
      this.opts.log?.(`Review of game ${gameId} failed: ${String(error)}`);
      send({ ...entry.last, status: "error", error: error instanceof Error ? error.message : String(error) }, true);
    }).finally(() => this.writing.delete(gameId));
  }
}

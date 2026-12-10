// Answers the review page (issue 26): the recorded games, the facts of one
// (S25), one of its rounds, and the coach's diagnosis (S26). Facts are worked
// out when asked, from the game record. The diagnosis is written the first time
// a game is opened with an LLM set up, streamed to the pages that are open on
// it, and kept in the record; it is written again only when asked.

import { renderFacts, renderQuestionContext, reviewFacts, frameView, gameView, reviewable } from "@tft-master/review";
import { askReview, writeReview, type LlmConfig } from "@tft-master/coach";
import type { ClientMessage, EngineLineup, ReviewDiagnosis, ReviewFacts, ReviewQA, ServerMessage } from "@tft-master/core";
import type { GameRecordStore, GameReview, GameRow, ReviewQuestion } from "@tft-master/record";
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

/** How often a diagnosis or answer being written is sent on, at most. */
const STREAM_MS = 250;
/** Earlier questions about the game the coach is reminded of. */
const HISTORY = 3;

const asked = (q: ReviewQuestion): ReviewQA => ({ id: q.id, question: q.question, status: "done", answer: q.answer, problems: q.problems, error: null });

const kept = (r: GameReview): ReviewDiagnosis => ({
  status: "done", diagnosis: r.diagnosis, lessons: r.lessons, problems: r.problems, error: null, createdAt: r.createdAt,
});

export class Reviews {
  private readonly writing = new Map<number, { listeners: Set<Reply>; last: ReviewDiagnosis }>();
  /** Questions being answered: their ids, so idle() can wait for them. */
  private readonly answering = new Set<number>();
  /** Ids of answers being written; kept ones have the record's (small) ids. */
  private nextId = Date.now();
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
      else if (message.action === "ask") {
        ctx.reply({ type: "reviewAnswer", gameId: message.gameId, qa: { id: this.nextId++, question: message.question, status: "error", answer: "", problems: [], error: "这局的记录读不了" } });
      } else ctx.reply({ type: "review", gameId: message.gameId, facts: null, reason: "这局的记录读不了", diagnosis: null, canWrite: false, chat: [] });
    }
  }

  /** Resolves once nothing is being written (tests). */
  async idle(): Promise<void> {
    while (this.writing.size || this.answering.size) await new Promise((r) => setTimeout(r, 5));
  }

  private answer(message: Message, reply: Reply): void {
    const { store } = this.opts;
    if (message.action === "list") {
      const games = store?.games().flatMap((game) => {
        const last = store.lastFrame(game.id);
        // A game the app saw nothing of but its start has nothing to review.
        return last ? [gameView(game, last, this.lineupsOf(game.id))] : [];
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
    if (message.action === "ask") {
      this.ask(gameId, message.question, worked, reply);
      return;
    }
    if ("reason" in worked) {
      reply({ type: "review", gameId, facts: null, reason: worked.reason, diagnosis: null, canWrite: false, chat: [] });
      return;
    }
    const running = this.writing.get(gameId);
    const stored = store!.review(gameId);
    if (message.action === "open") {
      reply({
        type: "review", gameId, facts: worked.facts, reason: null, diagnosis: running?.last ?? (stored ? kept(stored) : null), canWrite,
        chat: store!.questions(gameId).map(asked),
      });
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
    return { game, facts: reviewFacts({ game, frames, events, lineups: this.lineupsOf(gameId), season: data.season, db: data.db }) };
  }

  /**
   * The lineups a game was advised by, as they were then (issue 28), so changing
   * a guide later does not change the review; the ones in use for a game
   * recorded before they were kept.
   */
  private lineupsOf(gameId: number): readonly EngineLineup[] {
    const kept = this.opts.store?.gameLineups<EngineLineup>(gameId) ?? [];
    return kept.length ? kept : this.opts.session.engineData?.lineups ?? [];
  }

  /** Answers a question about the game from its facts, its diagnosis and the rounds the question names. */
  private ask(gameId: number, question: string, worked: { game: GameRow; facts: ReviewFacts } | { reason: string }, reply: Reply): void {
    const id = this.nextId++;
    const config = this.opts.llm();
    const data = this.opts.session.engineData;
    const fail = (error: string) => reply({ type: "reviewAnswer", gameId, qa: { id, question, status: "error", answer: "", problems: [], error } });
    if ("reason" in worked) return fail(worked.reason);
    if (!config || !data) return fail("在「设置」里配好 LLM 才能追问");
    const { store } = this.opts;
    const { facts, game } = worked;
    const frames = store!.frames(gameId);
    const given = renderQuestionContext({
      facts, frame: (roundIndex) => frameView(frames, roundIndex, game.selfPuuid), notes: store!.review(gameId), question,
      db: data.db, lineups: this.lineupsOf(gameId),
    });
    const history = store!.questions(gameId).slice(-HISTORY).map(({ question: q, answer }) => ({ question: q, answer }));
    const now = this.opts.now ?? Date.now;
    let sentAt = 0;
    const send = (qa: ReviewQA, force = false) => {
      if (!force && now() - sentAt < STREAM_MS) return;
      sentAt = now();
      try {
        reply({ type: "reviewAnswer", gameId, qa });
      } catch {
        // The page has gone; the answer is still kept.
      }
    };
    const writing = (answer: string): ReviewQA => ({ id, question, status: "writing", answer, problems: [], error: null });
    send(writing(""), true);
    this.answering.add(id);
    void askReview({
      config, facts, given, question, history, db: data.db,
      ...(this.opts.fetch ? { fetch: this.opts.fetch } : {}),
      onText: (_stage, text) => send(writing(text)),
    }).then((r) => {
      const problems = r.problems.map((p) => p.message);
      store!.addQuestion({ gameId, at: now(), question, answer: r.text, problems });
      send({ id, question, status: "done", answer: r.text, problems, error: null }, true);
    }, (error: unknown) => {
      this.opts.log?.(`Question about game ${gameId} failed: ${String(error)}`);
      send({ id, question, status: "error", answer: "", problems: [], error: error instanceof Error ? error.message : String(error) }, true);
    }).finally(() => this.answering.delete(id));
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
      config, facts, factsText: renderFacts(facts, data.db, this.lineupsOf(gameId)), db: data.db,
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

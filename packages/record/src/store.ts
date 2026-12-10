// Local SQLite storage of game records, on Node's built-in node:sqlite (works
// in Electron 45's Node 24 and in Node 22 for development; no native module).

import { createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import type { CoachEntry, Frame, GameRow, GameReview, RecordedEvent, RecordSource, ReviewQuestion } from "./types.ts";

const SCHEMA = `
CREATE TABLE IF NOT EXISTS games (
  id INTEGER PRIMARY KEY,
  source TEXT NOT NULL,
  started_at INTEGER NOT NULL,
  ended_at INTEGER,
  placement INTEGER,
  last_label TEXT,
  data_version TEXT,
  self_puuid TEXT,
  library TEXT
);
CREATE TABLE IF NOT EXISTS frames (
  game_id INTEGER NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  round_index INTEGER NOT NULL,
  label TEXT,
  at INTEGER NOT NULL,
  state TEXT NOT NULL,
  advice TEXT NOT NULL,
  raw TEXT,
  coach TEXT NOT NULL DEFAULT '[]',
  PRIMARY KEY (game_id, round_index)
);
CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY,
  game_id INTEGER NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  at INTEGER NOT NULL,
  round_index INTEGER NOT NULL,
  kind TEXT NOT NULL,
  data TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS events_game ON events(game_id, at);
CREATE TABLE IF NOT EXISTS review_questions (
  id INTEGER PRIMARY KEY,
  game_id INTEGER NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  at INTEGER NOT NULL,
  question TEXT NOT NULL,
  answer TEXT NOT NULL,
  problems TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS lineups (
  hash TEXT PRIMARY KEY,
  data TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS game_lineups (
  game_id INTEGER NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  hash TEXT NOT NULL REFERENCES lineups(hash),
  seq INTEGER NOT NULL,
  PRIMARY KEY (game_id, hash)
);
CREATE TABLE IF NOT EXISTS reviews (
  game_id INTEGER PRIMARY KEY REFERENCES games(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  model TEXT,
  text TEXT NOT NULL,
  diagnosis TEXT NOT NULL,
  lessons TEXT NOT NULL,
  problems TEXT NOT NULL,
  seconds REAL,
  usage TEXT
);
`;

type Row = Record<string, unknown>;
const n = (v: unknown) => (v === null || v === undefined ? null : Number(v));
const s = (v: unknown) => (v === null || v === undefined ? null : String(v));

function toGame(r: Row): GameRow {
  return {
    id: Number(r.id),
    source: r.source as RecordSource,
    startedAt: Number(r.started_at),
    endedAt: n(r.ended_at),
    placement: n(r.placement),
    lastLabel: s(r.last_label),
    dataVersion: s(r.data_version),
    selfPuuid: s(r.self_puuid),
    library: s(r.library),
  };
}

function toFrame(r: Row): Frame {
  return {
    gameId: Number(r.game_id),
    roundIndex: Number(r.round_index),
    label: s(r.label),
    at: Number(r.at),
    state: JSON.parse(String(r.state)) as Frame["state"],
    advice: JSON.parse(String(r.advice)) as Frame["advice"],
    raw: s(r.raw),
    coach: JSON.parse(String(r.coach)) as CoachEntry[],
  };
}

export class GameRecordStore {
  private readonly db: DatabaseSync;

  /** Opens (and creates if needed) the record database; ":memory:" for tests. */
  constructor(path: string) {
    this.db = new DatabaseSync(path);
    if (path !== ":memory:") this.db.exec("PRAGMA journal_mode = WAL");
    this.db.exec("PRAGMA foreign_keys = ON");
    // Records made before a column existed get it; CREATE TABLE IF NOT EXISTS leaves them as they were.
    const columns = (this.db.prepare("PRAGMA table_info(games)").all() as Row[]).map((c) => String(c.name));
    if (columns.length && !columns.includes("library")) this.db.exec("ALTER TABLE games ADD COLUMN library TEXT");
    this.db.exec(SCHEMA);
  }

  startGame(game: { source: RecordSource; startedAt: number; dataVersion?: string | null; selfPuuid?: string | null }): number {
    const r = this.db
      .prepare("INSERT INTO games (source, started_at, data_version, self_puuid) VALUES (?, ?, ?, ?)")
      .run(game.source, game.startedAt, game.dataVersion ?? null, game.selfPuuid ?? null);
    return Number(r.lastInsertRowid);
  }

  updateGame(
    id: number,
    patch: Partial<Pick<GameRow, "endedAt" | "placement" | "lastLabel" | "dataVersion" | "selfPuuid">>,
  ): void {
    const columns: Record<string, string> = {
      endedAt: "ended_at",
      placement: "placement",
      lastLabel: "last_label",
      dataVersion: "data_version",
      selfPuuid: "self_puuid",
    };
    const keys = Object.keys(patch).filter((k) => k in columns) as (keyof typeof patch)[];
    if (keys.length === 0) return;
    this.db
      .prepare(`UPDATE games SET ${keys.map((k) => `${columns[k]} = ?`).join(", ")} WHERE id = ?`)
      .run(...keys.map((k) => patch[k] ?? null), id);
  }

  /**
   * The lineups a game was advised by, as they were (issue 28): each version is
   * kept once, by its content, so a review is worked out by the guides of its
   * day however they change after.
   */
  saveLineups<T extends { id: string }>(gameId: number, library: string | null, lineups: readonly T[]): void {
    this.db.prepare("UPDATE games SET library = ? WHERE id = ?").run(library, gameId);
    const next = this.db.prepare("SELECT COALESCE(MAX(seq), 0) + 1 AS seq FROM game_lineups WHERE game_id = ?");
    const keep = this.db.prepare("INSERT OR IGNORE INTO lineups (hash, data) VALUES (?, ?)");
    const link = this.db.prepare("INSERT INTO game_lineups (game_id, hash, seq) VALUES (?, ?, ?) ON CONFLICT DO UPDATE SET seq = excluded.seq");
    let seq = Number((next.get(gameId) as Row).seq);
    for (const lineup of lineups) {
      const data = JSON.stringify(lineup);
      const hash = createHash("sha256").update(data).digest("hex");
      keep.run(hash, data);
      link.run(gameId, hash, seq++);
    }
  }

  /** The lineups a game was advised by, the last version of each; none for a game recorded before issue 28. */
  gameLineups<T extends { id: string }>(gameId: number): T[] {
    const rows = this.db
      .prepare("SELECT l.data FROM game_lineups g JOIN lineups l ON l.hash = g.hash WHERE g.game_id = ? ORDER BY g.seq")
      .all(gameId) as Row[];
    const byId = new Map<string, T>();
    for (const r of rows) {
      const lineup = JSON.parse(String(r.data)) as T;
      byId.delete(lineup.id);
      byId.set(lineup.id, lineup);
    }
    return [...byId.values()];
  }

  /** Inserts or replaces the frame of a planning phase. A null `raw` keeps the stored snapshot. */
  saveFrame(frame: Frame): void {
    this.db
      .prepare(
        `INSERT INTO frames (game_id, round_index, label, at, state, advice, raw, coach)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (game_id, round_index) DO UPDATE SET
           label = excluded.label, state = excluded.state, advice = excluded.advice,
           raw = COALESCE(excluded.raw, frames.raw), coach = excluded.coach`,
      )
      .run(
        frame.gameId,
        frame.roundIndex,
        frame.label,
        frame.at,
        JSON.stringify(frame.state),
        JSON.stringify(frame.advice),
        frame.raw,
        JSON.stringify(frame.coach),
      );
  }

  addEvent(event: RecordedEvent): void {
    this.db
      .prepare("INSERT INTO events (game_id, at, round_index, kind, data) VALUES (?, ?, ?, ?, ?)")
      .run(event.gameId, event.at, event.roundIndex, event.kind, JSON.stringify(event.data));
  }

  /** Newest first. */
  games(): GameRow[] {
    return (this.db.prepare("SELECT * FROM games ORDER BY started_at DESC, id DESC").all() as Row[]).map(toGame);
  }

  game(id: number): GameRow | null {
    const r = this.db.prepare("SELECT * FROM games WHERE id = ?").get(id) as Row | undefined;
    return r ? toGame(r) : null;
  }

  /** Frames of a game in round order. */
  frames(gameId: number): Frame[] {
    return (
      this.db.prepare("SELECT * FROM frames WHERE game_id = ? ORDER BY round_index").all(gameId) as Row[]
    ).map(toFrame);
  }

  /** The last frame of a game, or null if it has none. */
  lastFrame(gameId: number): Frame | null {
    const r = this.db.prepare("SELECT * FROM frames WHERE game_id = ? ORDER BY round_index DESC LIMIT 1").get(gameId) as Row | undefined;
    return r ? toFrame(r) : null;
  }

  /** One frame by planning-phase index or by round label such as "4-2". */
  frame(gameId: number, round: number | string): Frame | null {
    const r = (
      typeof round === "number"
        ? this.db.prepare("SELECT * FROM frames WHERE game_id = ? AND round_index = ?").get(gameId, round)
        : this.db.prepare("SELECT * FROM frames WHERE game_id = ? AND label = ? ORDER BY round_index LIMIT 1").get(gameId, round)
    ) as Row | undefined;
    return r ? toFrame(r) : null;
  }

  events(gameId: number): RecordedEvent[] {
    return (this.db.prepare("SELECT * FROM events WHERE game_id = ? ORDER BY at, id").all(gameId) as Row[]).map((r) => ({
      gameId: Number(r.game_id),
      at: Number(r.at),
      roundIndex: Number(r.round_index),
      kind: String(r.kind),
      data: JSON.parse(String(r.data)) as unknown,
    }));
  }

  /** The review the coach wrote of a game (S26); writing it again replaces it. */
  saveReview(review: GameReview): void {
    this.db
      .prepare(
        `INSERT INTO reviews (game_id, created_at, model, text, diagnosis, lessons, problems, seconds, usage)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (game_id) DO UPDATE SET created_at = excluded.created_at, model = excluded.model, text = excluded.text,
           diagnosis = excluded.diagnosis, lessons = excluded.lessons, problems = excluded.problems, seconds = excluded.seconds, usage = excluded.usage`,
      )
      .run(review.gameId, review.createdAt, review.model, review.text, JSON.stringify(review.diagnosis), JSON.stringify(review.lessons),
        JSON.stringify(review.problems), review.seconds, review.usage === null ? null : JSON.stringify(review.usage));
  }

  review(gameId: number): GameReview | null {
    const r = this.db.prepare("SELECT * FROM reviews WHERE game_id = ?").get(gameId) as Row | undefined;
    if (!r) return null;
    return {
      gameId: Number(r.game_id), createdAt: Number(r.created_at), model: s(r.model), text: String(r.text),
      diagnosis: JSON.parse(String(r.diagnosis)) as string[], lessons: JSON.parse(String(r.lessons)) as string[],
      problems: JSON.parse(String(r.problems)) as string[], seconds: n(r.seconds),
      usage: r.usage === null || r.usage === undefined ? null : JSON.parse(String(r.usage)) as GameReview["usage"],
    };
  }

  /** A question asked about a reviewed game and its answer (S27). Returns its id. */
  addQuestion(q: Omit<ReviewQuestion, "id">): number {
    const r = this.db
      .prepare("INSERT INTO review_questions (game_id, at, question, answer, problems) VALUES (?, ?, ?, ?, ?)")
      .run(q.gameId, q.at, q.question, q.answer, JSON.stringify(q.problems));
    return Number(r.lastInsertRowid);
  }

  /** Oldest first. */
  questions(gameId: number): ReviewQuestion[] {
    return (this.db.prepare("SELECT * FROM review_questions WHERE game_id = ? ORDER BY at, id").all(gameId) as Row[]).map((r) => ({
      id: Number(r.id), gameId: Number(r.game_id), at: Number(r.at), question: String(r.question), answer: String(r.answer),
      problems: JSON.parse(String(r.problems)) as string[],
    }));
  }

  deleteGame(id: number): void {
    this.db.prepare("DELETE FROM games WHERE id = ?").run(id);
  }

  /** Runs `fn` in one transaction (many writes during a fast replay). */
  transaction<T>(fn: () => T): T {
    this.db.exec("BEGIN");
    try {
      const out = fn();
      this.db.exec("COMMIT");
      return out;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  close(): void {
    this.db.close();
  }
}

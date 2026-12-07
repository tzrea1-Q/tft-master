// Game state model (issue 21): merges the game files, the log, manual entry and
// screen recognition into one state. `reduce` folds events; `view` resolves
// priorities and expiry at a given time.

export type BenchStatus = "confirmed" | "inferred" | "unknown";

export interface BenchUnit {
  key: string;
  unitId: string;
  star: number;
  status: BenchStatus;
}

export type ManualAction =
  | { kind: "confirm"; key: string }
  | { kind: "confirmAll" }
  | { kind: "addBench"; unitId: string; star: number }
  | { kind: "setBoard"; units: Piece[] }
  | { kind: "setGold"; value: number }
  | { kind: "setLevel"; value: number }
  | { kind: "remove"; key: string }
  | { kind: "setStar"; key: string; star: number };

export interface Piece {
  unitId: string;
  star: number;
  items: string[];
}

export type Phase = "planning" | "combat" | "draft";

export interface Board {
  units: Piece[];
  source: "file" | "manual";
  /** Planning round (count of planning phases) the board was taken in. */
  round: number;
}

export type StateEvent =
  | { type: "phase"; at: number; phase: Phase }
  | { type: "gameEnd"; at: number }
  | { type: "fileBoard"; at: number; health: number; standing: number; board: Piece[] }
  | { type: "purchase"; at: number; unitId: string }
  | { type: "starUp"; at: number; unitId: string; star: number }
  | { type: "screen"; at: number; gold?: number; level?: number }
  | { type: "manual"; at: number; action: ManualAction };

/** Screen-recognition readings older than this are not used (issue 21). */
export const SCREEN_READING_TTL_MS = 5000;

/** Bench slots in the game. */
export const BENCH_SLOTS = 9;

type Stat = "gold" | "level";

export interface Resolved<T> {
  value: T;
  source: "manual" | "screen";
}

/** Stage and round within it, e.g. 2-1. */
export interface RoundLabel {
  stage: number;
  step: number;
}

export interface GameState {
  /** Planning phases seen so far; 0 before the first. */
  round: number;
  phase: Phase | null;
  /** Null until the opening carousel has been seen. */
  label: RoundLabel | null;
  /** The client posted end-of-game stats; the next carousel starts a new game. */
  ended: boolean;
  board: Board | null;
  bench: BenchUnit[];
  nextKey: number;
  /** Own health and placement from the latest game file. */
  health: number | null;
  standing: number | null;
  /** Manual values hold for the planning round they were entered in. */
  manual: Partial<Record<Stat, { value: number; round: number }>>;
  screen: Partial<Record<Stat, { value: number; at: number }>>;
}

export interface StateView {
  health: number | null;
  standing: number | null;
  round: { index: number; label: string | null; phase: Phase } | null;
  gold: Resolved<number> | null;
  level: Resolved<number> | null;
  /** `current` is false once a newer planning phase started without a fresh board. */
  board: (Board & { current: boolean }) | null;
  bench: BenchUnit[];
}

export function initialState(): GameState {
  return {
    round: 0,
    phase: null,
    label: null,
    ended: false,
    board: null,
    bench: [],
    nextKey: 1,
    health: null,
    standing: null,
    manual: {},
    screen: {},
  };
}

function addBench(state: GameState, unitId: string, star: number, status: BenchStatus): GameState {
  return {
    ...state,
    bench: [...state.bench, { key: `b${state.nextKey}`, unitId, star, status }],
    nextKey: state.nextKey + 1,
  };
}

// Prefer to match the least certain bench entry when a unit turns up elsewhere.
const MATCH_ORDER: BenchStatus[] = ["unknown", "inferred", "confirmed"];

function takeFromBench(
  bench: BenchUnit[],
  match: (u: BenchUnit) => boolean,
): { taken: BenchUnit; rest: BenchUnit[] } | null {
  for (const status of MATCH_ORDER) {
    const i = bench.findIndex((u) => u.status === status && match(u));
    if (i >= 0) return { taken: bench[i]!, rest: [...bench.slice(0, i), ...bench.slice(i + 1)] };
  }
  return null;
}

/** One-star copies a unit of this star level is made of. */
const copies = (star: number) => 3 ** (star - 1);

/**
 * Updates the bench for a board change. Units that arrived on the board came off
 * the bench (or were combined from lower-star copies); units that left the board
 * without combining into a higher star are kept as "unknown": the log never
 * records sales, so they may be on the bench or sold (issue 21).
 */
function reconcile(state: GameState, next: Piece[]): GameState {
  const departures = [...(state.board?.units ?? [])];
  const arrivals: Piece[] = [];
  for (const p of next) {
    const i = departures.findIndex((d) => d.unitId === p.unitId && d.star === p.star);
    if (i >= 0) departures.splice(i, 1);
    else arrivals.push(p);
  }

  let bench = state.bench;
  for (const p of arrivals) {
    const moved = takeFromBench(bench, (u) => u.unitId === p.unitId && u.star === p.star);
    if (moved) {
      bench = moved.rest;
      continue;
    }
    // Combined: lower-star copies from the old board, then from the bench, went into it.
    let needed = copies(p.star);
    for (let i = departures.length - 1; i >= 0 && needed > 0; i--) {
      const d = departures[i]!;
      if (d.unitId === p.unitId && d.star < p.star) {
        needed -= copies(d.star);
        departures.splice(i, 1);
      }
    }
    while (needed > 0) {
      const used = takeFromBench(bench, (u) => u.unitId === p.unitId && u.star < p.star);
      if (!used) break;
      bench = used.rest;
      needed -= copies(used.taken.star);
    }
  }

  let nextKey = state.nextKey;
  for (const d of departures) {
    if (next.some((p) => p.unitId === d.unitId && p.star > d.star)) continue;
    bench = [...bench, { key: `b${nextKey++}`, unitId: d.unitId, star: d.star, status: "unknown" }];
  }
  return { ...state, bench, nextKey };
}

/**
 * Three copies of one star level combine into the next. If a copy sits on the
 * board, the result stays there and two bench copies are used; otherwise three
 * bench copies become one higher-star bench unit.
 */
function starUp(state: GameState, unitId: string, star: number): GameState {
  const lower = (u: { unitId: string; star: number }) => u.unitId === unitId && u.star === star - 1;
  const onBoard = state.board?.units.some(lower) ?? false;
  let bench = state.bench;
  for (let n = onBoard ? 2 : 3; n > 0; n--) bench = takeFromBench(bench, lower)?.rest ?? bench;
  const next = { ...state, bench };
  return onBoard ? next : addBench(next, unitId, star, "inferred");
}

/**
 * Next round label. Stage 1 is carousel 1-1, then 1-2..1-4. Every later stage is
 * x-1..x-3, carousel x-4, then x-5..x-7. Checked against two recorded games.
 */
function advanceLabel(label: RoundLabel | null, phase: Phase): RoundLabel | null {
  if (phase === "combat") return label;
  if (phase === "draft") return label ? { ...label, step: label.step + 1 } : { stage: 1, step: 1 };
  if (!label) return null;
  const last = label.stage === 1 ? 4 : 7;
  return label.step >= last ? { stage: label.stage + 1, step: 1 } : { ...label, step: label.step + 1 };
}

function manual(state: GameState, action: ManualAction): GameState {
  switch (action.kind) {
    case "confirm":
      return {
        ...state,
        bench: state.bench.map((u) => (u.key === action.key ? { ...u, status: "confirmed" } : u)),
      };
    case "confirmAll":
      // "全部 ✓" accepts the purchase hints; units of unknown whereabouts need their own answer.
      return {
        ...state,
        bench: state.bench.map((u) => (u.status === "inferred" ? { ...u, status: "confirmed" } : u)),
      };
    case "addBench":
      return addBench(state, action.unitId, action.star, "confirmed");
    case "remove":
      return { ...state, bench: state.bench.filter((u) => u.key !== action.key) };
    case "setStar":
      return {
        ...state,
        bench: state.bench.map((u) =>
          u.key === action.key ? { ...u, star: action.star, status: "confirmed" } : u,
        ),
      };
    case "setBoard":
      return {
        ...reconcile(state, action.units),
        board: { units: action.units, source: "manual", round: state.round },
      };
    case "setGold":
    case "setLevel": {
      const stat: Stat = action.kind === "setGold" ? "gold" : "level";
      return { ...state, manual: { ...state.manual, [stat]: { value: action.value, round: state.round } } };
    }
  }
}

/**
 * The log records purchases but never sales, so without manual entry the bench
 * would only grow. Past nine units the oldest unconfirmed ones must be gone.
 */
function capBench(state: GameState): GameState {
  let excess = state.bench.length - BENCH_SLOTS;
  if (excess <= 0) return state;
  return { ...state, bench: state.bench.filter((u) => u.status === "confirmed" || excess-- <= 0) };
}

export function reduce(state: GameState, event: StateEvent): GameState {
  return capBench(apply(state, event));
}

function apply(state: GameState, event: StateEvent): GameState {
  switch (event.type) {
    case "gameEnd":
      return { ...state, ended: true };
    case "phase":
      if (state.ended && event.phase === "draft") return apply(initialState(), event);
      return {
        ...state,
        phase: event.phase,
        round: event.phase === "planning" ? state.round + 1 : state.round,
        label: advanceLabel(state.label, event.phase),
      };
    case "fileBoard": {
      const withStats = { ...state, health: event.health, standing: event.standing };
      // Within one planning phase manual entry outranks the file; across phases the newer wins.
      if (state.board?.source === "manual" && state.board.round === state.round) return withStats;
      return {
        ...reconcile(withStats, event.board),
        board: { units: event.board, source: "file", round: state.round },
      };
    }
    case "purchase":
      return addBench(state, event.unitId, 1, "inferred");
    case "starUp":
      return starUp(state, event.unitId, event.star);
    case "screen": {
      const screen = { ...state.screen };
      if (event.gold !== undefined) screen.gold = { value: event.gold, at: event.at };
      if (event.level !== undefined) screen.level = { value: event.level, at: event.at };
      return { ...state, screen };
    }
    case "manual":
      return manual(state, event.action);
  }
}

// Same planning round: manual outranks the screen. A new round voids manual values.
function resolve(state: GameState, stat: Stat, now: number): Resolved<number> | null {
  const manual = state.manual[stat];
  if (manual && manual.round === state.round) return { value: manual.value, source: "manual" };
  const screen = state.screen[stat];
  if (screen && now - screen.at <= SCREEN_READING_TTL_MS) return { value: screen.value, source: "screen" };
  return null;
}

export function view(state: GameState, now: number): StateView {
  const board = state.board && { ...state.board, current: state.board.round === state.round };
  return {
    round: state.phase && {
      index: state.round,
      label: state.label && `${state.label.stage}-${state.label.step}`,
      phase: state.phase,
    },
    health: state.health,
    standing: state.standing,
    board,
    bench: state.bench,
    gold: resolve(state, "gold", now),
    level: resolve(state, "level", now),
  };
}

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
  /** Locks the lineup to build; null goes back to the best match. */
  | { kind: "lockLineup"; lineupId: string | null }
  /** Heads for a lineup without locking it: another may take over if clearly better. */
  | { kind: "pickLineup"; lineupId: string }
  /** The player took an augment, or did not after all. */
  | { kind: "takeAugment"; augmentId: string }
  | { kind: "dropAugment"; augmentId: string }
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
  /** Planning round (count of planning phases) the board belongs to. The game file's is the one that round ended with. */
  round: number;
}

export type StateEvent =
  /** `phase` just ended; the state works out which one comes next. */
  | { type: "phaseEnd"; at: number; phase: Phase }
  | { type: "gameEnd"; at: number }
  /** A new game is loading: what was known of the last one is gone (S22). */
  | { type: "gameStart"; at: number }
  | { type: "fileBoard"; at: number; health: number; standing: number; board: Piece[] }
  | { type: "purchase"; at: number; unitId: string }
  | { type: "starUp"; at: number; unitId: string; star: number }
  | ({ type: "screen"; at: number } & ScreenReading)
  | { type: "manual"; at: number; action: ManualAction };

/** A shop slot: a unit, sold out, or something else on offer. */
export type ShopSlot = { kind: "unit"; unitId: string } | { kind: "empty" } | { kind: "other" };

export interface Xp {
  have: number;
  need: number;
}

/** What screen recognition read off the game's HUD. */
export interface ScreenReading {
  /** Round shown, e.g. "3-2"; null or absent when it could not be read. */
  stage?: string | null;
  gold?: number;
  level?: number;
  xp?: Xp | null;
  shop?: ShopSlot[];
  /** Items on the item bench, one id per item (two of one item: twice); null when the bench cannot be seen. */
  items?: string[] | null;
}

/** Screen-recognition readings older than this are not used (issue 21). */
export const SCREEN_READING_TTL_MS = 5000;

/** Augments a player takes in a game. */
const AUGMENTS = 3;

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
  /** When the current phase began. */
  phaseAt: number | null;
  /** Round whose final board the game file has given. */
  fileRound: number;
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
  /** Lineup the user decided on, for this game. */
  lockedLineup: string | null;
  /** Lineup the user last picked, for this game. */
  pickedLineup: string | null;
  /** Augments the user said they took, in order. */
  augments: string[];
  /** The items last seen on the item bench, and when; they stay until seen again. */
  items: { ids: string[]; at: number } | null;
  /** The latest reading since planning began. */
  screen: (ScreenReading & { at: number }) | null;
  /** The gold and level last known, and the planning round they were known in. */
  seen: (Omit<Seen, "rounds"> & { round: number }) | null;
}

/** The gold and level last known, however long ago. */
export interface Seen {
  gold: number | null;
  level: number | null;
  xp: Xp | null;
  /** Planning phases that have begun since. */
  rounds: number;
}

export interface StateView {
  /** The game is over for the player; the next has not begun. Only health and placement are left. */
  ended: boolean;
  health: number | null;
  standing: number | null;
  round: { index: number; label: string | null; phase: Phase; phaseAt: number } | null;
  gold: Resolved<number> | null;
  level: Resolved<number> | null;
  /** XP towards the next level, from the screen. */
  xp: Xp | null;
  /** The five shop slots, from the screen; null when they cannot be seen. */
  shop: ShopSlot[] | null;
  /** `current` is false when a planning phase went by without a fresh board. */
  board: (Board & { current: boolean }) | null;
  bench: BenchUnit[];
  lockedLineup: string | null;
  pickedLineup: string | null;
  augments: string[];
  /** Items last seen on the item bench (screen), one id per item; null when never seen this game. */
  items: string[] | null;
  /** To go by while `gold` and `level` are not known, as when planning has just begun. */
  seen: Seen | null;
}

export function initialState(): GameState {
  return {
    round: 0,
    phase: null,
    phaseAt: null,
    fileRound: 0,
    label: null,
    ended: false,
    board: null,
    bench: [],
    nextKey: 1,
    health: null,
    standing: null,
    manual: {},
    screen: null,
    seen: null,
    lockedLineup: null,
    pickedLineup: null,
    augments: [],
    items: null,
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

/** Every stage from the second on has its carousel at x-4. Checked against twelve recorded games. */
const isCarousel = (label: RoundLabel) => label.stage > 1 && label.step === 4;

/** Stage 1 is carousel 1-1, then 1-2..1-4; every later stage is x-1..x-7. */
function nextLabel(label: RoundLabel): RoundLabel {
  const last = label.stage === 1 ? 4 : 7;
  return label.step >= last ? { stage: label.stage + 1, step: 1 } : { ...label, step: label.step + 1 };
}

/** The planning phase that follows the given round, e.g. 2-5 after 2-3. */
export function nextPlanningLabel(label: string | null): string | null {
  if (!label) return null;
  const [stage, step] = label.split("-").map(Number);
  let next = nextLabel({ stage: stage!, step: step! });
  if (isCarousel(next)) next = nextLabel(next);
  return `${next.stage}-${next.step}`;
}

/** Augments are chosen in these. */
export const AUGMENT_ROUNDS: readonly string[] = ["2-1", "3-2", "4-2"];

/**
 * How long a planning phase lasts, from the log line that starts it: fixed per
 * round, and about 2 s more than the countdown on screen (twelve recorded games).
 */
export function planningSeconds(label: string | null): number {
  if (label === "1-2") return 6;
  if (label === "1-3") return 18;
  if (label === "1-4" || label?.endsWith("-7")) return 22;
  if (label && AUGMENT_ROUNDS.includes(label)) return 52;
  return 32;
}

/** Planning ends in combat; combat in the next planning phase, or in the carousel; a carousel in planning. */
function endPhase(state: GameState, ended: Phase, at: number): GameState {
  const enter = (phase: Phase, label: RoundLabel | null): GameState => ({
    ...state,
    phase,
    phaseAt: at,
    label,
    // Planning opens with income, XP and a new shop.
    screen: phase === "planning" ? null : state.screen,
    // A planning phase whose start was missed counts when it ends.
    round: phase === "planning" || (phase === "combat" && state.phase !== "planning") ? state.round + 1 : state.round,
  });
  const { label } = state;
  switch (ended) {
    case "planning":
      return enter("combat", label);
    case "combat": {
      const next = label && nextLabel(label);
      return next && isCarousel(next) ? enter("draft", next) : enter("planning", next);
    }
    case "draft":
      // The first thing seen of a game is the end of its opening carousel, 1-1.
      if (state.phase === null) return enter("planning", { stage: 1, step: 2 });
      // Without a label the end of combat before this carousel was taken for the start of planning.
      if (!label) return state.phase === "planning" ? { ...state, phaseAt: at } : enter("planning", null);
      return enter("planning", { ...label, step: 5 });
  }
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
    case "lockLineup":
      return { ...state, lockedLineup: action.lineupId };
    case "pickLineup":
      return { ...state, pickedLineup: action.lineupId };
    case "takeAugment":
      // One for each of the three augment rounds.
      return state.augments.includes(action.augmentId) ? state : { ...state, augments: [...state.augments, action.augmentId].slice(-AUGMENTS) };
    case "dropAugment":
      return { ...state, augments: state.augments.filter((id) => id !== action.augmentId) };
    case "setGold":
    case "setLevel": {
      const stat: Stat = action.kind === "setGold" ? "gold" : "level";
      const before = { gold: null, level: null, xp: null, ...state.seen };
      return {
        ...state,
        manual: { ...state.manual, [stat]: { value: action.value, round: state.round } },
        seen: { ...before, [stat]: action.value, xp: stat === "level" ? null : before.xp, round: state.round },
      };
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

/** The log knows of a purchase before the screen is read again: until then, the slot must not be bought twice. */
function takeFromShop(state: GameState, unitId: string): GameState {
  const shop = state.screen?.shop;
  const i = shop?.findIndex((s) => s.kind === "unit" && s.unitId === unitId) ?? -1;
  if (!shop || i < 0) return state;
  return { ...state, screen: { ...state.screen!, shop: shop.map((s, j) => (j === i ? { kind: "empty" } : s)) } };
}

export function reduce(state: GameState, event: StateEvent): GameState {
  return capBench(apply(state, event));
}

function apply(state: GameState, event: StateEvent): GameState {
  switch (event.type) {
    case "gameEnd":
      // Over for the player: nothing of the game is shown any more but where it ended (S22).
      return state.ended ? state : { ...initialState(), ended: true, health: state.health, standing: state.standing };
    case "gameStart":
      return initialState();
    case "phaseEnd":
      if (state.ended && event.phase === "draft") return apply(initialState(), event);
      return state.ended ? state : endPhase(state, event.phase, event.at);
    case "fileBoard": {
      // The client's final write after the end has the placement, and nothing else to show.
      if (state.ended) return { ...state, health: event.health, standing: event.standing };
      // The client writes the board as a planning phase ends, so this is what the
      // player took into combat. It also writes when somebody is knocked out.
      const final = state.phase === "combat" && state.fileRound !== state.round;
      const round = state.phase === "planning" ? state.round - 1 : state.round;
      const next = { ...state, health: event.health, standing: event.standing, fileRound: final ? state.round : state.fileRound };
      // What the user entered this round is newer than anything but the round's final board.
      if (state.board?.source === "manual" && state.board.round === state.round && !final) return next;
      return { ...reconcile(next, event.board), board: { units: event.board, source: "file", round } };
    }
    case "purchase":
      if (state.ended) return state;
      return addBench(takeFromShop(state, event.unitId), event.unitId, 1, "inferred");
    case "starUp":
      return state.ended ? state : starUp(state, event.unitId, event.star);
    case "screen": {
      const { label } = state;
      if (state.ended) return state;
      // Between rounds the log and the screen are out of step for a moment.
      if (event.stage && label && event.stage !== `${label.stage}-${label.step}`) return state;
      const { gold, level, xp, items } = event;
      const known = gold !== undefined && level !== undefined;
      return {
        ...state,
        screen: event,
        seen: known ? { gold, level, xp: xp ?? null, round: state.round } : state.seen,
        items: items ? { ids: items, at: event.at } : state.items,
      };
    }
    case "manual":
      return state.ended ? state : manual(state, event.action);
  }
}

const onScreen = (state: GameState, now: number) =>
  state.screen && now - state.screen.at <= SCREEN_READING_TTL_MS ? state.screen : null;

// Same planning round: manual outranks the screen. A new round voids manual values.
function resolve(state: GameState, stat: Stat, now: number): Resolved<number> | null {
  const manual = state.manual[stat];
  if (manual && manual.round === state.round) return { value: manual.value, source: "manual" };
  const value = onScreen(state, now)?.[stat];
  return value === undefined ? null : { value, source: "screen" };
}

export function view(state: GameState, now: number): StateView {
  // While planning, the board the last combat was fought with is the latest there is.
  const latest = state.phase === "planning" ? state.round - 1 : state.round;
  const level = resolve(state, "level", now);
  const screen = onScreen(state, now);
  const board = state.board && { ...state.board, current: state.board.round >= latest };
  return {
    round: state.phase && {
      index: state.round,
      label: state.label && `${state.label.stage}-${state.label.step}`,
      phase: state.phase,
      phaseAt: state.phaseAt!,
    },
    ended: state.ended,
    health: state.health,
    standing: state.standing,
    board,
    bench: state.bench,
    lockedLineup: state.lockedLineup,
    pickedLineup: state.pickedLineup,
    augments: state.augments,
    items: state.items?.ids ?? null,
    gold: resolve(state, "gold", now),
    level,
    xp: level?.source === "screen" ? (screen?.xp ?? null) : null,
    shop: screen?.shop ?? null,
    seen: state.seen && { gold: state.seen.gold, level: state.seen.level, xp: state.seen.xp, rounds: state.round - state.seen.round },
  };
}

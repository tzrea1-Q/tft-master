// Messages between the local server (desktop main process) and the Web UI,
// sent as JSON over one WebSocket. The desktop window and the second screen
// load the same page and speak the same protocol.

import type {
  Direction, EconomyAdvice, Candidate, EngineLineupUnit, Formation, Gear, GearPlan, Roadmap, Grade, LineupMatch, Moment, PlanStatus, Recommendation, SlotAdvice, TraitCount, UnitNeed,
} from "../engine/index.ts";
import type { ReviewDiagnosis, ReviewFacts, ReviewFrameView, ReviewGameView, ReviewQA } from "./review.ts";
import type { ManualAction, Piece, StateView } from "../state/index.ts";

/** A unit the entry drawer can offer, with the keys its search matches on. */
export interface CatalogUnit {
  id: string;
  name: string;
  cost: number;
  /** Trait display names. */
  traits: string[];
  /** Portrait URL on Tencent's CDN, loaded by the page at runtime; null if unknown. */
  image: string | null;
  /** Pinyin initials of the name, lower case, e.g. "al" for 阿狸. */
  initials: string;
  /** Full pinyin without tones or spaces, e.g. "ali". */
  pinyin: string;
  /** English key from the id, e.g. "ahri" for DA_Ahri19. */
  en: string;
}

/** An item as the page shows it on a unit. */
export interface CatalogItem {
  id: string;
  name: string;
  /** Icon on the local server (fetched from Tencent's CDN at runtime); null if unknown. */
  image: string | null;
}

export interface CatalogAugment {
  name: string;
  /** 1 silver, 2 gold, 3 prismatic. */
  tier: number;
  /** Search keys, as for units. */
  initials: string;
  pinyin: string;
}

export interface Catalog {
  /** Data version, e.g. "16.23"; null while no database is loaded. */
  version: string | null;
  units: CatalogUnit[];
  items: CatalogItem[];
  /** Every augment of the season, by id, for saying which one was taken. */
  augments: Record<string, CatalogAugment>;
  /** The strategy library in use, best first. */
  guides: GuideView[];
  library: LibraryView | null;
  /** Every library, the built-in one first (S33). */
  libraries: LibraryListing[];
}

/** A library as the lineup page and the settings page list it. */
export interface LibraryListing {
  id: string;
  name: string;
  kind: "builtin" | "custom";
  active: boolean;
  /** Best first. */
  guides: GuideView[];
}

/** A lineup's guide. Somebody else's text: shown, never recorded. */
export interface GuideView {
  id: string;
  name: string;
  grade: Grade | null;
  /** How it is played, e.g. "速升 8 级". */
  tempo: string;
  difficulty: string | null;
  stats: string | null;
  updatedAt: string;
  /** Boards; the early one may be without places. */
  late: EngineLineupUnit[];
  early: EngineLineupUnit[];
  /** What the game's own planner takes for them. */
  codes: { early?: string; late?: string };
  augments: { recommended: string[]; alternatives: string[]; avoid?: string[] };
  /** Augments it is not worth playing without; one will do. */
  needsAugment: string[];
  gear: Gear[];
  notes: GuideNote[];
  /** In a custom library: a reference to a built-in lineup, or a copy of one, maybe of an older version. */
  origin?: { mode: "ref" | "copy"; outdated: boolean };
  /** Why it is to be checked again, e.g. written before the patch (S34). */
  stale?: string;
}

export interface GuideNote {
  /** The stages it is for, if any. */
  stages: [number, number] | null;
  title: string;
  text: string;
}

/** The strategy library, as the settings page shows it. */
export interface LibraryView {
  /** The library in use (issue 28). */
  name: string;
  lineups: number;
  /** Whether they are the user's own guides, or the official lineups. */
  own: boolean;
  /** Files or lineups of the user's that could not be used, and why. */
  problems: string[];
}

/** The plan for the game (issue 23), as the page shows it. */
export interface PlanView {
  status: PlanStatus;
  lineupId: string | null;
  name: string | null;
  /** How it is played, e.g. "速升 8 级". */
  tempo: string | null;
  next: string | null;
  /** The lineup the plan was for until this round. */
  changedFrom: string | null;
}

/** Something to do this round. */
export interface Todo {
  /** "exit": a way out the guide gives that holds now (issue 28). */
  kind: EconomyAdvice["action"] | "exit";
  text: string;
}

/** Deterministic engine output. */
export interface Advice {
  plan: PlanView;
  /** The most urgent first; never at odds with each other or the plan. */
  todo: Todo[];
  /** What this round is special for. */
  moments: Moment[];
  /** Where the units of the plan's lineup stand, if its guide says. */
  formation: Formation | null;
  /** How far the plan's units are from the items their guide gives them (issue 30). */
  gear: GearPlan | null;
  /** The way through the game the plan's guide gives, and where the player is on it (issue 30). */
  roadmap: Roadmap | null;
  /** Until a lineup is locked, early on: the few most worth heading for, side by side. */
  compare: Candidate[];
  /** The plan's lineup, if there is one, then the others in reach, best first. */
  matches: LineupMatch[];
  /** Traits of the distinct units on the board, most units first. */
  traits: TraitCount[];
  /** Units of the plan's lineup ("🎯 目标"), the ones already fielded first. */
  targetUnitIds: string[];
  /** What to buy, by shop slot; null when the shop cannot be seen. A null slot has no unit in it. */
  shop: (SlotAdvice | null)[] | null;
  economy: EconomyAdvice | null;
  /** What the plan's lineup still needs. */
  needs: UnitNeed[];
  /** Lineups left out of `matches` because they need an augment, for a player who has it. */
  withAugment: { lineupId: string; name: string; augmentIds: string[] }[];
  /** How much each kind of lineup is worth heading for (issue 24). */
  recommend: RecommendView;
}

/** One lineup's recommendation, as the page shows it. */
export interface RecommendedRoute extends Recommendation {
  name: string;
  tempo: string | null;
}

export interface RecommendView {
  /** Going for three stars: decided by the opening. */
  reroll: RecommendedRoute[];
  /** Levelling for a strong carry: early on a direction. */
  fast: RecommendedRoute[];
  direction: Direction;
}

export type ServerMessage =
  | {
      type: "hello";
      catalog: Catalog;
      /** The app's version, e.g. "0.1.0". */
      appVersion?: string;
    }
  | { type: "state"; view: StateView; advice: Advice }
  | { type: "coach"; coach: CoachView | null }
  | { type: "settings"; llm: LlmSettingsView }
  | { type: "screen"; screen: ScreenStatusView }
  | { type: "secondScreen"; secondScreen: SecondScreenView }
  /** Whether the user's Bilibili account is signed in, for importing videos (S38). Sent to the desktop window only. */
  | { type: "bilibili"; signedIn: boolean }
  /** One lineup's guide JSON, to the page that asked (S41). */
  | { type: "libraryGuide"; id: string; lineupId: string; guide: Record<string, unknown> }
  /** How a change to the libraries went, to the page that asked: `lineupId` is the lineup it made or changed. */
  | { type: "libraryDone"; action: string; ok: boolean; error: string | null; lineupId: string | null }
  /** Answers to the review page's requests, sent to that page only. */
  | { type: "reviewList"; games: ReviewGameView[] }
  /**
   * `facts` is null when the game cannot be reviewed; `reason` says why. `diagnosis` is the kept one, if any;
   * `canWrite`: an LLM is set up to write one.
   */
  | {
      type: "review"; gameId: number; facts: ReviewFacts | null; reason: string | null; diagnosis: ReviewDiagnosis | null; canWrite: boolean;
      /** Questions asked about it so far, oldest first. */
      chat: ReviewQA[];
    }
  /** An answer to a question about a reviewed game, as it is written. */
  | { type: "reviewAnswer"; gameId: number; qa: ReviewQA }
  /** The diagnosis as it is being written, then done or failed. */
  | { type: "reviewDiagnosis"; gameId: number; diagnosis: ReviewDiagnosis }
  | { type: "reviewFrame"; gameId: number; frame: ReviewFrameView | null };

/** The LLM coach's answer for the current planning phase or the last follow-up question. */
export interface CoachView {
  /** Increases with every new question. */
  id: number;
  /** Round label the question was asked in. */
  label: string | null;
  question: string;
  /** "thinking": waiting for the first answer token (thinking mode takes ~8 s). */
  status: "thinking" | "streaming" | "rewriting" | "done" | "error";
  /** Raw answer text so far (the rewrite's, once it replaces the first answer). */
  text: string;
  directive: string | null;
  reasons: string[];
  expand: string | null;
  /** The lineup it suggests changing to. */
  route: { lineupId: string; name: string } | null;
  /** Engine objections to the answer shown; empty when it passed. */
  problems: { code: string; message: string }[];
  /** The shown answer is a rewrite after the engine objected to the first one. */
  rewritten: boolean;
  /** Thinking took too long, so this is the quicker answer given without it. */
  quick: boolean;
  error: string | null;
  /** Seconds from the question to the first answer token, and to the end. */
  firstTokenSeconds: number | null;
  totalSeconds: number | null;
}

/** BYOK settings as the page may see them: never the key itself. */
export interface LlmSettingsView {
  configured: boolean;
  baseUrl: string;
  model: string;
  thinking: boolean;
  /** Where the key comes from: saved (encrypted) in the app, the developer env file, or none. */
  keySource: "stored" | "env" | null;
  /** Only the desktop window (a loopback connection) may change settings or see this form. */
  editable: boolean;
  /** Turn the automatic question at each planning phase on or off. */
  autoAsk: boolean;
}

/** Screen recognition, as the settings page shows it. */
export interface ScreenStatus {
  enabled: boolean;
  /**
   * "reading": the HUD is being read. "noHud": the game is in front without it (carousel, augments, loading).
   * "away": another window is in front. "unsupported": not on Windows.
   */
  state: "off" | "starting" | "reading" | "noHud" | "away" | "error" | "unsupported";
  error: string | null;
  /** Key moments are kept as screenshots on this machine, to improve recognition by (S22). */
  snapshots: boolean;
}

/** Only the desktop window may turn it on or off. */
export type ScreenStatusView = ScreenStatus & { editable: boolean };

/** The page open to phones on the same network (S28). */
export interface SecondScreenStatus {
  enabled: boolean;
  /** Addresses a phone may try, the likeliest first; empty while it is off. The same from one start to the next. */
  urls: string[];
  error: string | null;
}

/** Only the desktop window may open it, close it or change its address. */
export type SecondScreenView = SecondScreenStatus & { editable: boolean };

export type ClientMessage =
  | { type: "manual"; action: ManualAction }
  | { type: "ask"; question: string }
  | { type: "setScreen"; enabled: boolean }
  /** Open the page to phones or close it, or give it a new address. Only from the desktop window. */
  | { type: "secondScreen"; enabled: boolean }
  | { type: "secondScreen"; action: "reset" }
  /** Sign in to Bilibili in a window of the site's own, or out again. Only from the desktop window. */
  | { type: "bilibili"; action: "signIn" | "signOut" }
  /** Keep screenshots of key moments, or open the folder they are in. Only from the desktop window. */
  | { type: "snapshots"; enabled: boolean }
  | { type: "snapshots"; action: "open" }
  /** The review page: the list of recorded games, one game's facts, one of its rounds. */
  | { type: "review"; action: "list" }
  | { type: "review"; action: "open"; gameId: number }
  | { type: "review"; action: "frame"; gameId: number; roundIndex: number }
  /** Write the game's diagnosis (again). */
  | { type: "review"; action: "diagnose"; gameId: number }
  /** Ask the coach about the game. */
  | { type: "review"; action: "ask"; gameId: number; question: string }
  /** Open the folder of the user's guides, or read it again. Only from the desktop window. */
  | { type: "guides"; action: "open" | "reload" }
  /** Manage the strategy libraries (issue 28, S33). Only from the desktop window. */
  | { type: "library"; action: "create"; name: string }
  | { type: "library"; action: "rename"; id: string; name: string }
  | { type: "library"; action: "remove" | "activate"; id: string }
  /** Add a built-in lineup to a library, as a reference or a copy. */
  | { type: "library"; action: "add"; id: string; lineupId: string; mode: "ref" | "copy" }
  /** Take a lineup out; make a reference a copy; bring a copy up to date with its original. */
  | { type: "library"; action: "drop" | "copy" | "update"; id: string; lineupId: string }
  /** An imported guide the user has checked (S36), or one edited (S41), in place of the one of the same id or as a new one; without an id, a new one. */
  | { type: "library"; action: "put"; id: string; guide: Record<string, unknown> }
  /** The guide JSON of one lineup, to edit (S41). */
  | { type: "library"; action: "get"; id: string; lineupId: string }
  /** A copy of a lineup in the same library, under a new id. */
  | { type: "library"; action: "duplicate"; id: string; lineupId: string }
  /** Copy or move a lineup to another of the user's libraries. */
  | { type: "library"; action: "transfer"; id: string; lineupId: string; to: string; mode: "copy" | "move" }
  /** Save the library to a file the user picks. */
  | { type: "library"; action: "export"; id: string }
  /** Read a library file the user picks into a new library. */
  | { type: "library"; action: "importFile" }
  | {
      type: "setLlm";
      baseUrl: string;
      model: string;
      thinking: boolean;
      autoAsk: boolean;
      /** A new key; omitted keeps the saved one. */
      apiKey?: string;
    };

export const MAX_QUESTION_CHARS = 200;

/** What the coach is asked automatically at each planning phase. */
export const AUTO_QUESTION = "接下来怎么打？";

const MAX_BOARD = 20;
const isId = (v: unknown): v is string => typeof v === "string" && /^[A-Za-z0-9_]{1,64}$/.test(v);
const isKey = (v: unknown): v is string => typeof v === "string" && /^b\d{1,9}$/.test(v);
const isStar = (v: unknown): v is number => v === 1 || v === 2 || v === 3 || v === 4;
const isCount = (v: unknown, max: number): v is number =>
  typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= max;

function parsePiece(v: unknown): Piece | null {
  if (!v || typeof v !== "object") return null;
  const p = v as Record<string, unknown>;
  if (!isId(p.unitId) || !isStar(p.star)) return null;
  const items = p.items ?? [];
  if (!Array.isArray(items) || items.length > 3 || !items.every(isId)) return null;
  return { unitId: p.unitId, star: p.star, items: [...items] };
}

function parseAction(v: unknown): ManualAction | null {
  if (!v || typeof v !== "object") return null;
  const a = v as Record<string, unknown>;
  switch (a.kind) {
    case "confirm":
    case "remove":
      return isKey(a.key) ? { kind: a.kind, key: a.key } : null;
    case "confirmAll":
      return { kind: "confirmAll" };
    case "addBench":
      return isId(a.unitId) && isStar(a.star) ? { kind: "addBench", unitId: a.unitId, star: a.star } : null;
    case "setStar":
      return isKey(a.key) && isStar(a.star) ? { kind: "setStar", key: a.key, star: a.star } : null;
    case "setBoard": {
      if (!Array.isArray(a.units) || a.units.length > MAX_BOARD) return null;
      const units = a.units.map(parsePiece);
      return units.every((p): p is Piece => p !== null) ? { kind: "setBoard", units } : null;
    }
    case "lockLineup":
      return a.lineupId === null || isId(a.lineupId) ? { kind: "lockLineup", lineupId: a.lineupId } : null;
    case "pickLineup":
      return isId(a.lineupId) ? { kind: "pickLineup", lineupId: a.lineupId } : null;
    case "takeAugment":
    case "dropAugment":
      return isId(a.augmentId) ? { kind: a.kind, augmentId: a.augmentId } : null;
    case "setGold":
      return isCount(a.value, 999) ? { kind: "setGold", value: a.value } : null;
    case "setLevel":
      return isCount(a.value, 11) ? { kind: "setLevel", value: a.value } : null;
    default:
      return null;
  }
}

const isLibraryId = (v: unknown): v is string => typeof v === "string" && /^[\w\u4e00-\u9fff-]{1,64}$/.test(v);
const isLineupId = (v: unknown): v is string => typeof v === "string" && /^\d{1,12}$/.test(v);
const isName = (v: unknown): v is string => typeof v === "string" && v.trim().length > 0 && [...v.trim()].length <= 40;

function parseLibraryMessage(m: Record<string, unknown>): ClientMessage | null {
  if (m.action === "create") return isName(m.name) ? { type: "library", action: "create", name: m.name.trim() } : null;
  if (m.action === "importFile") return { type: "library", action: "importFile" };
  if (!isLibraryId(m.id)) return null;
  switch (m.action) {
    case "rename": return isName(m.name) ? { type: "library", action: "rename", id: m.id, name: m.name.trim() } : null;
    case "remove": case "activate": case "export": return { type: "library", action: m.action, id: m.id };
    case "get": case "duplicate":
      return isLineupId(m.lineupId) ? { type: "library", action: m.action, id: m.id, lineupId: m.lineupId } : null;
    case "transfer":
      return isLineupId(m.lineupId) && isLibraryId(m.to) && (m.mode === "copy" || m.mode === "move")
        ? { type: "library", action: "transfer", id: m.id, lineupId: m.lineupId, to: m.to, mode: m.mode } : null;
    case "add":
      return isLineupId(m.lineupId) && (m.mode === "ref" || m.mode === "copy")
        ? { type: "library", action: "add", id: m.id, lineupId: m.lineupId, mode: m.mode } : null;
    case "put":
      return typeof m.guide === "object" && m.guide !== null && !Array.isArray(m.guide)
        ? { type: "library", action: "put", id: m.id, guide: m.guide as Record<string, unknown> } : null;
    case "drop": case "copy": case "update":
      return isLineupId(m.lineupId) ? { type: "library", action: m.action, id: m.id, lineupId: m.lineupId } : null;
    default: return null;
  }
}

/**
 * Validates a message from a client. Anything on the local network can reach the
 * second-screen server, so malformed input is dropped rather than trusted.
 */
export function parseClientMessage(text: string): ClientMessage | null {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return null;
  }
  if (!data || typeof data !== "object") return null;
  const m = data as Record<string, unknown>;
  switch (m.type) {
    case "manual": {
      const action = parseAction(m.action);
      return action && { type: "manual", action };
    }
    case "ask": {
      if (typeof m.question !== "string") return null;
      const question = m.question.trim();
      return question && [...question].length <= MAX_QUESTION_CHARS ? { type: "ask", question } : null;
    }
    case "setScreen":
      return typeof m.enabled === "boolean" ? { type: "setScreen", enabled: m.enabled } : null;
    case "bilibili":
      return m.action === "signIn" || m.action === "signOut" ? { type: "bilibili", action: m.action } : null;
    case "secondScreen":
      return typeof m.enabled === "boolean" ? { type: "secondScreen", enabled: m.enabled }
        : m.action === "reset" ? { type: "secondScreen", action: "reset" } : null;
    case "guides":
      return m.action === "open" || m.action === "reload" ? { type: "guides", action: m.action } : null;
    case "library":
      return parseLibraryMessage(m);
    case "review": {
      const id = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 0 && v < 1e9;
      if (m.action === "list") return { type: "review", action: "list" };
      if (m.action === "open" && id(m.gameId)) return { type: "review", action: "open", gameId: m.gameId };
      if (m.action === "diagnose" && id(m.gameId)) return { type: "review", action: "diagnose", gameId: m.gameId };
      if (m.action === "ask" && id(m.gameId) && typeof m.question === "string") {
        const question = m.question.trim();
        return question && [...question].length <= MAX_QUESTION_CHARS ? { type: "review", action: "ask", gameId: m.gameId, question } : null;
      }
      if (m.action === "frame" && id(m.gameId) && id(m.roundIndex)) return { type: "review", action: "frame", gameId: m.gameId, roundIndex: m.roundIndex };
      return null;
    }
    case "snapshots":
      return typeof m.enabled === "boolean" ? { type: "snapshots", enabled: m.enabled }
        : m.action === "open" ? { type: "snapshots", action: "open" } : null;
    case "setLlm": {
      const text = (v: unknown, max: number) => typeof v === "string" && v.trim().length > 0 && v.length <= max;
      if (!text(m.baseUrl, 300) || !text(m.model, 100) || typeof m.thinking !== "boolean" || typeof m.autoAsk !== "boolean") {
        return null;
      }
      let url: URL;
      try {
        url = new URL((m.baseUrl as string).trim());
      } catch {
        return null;
      }
      if (url.protocol !== "https:" && url.protocol !== "http:") return null;
      const settings: ClientMessage = {
        type: "setLlm",
        baseUrl: url.href.replace(/\/+$/, ""),
        model: (m.model as string).trim(),
        thinking: m.thinking,
        autoAsk: m.autoAsk,
      };
      if (m.apiKey !== undefined) {
        if (!text(m.apiKey, 500) || /\s/.test((m.apiKey as string).trim())) return null;
        settings.apiKey = (m.apiKey as string).trim();
      }
      return settings;
    }
    default:
      return null;
  }
}

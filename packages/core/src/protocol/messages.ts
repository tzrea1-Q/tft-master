// Messages between the local server (desktop main process) and the Web UI,
// sent as JSON over one WebSocket. The desktop window and the second screen
// load the same page and speak the same protocol.

import type { LineupMatch, TraitCount } from "../engine/index.ts";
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

export interface Catalog {
  /** Data version, e.g. "16.23"; null while no database is loaded. */
  version: string | null;
  units: CatalogUnit[];
}

/** Deterministic engine output for the current board (S4). The LLM coach comes in S6. */
export interface Advice {
  /** Best strategy-library lineups for the board, best first. */
  matches: LineupMatch[];
  /** Traits of the distinct units on the board, most units first. */
  traits: TraitCount[];
  /** Units of the best match ("🎯 目标"), the ones already fielded first. */
  targetUnitIds: string[];
}

export type ServerMessage =
  | {
      type: "hello";
      catalog: Catalog;
      /** URL a phone on the same network can open; null when the second screen is off. */
      secondScreenUrl: string | null;
    }
  | { type: "state"; view: StateView; advice: Advice };

export type ClientMessage = { type: "manual"; action: ManualAction };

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
    case "setGold":
      return isCount(a.value, 999) ? { kind: "setGold", value: a.value } : null;
    case "setLevel":
      return isCount(a.value, 11) ? { kind: "setLevel", value: a.value } : null;
    default:
      return null;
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
  if (!data || typeof data !== "object" || (data as { type?: unknown }).type !== "manual") return null;
  const action = parseAction((data as { action?: unknown }).action);
  return action && { type: "manual", action };
}

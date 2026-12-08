// TFTEoGStats.json: rewritten by the client at the start of every planning
// phase (research/13). It holds all 8 players; only the local player's data may
// be used during a game (issue 15), so callers get an OwnSnapshot, never EogStats.

export class GameFileFormatError extends Error {
  override name = "GameFileFormatError";
}

export interface BoardPiece {
  /** Client unit id, e.g. `DA_Katarina19`. */
  unitId: string;
  star: number;
  /** Completed items and components, e.g. `TFT_Item_InfinityEdge`, `DA_Component_NegatronCloak`. */
  items: string[];
  cost: number;
}

export interface EogPlayer {
  puuid: string;
  gameName: string;
  health: number;
  /** Live placement during the game, final placement at the end. */
  standing: number;
  board: BoardPiece[];
}

export interface EogStats {
  gameId: number;
  queueId: number;
  gameLengthSeconds: number;
  setCoreName: string;
  players: EogPlayer[];
}

/** The local player's view of one EoG write. Carries no identity fields. */
export interface OwnSnapshot {
  gameLengthSeconds: number;
  setCoreName: string;
  health: number;
  standing: number;
  board: BoardPiece[];
}

type Json = Record<string, unknown>;

function obj(v: unknown, where: string): Json {
  if (typeof v !== "object" || v === null || Array.isArray(v)) {
    throw new GameFileFormatError(`${where}: expected an object`);
  }
  return v as Json;
}
function arr(v: unknown, where: string): unknown[] {
  if (!Array.isArray(v)) throw new GameFileFormatError(`${where}: expected an array`);
  return v;
}
function num(v: unknown, where: string): number {
  if (typeof v !== "number" || !Number.isFinite(v)) {
    throw new GameFileFormatError(`${where}: expected a number`);
  }
  return v;
}
function str(v: unknown, where: string): string {
  if (typeof v !== "string") throw new GameFileFormatError(`${where}: expected a string`);
  return v;
}

/** This file writes some ids their own way: `DA_19_Ahri` is `DA_Ahri19` in the log. */
const unitId = (id: string) => id.replace(/^DA_(\d+)_(\w+)$/, "DA_$2$1");

/** Parses the file text (the client writes it with a UTF-8 BOM). Throws GameFileFormatError. */
export function parseEogStats(text: string): EogStats {
  let raw: unknown;
  try {
    raw = JSON.parse(text.replace(/^\uFEFF/, ""));
  } catch (err) {
    throw new GameFileFormatError(`TFTEoGStats.json is not valid JSON: ${String(err)}`);
  }
  const root = obj(raw, "root");
  const block = obj(root.statsBlock, "statsBlock");
  const players = arr(block.players, "statsBlock.players").map((p, i) => {
    const at = `statsBlock.players[${i}]`;
    const player = obj(p, at);
    return {
      puuid: str(player.PUUID, `${at}.PUUID`),
      gameName: str(player.riotIdGameName, `${at}.riotIdGameName`),
      health: num(player.health, `${at}.health`),
      standing: num(player.ffaStanding, `${at}.ffaStanding`),
      board: arr(player.boardPieces, `${at}.boardPieces`).map((b, j) => {
        const piece = obj(b, `${at}.boardPieces[${j}]`);
        return {
          unitId: unitId(str(piece.championName, `${at}.boardPieces[${j}].championName`)),
          star: num(piece.starLevel, `${at}.boardPieces[${j}].starLevel`),
          items: arr(piece.itemNames, `${at}.boardPieces[${j}].itemNames`).map((it, k) =>
            str(it, `${at}.boardPieces[${j}].itemNames[${k}]`),
          ),
          cost: num(piece.price, `${at}.boardPieces[${j}].price`),
        };
      }),
    };
  });
  return {
    gameId: num(root.gameId, "gameId"),
    queueId: num(root.queueId, "queueId"),
    gameLengthSeconds: num(block.gameLengthSeconds, "statsBlock.gameLengthSeconds"),
    setCoreName: str(block.setCoreName, "statsBlock.setCoreName"),
    players,
  };
}

/**
 * After a game the client overwrites the file with an empty one for the next
 * game: every standing and health is -1 and nobody has a board. It carries no
 * information and must not stand in for the game's final snapshot.
 */
export function isPlaceholder(stats: EogStats): boolean {
  return stats.players.every((p) => p.standing < 1 && p.board.length === 0);
}

/** Extracts the local player's snapshot. Throws if that player is not in the file. */
export function ownSnapshot(stats: EogStats, selfPuuid: string): OwnSnapshot {
  const me = stats.players.find((p) => p.puuid === selfPuuid);
  if (!me) throw new GameFileFormatError("local player not found in TFTEoGStats.json");
  return {
    gameLengthSeconds: stats.gameLengthSeconds,
    setCoreName: stats.setCoreName,
    health: me.health,
    standing: me.standing,
    board: me.board.map((b) => ({ ...b, items: [...b.items] })),
  };
}

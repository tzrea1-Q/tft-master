import { GameFileFormatError, parseEogStats, type BoardPiece, type EogStats } from "@tft-master/gamefiles";
import type { GameRecordStore } from "./store.ts";
import type { Frame, GameRow, RecordedEvent } from "./types.ts";

export interface ExportedPlayer {
  player: string;
  health: number;
  standing: number;
  board: BoardPiece[];
}

export interface ExportedGame {
  format: "tft-master-game";
  version: 1;
  exportedAt: number;
  game: Omit<GameRow, "id" | "selfPuuid" | "library"> & { self: string };
  frames: (Omit<Frame, "gameId" | "raw"> & { players: ExportedPlayer[] | null })[];
  events: Omit<RecordedEvent, "gameId">[];
}

export class ExportLeakError extends Error {
  override name = "ExportLeakError";
}

type ExportOptions = { keepSelf?: boolean; now?: () => number };
type IdentityKind = "PUUID" | "riotIdGameName" | "riotIdTagLine" | "summonerName" | "playerId" | "gameId";

function object(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null ? value as Record<string, unknown> : undefined;
}

function readSnapshot(raw: string) {
  try {
    const root = object(JSON.parse(raw.replace(/^\uFEFF/, "")));
    const rawPlayers = object(root?.statsBlock)?.players;
    const players: unknown[] = Array.isArray(rawPlayers) ? rawPlayers : [];
    return { gameId: root?.gameId, players: players.map(object) };
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    return null;
  }
}

function readPlayers(raw: string): EogStats["players"] | null {
  try {
    return parseEogStats(raw).players;
  } catch (error) {
    if (!(error instanceof GameFileFormatError)) throw error;
    return null;
  }
}

export function exportGame(store: GameRecordStore, gameId: number, opts?: ExportOptions): ExportedGame {
  const game = store.game(gameId);
  if (!game) throw new Error("Game record not found");
  const { source, startedAt, endedAt, placement, lastLabel, dataVersion, selfPuuid } = game;
  const secrets = new Map<string, { value: string; kind: IdentityKind }>();
  const add = (value: unknown, kind: IdentityKind) => {
    if ((typeof value === "string" && value.length >= 3) || (typeof value === "number" && value >= 1e6)) {
      secrets.set(`${kind}:${value}`, { value: String(value), kind });
    }
  };

  add(selfPuuid, "PUUID");
  let keptSelf: { name: string; riotId: string } | undefined;
  const labels = new Map<string, string>();
  const frames = store.frames(gameId).map(({ roundIndex, label, at, state, advice, coach, raw }) => {
    const snapshot = raw === null ? null : readSnapshot(raw);
    add(snapshot?.gameId, "gameId");
    for (const player of snapshot?.players ?? []) {
      if (!player) continue;
      add(player.PUUID, "PUUID");
      add(player.riotIdGameName, "riotIdGameName");
      add(player.summonerName, "summonerName");
      add(player.playerId, "playerId");
      const { riotIdGameName: name, riotIdTagLine: tag } = player;
      if (typeof name === "string" && typeof tag === "string") {
        const riotId = `${name}#${tag}`;
        add(riotId, "riotIdTagLine");
        if (opts?.keepSelf && player.PUUID === selfPuuid && name && tag) keptSelf ??= { name, riotId };
      }
    }
    const players = raw === null ? null : readPlayers(raw)?.map(({ puuid, health, standing, board }) => {
      if (puuid === selfPuuid) return { player: "我", health, standing, board };
      let player = labels.get(puuid);
      if (player === undefined) {
        player = `${selfPuuid === null ? "玩家" : "对手"} ${labels.size + 1}`;
        labels.set(puuid, player);
      }
      return { player, health, standing, board };
    }) ?? null;
    return { roundIndex, label, at, state, advice, coach, players };
  });

  const result: ExportedGame = {
    format: "tft-master-game",
    version: 1,
    exportedAt: (opts?.now ?? Date.now)(),
    game: { source, startedAt, endedAt, placement, lastLabel, dataVersion, self: "我" },
    frames,
    events: store.events(gameId).map(({ at, roundIndex, kind, data }) => ({ at, roundIndex, kind, data })),
  };
  // Scan with the default label so only the explicit self-label fields can disclose the Riot ID.
  const serialized = JSON.stringify(result, null, 2);
  for (const { value, kind } of secrets.values()) {
    const allowedSelfName = (kind === "riotIdGameName" || kind === "summonerName") && value === keptSelf?.name;
    const allowedSelfId = kind === "riotIdTagLine" && value === keptSelf?.riotId;
    if (serialized.includes(JSON.stringify(value).slice(1, -1)) ||
        (keptSelf?.riotId.includes(value) && !allowedSelfName && !allowedSelfId)) {
      throw new ExportLeakError(`Identity found in export (${kind})`);
    }
  }
  if (keptSelf !== undefined) {
    result.game.self = keptSelf.riotId;
    for (const frame of frames) {
      for (const player of frame.players ?? []) {
        if (player.player === "我") player.player = keptSelf.riotId;
      }
    }
  }
  return result;
}

export function exportGameJson(store: GameRecordStore, gameId: number, opts?: ExportOptions): string {
  return JSON.stringify(exportGame(store, gameId, opts), null, 2) + "\n";
}

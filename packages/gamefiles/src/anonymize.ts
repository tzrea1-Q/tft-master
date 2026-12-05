// Turns a raw recording (tft-probe / tft-validate output) into a fixture that
// can be committed: only the local player's data, no identity of anyone.
//
// Input layout (output uses the same layout, so the replay reads both):
//   snapshots/<HHMMSS>_TFTEoGStats.json   one file per EoG write (local time)
//   final/TFT.log                         full client log (UTC timestamps)
//   final/TFTEoGStats.json                end-of-game write
//
// Everything is allowlisted: unknown JSON fields and log lines are dropped.
// Before anything is written, every output is scanned for every identity value
// found in the input; any hit aborts the run.

import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseEogStats } from "./eog.ts";
import { parseLogLine, selfPuuidHints } from "./log.ts";
import { identifySelf } from "./self.ts";

export const ANON_PUUID = "anonymized-local-player-puuid";
export const ANON_NAME = "Me";

const SNAPSHOT = /^(\d{6})_TFTEoGStats\.json$/;

type Json = Record<string, unknown>;

export interface AnonymizeResult {
  snapshots: number;
  logLines: number;
}

interface OutFile {
  path: string;
  text: string;
}

export function anonymizeRecording(inDir: string, outDir: string): AnonymizeResult {
  const read = (p: string) => readFileSync(join(inDir, p), "utf8").replace(/^\uFEFF/, "");
  const logText = read("final/TFT.log");
  const snapshotNames = readdirSync(join(inDir, "snapshots"))
    .filter((f) => SNAPSHOT.test(f))
    .sort();
  const eogFiles = [
    ...snapshotNames.map((f) => `snapshots/${f}`),
    "final/TFTEoGStats.json",
  ].map((path) => ({ path, text: read(path) }));

  const selfPuuid = identifySelf(parseEogStats(eogFiles.at(-1)!.text), logText);
  const secrets = collectSecrets(eogFiles.map((f) => f.text), logText);

  const out: OutFile[] = eogFiles.map(({ path, text }) => ({
    path,
    text: JSON.stringify(anonymizeEog(JSON.parse(text) as Json, selfPuuid), null, 2) + "\n",
  }));
  const log = anonymizeLog(logText);
  out.push({ path: "final/TFT.log", text: log.text });

  for (const file of out) {
    for (const secret of secrets) {
      if (file.text.includes(secret)) {
        throw new Error(`anonymization leak in ${file.path}; nothing was written`);
      }
    }
  }

  for (const sub of ["snapshots", "final"]) rmSync(join(outDir, sub), { recursive: true, force: true });
  for (const file of out) {
    const target = join(outDir, file.path);
    mkdirSync(join(target, ".."), { recursive: true });
    writeFileSync(target, file.text);
  }
  return { snapshots: snapshotNames.length, logLines: log.lines };
}

/** Identity values of every player in every EoG write, plus PUUIDs the log queried. */
function collectSecrets(eogTexts: string[], logText: string): Set<string> {
  const secrets = new Set<string>();
  const add = (v: unknown) => {
    if ((typeof v === "string" && v.length >= 3) || (typeof v === "number" && v >= 1e6)) {
      secrets.add(String(v));
    }
  };
  for (const text of eogTexts) {
    const root = JSON.parse(text) as Json;
    add(root.gameId);
    const players = ((root.statsBlock as Json | undefined)?.players ?? []) as Json[];
    for (const p of players) {
      add(p.PUUID);
      add(p.riotIdGameName);
      add(p.summonerName);
      add(p.playerId);
      if (typeof p.riotIdGameName === "string" && p.riotIdTagLine != null) {
        add(`${p.riotIdGameName}#${String(p.riotIdTagLine)}`);
      }
    }
  }
  for (const id of selfPuuidHints(logText).keys()) add(id);
  secrets.delete(ANON_PUUID);
  secrets.delete(ANON_NAME);
  return secrets;
}

function pick(src: Json, keys: readonly string[]): Json {
  const out: Json = {};
  for (const k of keys) if (k in src) out[k] = src[k];
  return out;
}

function anonymizeEog(root: Json, selfPuuid: string): Json {
  const block = (root.statsBlock ?? {}) as Json;
  const players = (block.players ?? []) as Json[];
  const me = players.find((p) => p.PUUID === selfPuuid);
  if (!me) throw new Error("local player missing from an EoG write");
  const pieces = ((me.boardPieces ?? []) as Json[]).map((b) =>
    pick(b, ["championName", "itemNames", "price", "starLevel"]),
  );
  return {
    ...pick(root, ["gameMode", "isRanked", "queueId", "queueType"]),
    gameId: 0,
    statsBlock: {
      ...pick(block, ["customAugmentContainer", "gameLengthSeconds", "setCoreName"]),
      players: [
        {
          PUUID: ANON_PUUID,
          riotIdGameName: ANON_NAME,
          riotIdTagLine: "0000",
          summonerName: ANON_NAME,
          playerId: 0,
          ...pick(me, ["ffaStanding", "health", "isInteractable", "partnerGroupId"]),
          boardPieces: pieces,
        },
      ],
    },
  };
}

/** Keeps the header and the lines the parser understands; adds one self-query line. */
function anonymizeLog(text: string): { text: string; lines: number } {
  const lines = text.split(/\r?\n/);
  const kept = lines.slice(1).filter((l) => parseLogLine(l) !== null);
  const prefix = /^\[[^\]]+\]/.exec(kept[0] ?? "")?.[0] ?? "[2000.01.01-00.00.00:000]";
  const selfQuery =
    `${prefix}[  0]RGIOPHttp: UTFTInventoryService::GetWallet: Query Start | GET ` +
    `https://example.invalid/lolinventoryservice-ledge/v1/walletsbalances?puuid=${ANON_PUUID}`;
  const out = [lines[0] ?? "", selfQuery, ...kept];
  return { text: out.join("\n") + "\n", lines: out.length };
}

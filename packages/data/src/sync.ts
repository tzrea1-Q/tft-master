import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { GameDatabase } from "./model.ts";
import { DataFormatError, normalize, parseTencentJs } from "./tencent.ts";

export class DataUnavailableError extends Error {
  override name = "DataUnavailableError";
}

interface SyncResult {
  db: GameDatabase;
  source: "network" | "cache";
  lineupsRaw?: string | undefined;
  cachePath: string;
}

const base = "https://game.gtimg.cn/images/lol/act";
const lineupFile = "lineup.json";

async function atomicWrite(path: string, text: string): Promise<void> {
  const temp = `${path}.${randomUUID()}.tmp`;
  try {
    await writeFile(temp, text, { flag: "wx" });
    await rename(temp, path);
  } finally {
    await rm(temp, { force: true });
  }
}

function versionPath(cacheDir: string, season: unknown, version: unknown): string {
  if (typeof season !== "string" || !/^\d{4}\.S\d+$/i.test(season)
    || typeof version !== "string" || !/^\d+(?:\.\d+)+$/.test(version)) {
    throw new DataFormatError("Invalid cache season or version");
  }
  return join(cacheDir, season, version);
}

async function readDatabase(cachePath: string, season: string, version: string): Promise<GameDatabase> {
  const db = JSON.parse(await readFile(join(cachePath, "database.json"), "utf8")) as GameDatabase | null;
  if (db?.version?.season !== season || db.version.version !== version
    || typeof db.version.time !== "string"
    || ![db.units, db.traits, db.items, db.augments].every(Array.isArray)) {
    throw new DataFormatError("Invalid cached database");
  }
  return db;
}

function validateLineups(text: string): void {
  // Repair control characters inside JSON strings while preserving structural whitespace.
  // eslint-disable-next-line no-control-regex
  const controlCharacters = /[\x00-\x1f]/g;
  const parse = (json: string): unknown => JSON.parse(json.replace(
    /"(?:\\[\s\S]|[^"\\])*"/g,
    (quoted) => quoted.replace(controlCharacters, (char) => JSON.stringify(char).slice(1, -1)),
  ));
  const root = parse(text) as { lineup_list?: { detail?: unknown }[] } | null;
  if (!Array.isArray(root?.lineup_list)) throw new DataFormatError("Missing lineup_list");
  for (const entry of root.lineup_list) {
    if (typeof entry?.detail !== "string") throw new DataFormatError("Missing lineup detail");
    const detail = parse(entry.detail);
    if (!detail || typeof detail !== "object") throw new DataFormatError("Invalid lineup detail");
  }
}

async function readLineups(cachePath: string): Promise<string | undefined> {
  try {
    const text = await readFile(join(cachePath, lineupFile), "utf8");
    validateLineups(text);
    return text;
  } catch {
    return undefined;
  }
}

export async function loadCachedDatabase(cacheDir: string): Promise<SyncResult> {
  const { season, version } = JSON.parse(await readFile(join(cacheDir, "latest.json"), "utf8")) as {
    season: string;
    version: string;
  };
  const cachePath = versionPath(cacheDir, season, version);
  const db = await readDatabase(cachePath, season, version);
  return { db, source: "cache", cachePath, lineupsRaw: await readLineups(cachePath) };
}

export async function syncDatabase(opts: {
  cacheDir: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
}): Promise<SyncResult> {
  const { cacheDir } = opts;
  const fetcher = opts.fetch ?? fetch;
  async function download(url: string): Promise<string> {
    const signal = AbortSignal.timeout(opts.timeoutMs ?? 15_000);
    const response = await fetcher(url, { signal });
    if (!response.ok) throw new Error(`HTTP ${response.status} for ${url}`);
    return response.text();
  }
  async function downloadLineups(season: string): Promise<string | undefined> {
    try {
      const text = await download(`${base}/tftzlkauto/json/lineupJson/${season}/6/lineup_detail_total.json`);
      validateLineups(text);
      return text;
    } catch {
      return undefined;
    }
  }

  try {
    // Start the current season's request alongside the JS files. On rollover,
    // use the season in the validated header to fetch the new endpoint.
    const expectedSeason = "s19";
    const initialLineups = downloadLineups(expectedSeason);
    const downloadJs = (name: string) => download(`${base}/img/tft/js/${name}.js`);
    const texts = await Promise.all([
      downloadJs("chess"), downloadJs("race"), downloadJs("job"), downloadJs("equip"), downloadJs("hex"),
    ]);
    const [chessText, raceText, jobText, equipText, hexText] = texts;
    const chess = parseTencentJs(chessText);
    const race = parseTencentJs(raceText);
    const job = parseTencentJs(jobText);
    const equip = parseTencentJs(equipText);
    const hex = parseTencentJs(hexText);
    let db = normalize({ chess, race, job, equip, hex });
    const { season, version } = db.version;
    const lineupSeason = season.slice(5).toLowerCase();
    const downloadedLineups = await (lineupSeason === expectedSeason ? initialLineups : downloadLineups(lineupSeason));
    const cachePath = versionPath(cacheDir, season, version);
    const sameVersionLineups = await readLineups(cachePath);
    const previous = downloadedLineups || sameVersionLineups
      ? undefined
      : await loadCachedDatabase(cacheDir).catch(() => undefined);
    const lineupsRaw = downloadedLineups ?? sameVersionLineups
      ?? (previous?.db.version.season === season ? previous.lineupsRaw : undefined);
    const cached = await readDatabase(cachePath, season, version).catch(() => undefined);
    if (cached) {
      db = cached;
      if (lineupsRaw !== undefined && sameVersionLineups === undefined) {
        await atomicWrite(join(cachePath, lineupFile), lineupsRaw);
      }
    } else {
      await mkdir(cachePath, { recursive: true });
      await Promise.all(Object.entries({ chess: chessText, race: raceText, job: jobText, equip: equipText, hex: hexText })
        .map(([name, text]) => atomicWrite(join(cachePath, `${name}.js`), text)));
      if (lineupsRaw !== undefined) await atomicWrite(join(cachePath, lineupFile), lineupsRaw);
      await atomicWrite(join(cachePath, "database.json"), JSON.stringify(db));
    }
    await atomicWrite(join(cacheDir, "latest.json"), JSON.stringify({ season, version }));
    return { db, source: "network", lineupsRaw, cachePath };
  } catch (syncCause) {
    try {
      return await loadCachedDatabase(cacheDir);
    } catch (cacheCause) {
      throw new DataUnavailableError(`Database sync failed (${String(syncCause)}); cache unavailable (${String(cacheCause)})`, {
        cause: new AggregateError([syncCause, cacheCause]),
      });
    }
  }
}

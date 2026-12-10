// The strategy libraries (issues 23, 28): the built-in one, made of the official
// lineups, and the user's own, one JSON file each in a folder of theirs, read
// here and going nowhere else. One of them is in use at a time.

import { AUGMENT_KINDS, GRADES, ITEM_KINDS, orderOf, type Exit, type ExitWhen, type Gear, type LevelGoal } from "@tft-master/core";
import { readdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  CONFIDENCES, GUIDE_PARTS, inferTempo, NOTE_KEYS, OLD_NOTE_KEYS, parseLineups, parsePlace, provenanceOf, SOURCE_KINDS,
  type GuidePart, type GuideSource, type Lineup, type LineupNotes, type LineupStatistics, type LineupUnit, type Provenance,
} from "./lineups.ts";
import type { GameDatabase } from "./model.ts";
import { DataFormatError, object } from "./tencent.ts";

export const BUILTIN_ID = "builtin";
/** The library the guides of the old `guides/` folder were moved into. */
export const MIGRATED_ID = "guides";
/** What a library file is written as now. */
export const LIBRARY_FORMAT = 2;

export interface Library {
  id: string;
  name: string;
  kind: "builtin" | "custom";
  lineups: Lineup[];
  /** Whether they are the user's own guides. */
  own: boolean;
  /** What was wrong with the user's guides. */
  problems: string[];
}

const TEMPOS: readonly string[] = ["reroll5", "reroll6", "reroll7", "fast8", "fast9"] satisfies Lineup["tempo"][];
const MAX_UNITS = 14;

const kindOf = <K extends string>(kinds: readonly K[], field: string) => (v: unknown): K => {
  if (!kinds.includes(v as K)) throw new DataFormatError(`${field} 只能写 ${kinds.join("、")}：${String(v)}`);
  return v as K;
};

/** The notes of a guide, by the parts of issue 28; those written before go where they belong now. */
function parseNotes(value: unknown, text: (v: unknown) => string): LineupNotes {
  const notes: LineupNotes = {};
  for (const [key, v] of Object.entries(object(value ?? {}, "notes"))) {
    const part = (NOTE_KEYS as readonly string[]).includes(key) ? key as keyof LineupNotes : OLD_NOTE_KEYS[key];
    if (!part || !text(v)) continue;
    notes[part] = notes[part] ? `${notes[part]}\n\n${text(v)}` : text(v);
  }
  return notes;
}

const ratio = (v: unknown, field: string) => {
  if (v === undefined) return undefined;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0) throw new DataFormatError(`${field} 要是数字`);
  return n;
};

function parseStatistics(value: unknown): LineupStatistics | undefined {
  if (value === undefined) return undefined;
  const v = object(value, "statistics");
  const stats: LineupStatistics = {};
  for (const key of ["avgPlace", "top4", "win", "pickRate", "games"] as const) {
    const n = ratio(v[key], `statistics.${key}`);
    if (n !== undefined) stats[key] = n;
  }
  if (typeof v.date === "string" && v.date.trim()) stats.date = v.date.trim();
  if (typeof v.tier === "string" && v.tier.trim()) stats.tier = v.tier.trim();
  return stats;
}

function parseSources(value: unknown): GuideSource[] {
  return (Array.isArray(value) ? value as unknown[] : []).map((v) => {
    const src = object(v, "sources");
    const kind = kindOf(SOURCE_KINDS, "sources.kind")(src.kind ?? "manual");
    const out: GuideSource = { kind };
    for (const key of ["title", "author", "url", "publishedAt", "fetchedAt"] as const) {
      if (typeof src[key] === "string" && (src[key] as string).trim()) out[key] = (src[key] as string).trim();
    }
    return out;
  });
}

function parseProvenance(value: unknown, sources: number): Partial<Record<GuidePart, Provenance>> {
  const out: Partial<Record<GuidePart, Provenance>> = {};
  for (const [part, v] of Object.entries(object(value ?? {}, "provenance"))) {
    if (!(GUIDE_PARTS as readonly string[]).includes(part)) throw new DataFormatError(`provenance 没有这一部分：${part}`);
    const p = object(v, `provenance.${part}`);
    const confidence = kindOf(CONFIDENCES, `provenance.${part}.confidence`)(p.confidence);
    const source = p.source === undefined ? undefined : Number(p.source);
    if (source !== undefined && !(Number.isInteger(source) && source >= 0 && source < sources)) {
      throw new DataFormatError(`provenance.${part}.source 要指向 sources 里的一项`);
    }
    out[part as GuidePart] = { confidence, ...(source !== undefined && { source }) };
  }
  return out;
}

/**
 * One guide from a user's file. It may name units, items and augments by id or
 * the way the game does. Throws with what is wrong with it.
 */
export function parseGuide(value: unknown, db: GameDatabase): Lineup {
  const g = object(value, "guide");
  const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  const list = (v: unknown) => (Array.isArray(v) ? (v as unknown[]) : []);
  const resolve = (entries: readonly { id: string; name: string }[], kind: string) => (v: unknown) => {
    const found = entries.find((e) => e.id === v) ?? entries.find((e) => e.name === v);
    if (!found) throw new DataFormatError(`没有这个${kind}：${String(v)}`);
    return found.id;
  };
  // Summoned units share names with those in the shop.
  const unit = resolve([...db.units].sort((a, b) => Number(b.inShop) - Number(a.inShop)), "弈子");
  const item = resolve(db.items, "装备");
  const augment = resolve(db.augments, "海克斯");
  const trait = resolve(db.traits, "羁绊");

  const id = text(g.id);
  if (!/^\d{1,12}$/.test(id)) throw new DataFormatError("id 要是数字");
  const name = text(g.name);
  if (!name) throw new DataFormatError("缺少 name");
  const placed = (v: unknown): LineupUnit => {
    const u = object(v, "units");
    const items = list(u.items).map(item);
    const star = Number(u.star ?? 2);
    if (items.length > 3) throw new DataFormatError(`${String(u.unit)} 的装备超过 3 件`);
    if (![1, 2, 3].includes(star)) throw new DataFormatError(`${String(u.unit)} 的星级不对`);
    const at = u.at === undefined ? null : parsePlace(list(u.at)[0], list(u.at)[1]);
    if (u.at !== undefined && !at) throw new DataFormatError(`${String(u.unit)} 的站位不对`);
    return { unitId: unit(u.unit), star, items, carry: u.carry === true, ...(at && { at }), ...(u.flex === true && { flex: true }) };
  };
  const units = list(g.units).map(placed);
  if (!units.length || units.length > MAX_UNITS) throw new DataFormatError("units 要有 1–14 个弈子");
  const boards = object(g.boards ?? {}, "boards");
  const start = list(boards.early).map((v) => placed(typeof v === "string" ? { unit: v } : v));
  const codes = object(g.codes ?? {}, "codes");
  const code = (key: "early" | "late") => (text(codes[key]) ? { [key]: text(codes[key]) } : {});
  const gear = list(g.gear).map((v): Gear => {
    const entry = object(v, "gear");
    const items = (key: string) => list(entry[key]).map(item);
    return {
      unitId: unit(entry.unit), sets: list(entry.sets).map((set) => list(set).map(item)),
      artifacts: items("artifacts"), radiants: items("radiants"), emblems: items("emblems"),
    };
  });
  const levels = list(g.levels).map((v): LevelGoal => {
    const { round, level } = object(v, "levels");
    if (typeof round !== "string" || !/^[1-9]-[1-7]$/.test(round) || !Number.isInteger(level)) throw new DataFormatError("levels 要写回合和等级");
    return { round, level: level as number };
  }).sort((a, b) => orderOf(a.round) - orderOf(b.round));
  const rollAt = g.rollAt === undefined ? {} : { rollAt: Number(g.rollAt) };
  if (rollAt.rollAt !== undefined && !(rollAt.rollAt >= 3 && rollAt.rollAt <= 10)) throw new DataFormatError("rollAt 要是 3–10");
  const stopStar = g.stopStar === undefined ? {} : { stopStar: Number(g.stopStar) };
  if (stopStar.stopStar !== undefined && ![2, 3].includes(stopStar.stopStar)) throw new DataFormatError("stopStar 要是 2 或 3");
  const grade = GRADES.find((x) => x === text(g.quality));
  const augments = object(g.augments ?? {}, "augments");
  const avoid = list(augments.avoid).map(augment);
  const enter = object(g.enter ?? {}, "enter");
  const tempo = g.tempo === undefined ? inferTempo(units, db) : g.tempo;
  if (!TEMPOS.includes(tempo as string)) throw new DataFormatError(`没有这种节奏：${String(tempo)}`);
  const exits = list(g.exits).map((v): Exit => {
    const e = object(v, "exits");
    const w = object(e.when, "exits.when");
    const n = (key: string) => (w[key] === undefined ? {} : { [key]: Number(w[key]) });
    const when: ExitWhen = (() => {
      switch (w.kind) {
        case "short":
          if (typeof w.by !== "string" || !/^[1-9]-[1-7]$/.test(w.by)) throw new DataFormatError("exits 的 short 要写回合 by");
          return { kind: "short", by: w.by, units: list(w.units).map(unit), ...n("copies"), ...n("star") };
        case "contested": return { kind: "contested", rivals: Number(w.rivals ?? 1) };
        case "noAugment": return { kind: "noAugment" };
        case "health": return { kind: "health", below: Number(w.below) };
        case "got": return { kind: "got", items: list(w.items).map(item), augments: list(w.augments).map(augment) };
        default: throw new DataFormatError(`exits 没有这种情况：${String(w.kind)}`);
      }
    })();
    if (e.tempo !== undefined && !TEMPOS.includes(e.tempo as string)) throw new DataFormatError(`没有这种节奏：${String(e.tempo)}`);
    return {
      when,
      ...(text(e.to) && { to: text(e.to) }),
      ...(e.tempo !== undefined && { tempo: e.tempo as Lineup["tempo"] }),
      ...(e.stabilize === true && { stabilize: true }),
      ...(text(e.text) && { text: text(e.text) }),
    };
  });
  const sources = parseSources(g.sources);
  const statistics = parseStatistics(g.statistics);
  const lineup: Lineup = {
    id, name,
    quality: text(g.quality),
    author: text(g.author),
    updatedAt: text(g.updatedAt),
    ...(text(g.season) && { season: text(g.season) }),
    ...(text(g.patch) && { patch: text(g.patch) }),
    sources,
    provenance: {},
    units,
    boards: { early: start.map((u) => u.unitId), middle: list(boards.middle).map(unit) },
    start,
    codes: { ...code("early"), ...code("late") },
    gear,
    ...((levels.length || g.rollAt !== undefined || g.stopStar !== undefined) && { pace: { levels, ...rollAt, ...stopStar } }),
    ...(grade && { grade }),
    ...(statistics && { statistics }),
    ...(exits.length && { exits }),
    ...(text(g.difficulty) && { difficulty: text(g.difficulty) }),
    ...(text(g.stats) && { stats: text(g.stats) }),
    augments: {
      recommended: list(augments.recommended).map(augment), alternatives: list(augments.alternatives).map(augment),
      ...(avoid.length && { avoid }),
    },
    tempo: tempo as Lineup["tempo"],
    enter: {
      items: list(enter.items).map(item),
      units: list(enter.units).map(unit),
      traits: list(enter.traits).map(trait),
      augments: list(enter.augments).map(augment),
      itemKinds: list(enter.itemKinds).map(kindOf(ITEM_KINDS, "itemKinds")),
      augmentKinds: list(enter.augmentKinds).map(kindOf(AUGMENT_KINDS, "augmentKinds")),
      ...(text(enter.text) && { text: text(enter.text) }),
    },
    needsAugment: list(g.needsAugment).map(augment),
    components: list(g.components).map(item),
    notes: parseNotes(g.notes, text),
  };
  // What a person wrote is theirs to vouch for, unless it says otherwise.
  lineup.provenance = provenanceOf(lineup, "confirmed", parseProvenance(g.provenance, sources.length), g.tempo !== undefined);
  return lineup;
}

/** A library file as read: its entries, not yet checked against the database. */
interface LibraryFile {
  id: string;
  name: string;
  entries: unknown[];
}

const jsonFiles = async (dir: string) => (await readdir(dir).catch(() => [])).filter((f) => f.endsWith(".json")).sort();
const readJson = async (path: string): Promise<unknown> => JSON.parse((await readFile(path, "utf8")).replace(/^\uFEFF/, ""));

/** The guides of a file, or what is wrong with it. A file of the old folder is a bare `{ guides }`. */
async function readLibraryFile(dir: string, file: string): Promise<LibraryFile | string> {
  try {
    const root = object(await readJson(join(dir, file)), file);
    if (!Array.isArray(root.guides)) return `${file}：缺少 guides`;
    const base = file.replace(/\.json$/, "");
    const id = typeof root.id === "string" && root.id.trim() ? root.id.trim() : base;
    const name = typeof root.name === "string" && root.name.trim() ? root.name.trim() : base;
    return { id, name, entries: root.guides as unknown[] };
  } catch (error) {
    return `${file}：${error instanceof SyntaxError ? "不是 JSON" : (error as Error).message}`;
  }
}

/** Every guide of a file that holds up, and what is wrong with the rest. */
function readGuides(file: string, lib: LibraryFile, db: GameDatabase): { guides: Lineup[]; problems: string[] } {
  const guides: Lineup[] = [];
  const problems: string[] = [];
  for (const entry of lib.entries) {
    try {
      const guide = parseGuide(entry, db);
      if (guides.some((g) => g.id === guide.id)) throw new DataFormatError("id 重复");
      guides.push(guide);
    } catch (error) {
      problems.push(`${file} ${String((entry as { name?: unknown } | null)?.name ?? "?")}：${(error as Error).message}`);
    }
  }
  // A way out to a lineup the library does not have leads nowhere.
  const ids = new Set(guides.map((g) => g.id));
  for (const g of guides) {
    const dangling = g.exits?.filter((e) => e.to !== undefined && !ids.has(e.to)) ?? [];
    if (!dangling.length) continue;
    problems.push(`${file} ${g.name}：exits 指向的阵容不在这个库里：${dangling.map((e) => e.to).join("、")}`);
    g.exits = g.exits!.filter((e) => !dangling.includes(e));
    if (!g.exits.length) delete g.exits;
  }
  return { guides, problems };
}

/**
 * Moves the guides of the old folder (before issue 28) into a library file of
 * their own, once; the old folder is left as it was. Not while any of its files
 * is unreadable: those are read where they are until fixed.
 */
export async function migrateGuides(guidesDir: string, librariesDir: string): Promise<boolean> {
  const target = join(librariesDir, `${MIGRATED_ID}.json`);
  if (await readFile(target).then(() => true, () => false)) return false;
  const files = await jsonFiles(guidesDir);
  if (!files.length) return false;
  const read = await Promise.all(files.map((f) => readLibraryFile(guidesDir, f)));
  if (read.some((r) => typeof r === "string")) return false;
  const guides = (read as LibraryFile[]).flatMap((r) => r.entries);
  const text = JSON.stringify({ format: LIBRARY_FORMAT, id: MIGRATED_ID, name: "我的攻略", migratedFrom: "guides/", guides }, null, 2);
  const temp = `${target}.tmp`;
  await writeFile(temp, text + "\n");
  await rename(temp, target);
  return true;
}

/** The built-in library: the official lineups (S34 adds the statistics). */
export function builtinLibrary(db: GameDatabase, lineupsRaw: string | undefined): Library {
  return {
    id: BUILTIN_ID, name: "自带攻略库", kind: "builtin", own: false, problems: [],
    lineups: lineupsRaw ? parseLineups(lineupsRaw, db) : [],
  };
}

/**
 * The library in use: the first of the user's that has a guide that holds up,
 * or else the built-in one. Never a mix: they would contradict each other. The
 * guides of the old folder are moved into a library first.
 */
export async function loadLibrary(opts: {
  db: GameDatabase;
  lineupsRaw: string | undefined;
  /** The user's libraries; null if they have nowhere to be. */
  librariesDir: string | null;
  /** The folder of guides before issue 28. */
  guidesDir?: string | null;
}): Promise<Library> {
  const { db, librariesDir, guidesDir } = opts;
  const problems: string[] = [];
  const sources: [string, string][] = [];
  if (librariesDir) {
    if (guidesDir) await migrateGuides(guidesDir, librariesDir);
    sources.push(...(await jsonFiles(librariesDir)).map((f): [string, string] => [librariesDir, f]));
    // Still there: the old folder could not be moved.
    if (guidesDir && !(await readFile(join(librariesDir, `${MIGRATED_ID}.json`)).then(() => true, () => false))) {
      sources.push(...(await jsonFiles(guidesDir)).map((f): [string, string] => [guidesDir, f]));
    }
  } else if (guidesDir) {
    sources.push(...(await jsonFiles(guidesDir)).map((f): [string, string] => [guidesDir, f]));
  }
  // The old folder's files were all one library.
  const old: { guides: Lineup[]; problems: string[] } = { guides: [], problems: [] };
  for (const [dir, file] of sources) {
    const lib = await readLibraryFile(dir, file);
    if (typeof lib === "string") {
      problems.push(lib);
      continue;
    }
    if (dir === guidesDir) {
      const read = readGuides(file, lib, db);
      for (const g of read.guides) {
        if (old.guides.some((x) => x.id === g.id)) old.problems.push(`${file} ${g.name}：id 重复`);
        else old.guides.push(g);
      }
      old.problems.push(...read.problems);
      continue;
    }
    const { guides, problems: wrong } = readGuides(file, lib, db);
    if (guides.length) {
      return { id: lib.id, name: lib.name, kind: "custom", own: true, lineups: guides, problems: [...problems, ...wrong] };
    }
    problems.push(...wrong);
  }
  if (old.guides.length) {
    return { id: MIGRATED_ID, name: "我的攻略", kind: "custom", own: true, lineups: old.guides, problems: [...problems, ...old.problems] };
  }
  return { ...builtinLibrary(db, opts.lineupsRaw), problems: [...problems, ...old.problems] };
}

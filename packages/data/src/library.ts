// The strategy libraries (issues 23, 28): the built-in one, made of the official
// lineups, and the user's own, one JSON file each in a folder of theirs, read
// here and going nowhere else. One of them is in use at a time.

import { AUGMENT_KINDS, GRADES, ITEM_KINDS, orderOf, type Exit, type ExitWhen, type Gear, type LevelGoal } from "@tft-master/core";
import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, rename, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { enrichBuiltin } from "./builtin.ts";
import { toGuide } from "./guide-json.ts";
import type { Freshness } from "./stats.ts";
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
    const files = (Array.isArray(src.files) ? src.files as unknown[] : []).filter((f): f is string => typeof f === "string" && /^sources\/[\w.-]+$/.test(f));
    if (files.length) out.files = files;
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
  const early = list(boards.early).map((v) => placed(typeof v === "string" ? { unit: v } : v));
  // Names alone say no more than the early board: there is no board to show with places and stars.
  const start = list(boards.early).every((v) => typeof v === "string") ? [] : early;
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
  // The quality is read as a grade unless the guide says it has none (`grade: null`) or another.
  const grade = g.grade === null ? undefined : GRADES.find((x) => x === text(g.grade ?? g.quality));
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
    boards: { early: early.map((u) => u.unitId), middle: list(boards.middle).map(unit) },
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
const exists = (path: string) => readFile(path).then(() => true, () => false);

async function atomicWrite(path: string, text: string): Promise<void> {
  const temp = `${path}.${process.pid}.${Date.now()}.tmp`;
  await writeFile(temp, text);
  await rename(temp, path);
}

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

/** What a built-in lineup is as of now, to tell a copy that it has changed. */
export const versionOf = (l: Lineup): string => createHash("sha256").update(JSON.stringify(toGuide(l))).digest("hex").slice(0, 16);

/** A reference to a lineup of the built-in library: `{ "ref": "<id>" }`. */
const refOf = (entry: unknown): string | null => {
  const ref = (entry as { ref?: unknown } | null)?.ref;
  return typeof ref === "string" || typeof ref === "number" ? String(ref) : null;
};

/** Every guide of a file that holds up, and what is wrong with the rest. */
function readGuides(file: string, lib: LibraryFile, db: GameDatabase, builtin: readonly Lineup[]): { guides: Lineup[]; problems: string[] } {
  const guides: Lineup[] = [];
  const problems: string[] = [];
  const original = new Map(builtin.map((l) => [l.id, l]));
  for (const entry of lib.entries) {
    try {
      const ref = refOf(entry);
      let guide: Lineup;
      if (ref !== null) {
        const found = original.get(ref);
        if (!found) throw new DataFormatError(`引用的阵容 ${ref} 自带库里已经没有了`);
        guide = { ...found, origin: { library: BUILTIN_ID, id: ref, mode: "ref" } };
      } else {
        guide = parseGuide(entry, db);
        const from = (entry as { copiedFrom?: { library?: unknown; id?: unknown; version?: unknown } }).copiedFrom;
        if (from && typeof from.id === "string") {
          const now = original.get(from.id);
          guide.origin = { library: BUILTIN_ID, id: from.id, mode: "copy", ...(now && from.version !== versionOf(now) && { outdated: true }) };
        }
      }
      if (guides.some((g) => g.id === guide.id)) throw new DataFormatError("id 重复");
      guides.push(guide);
    } catch (error) {
      const name = (entry as { name?: unknown } | null)?.name ?? refOf(entry) ?? "?";
      problems.push(`${file} ${String(name)}：${(error as Error).message}`);
    }
  }
  // A way out to a lineup the library does not have leads nowhere.
  const ids = new Set(guides.map((g) => g.id));
  for (const g of guides) {
    const dangling = g.exits?.filter((e) => e.to !== undefined && !ids.has(e.to)) ?? [];
    if (!dangling.length) continue;
    problems.push(`${file} ${g.name}：exits 指向的阵容不在这个库里：${dangling.map((e) => e.to).join("、")}`);
    // A reference shares its lineup with the built-in library: change a copy of it.
    const exits = g.exits!.filter((e) => !dangling.includes(e));
    const kept: Lineup = { ...g, exits };
    if (!exits.length) delete kept.exits;
    guides[guides.indexOf(g)] = kept;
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
  if (await exists(target)) return false;
  const files = await jsonFiles(guidesDir);
  if (!files.length) return false;
  const read = await Promise.all(files.map((f) => readLibraryFile(guidesDir, f)));
  if (read.some((r) => typeof r === "string")) return false;
  const guides = (read as LibraryFile[]).flatMap((r) => r.entries);
  await mkdir(librariesDir, { recursive: true });
  await atomicWrite(target, JSON.stringify({ format: LIBRARY_FORMAT, id: MIGRATED_ID, name: "我的攻略", migratedFrom: "guides/", guides }, null, 2) + "\n");
  return true;
}

/** The built-in library: the official lineups, with what the ranked statistics add (S34). */
export function builtinLibrary(db: GameDatabase, lineupsRaw: string | undefined, fresh: Freshness | null = null): Library {
  return {
    id: BUILTIN_ID, name: "自带攻略库", kind: "builtin", own: false, problems: [],
    lineups: enrichBuiltin(lineupsRaw ? parseLineups(lineupsRaw, db) : [], fresh, db),
  };
}

export interface Libraries {
  /** The one in use. */
  active: Library;
  /** The built-in one first, then the user's by file name. */
  all: Library[];
}

/**
 * Every library, and the one in use: the one chosen if it has a lineup that
 * holds up, else the first of the user's that has, else the built-in one.
 * Never a mix: they would contradict each other. The guides of the old folder
 * are moved into a library first.
 */
export async function loadLibraries(opts: {
  db: GameDatabase;
  lineupsRaw: string | undefined;
  /** The user's libraries; null if they have nowhere to be. */
  librariesDir: string | null;
  /** The folder of guides before issue 28. */
  guidesDir?: string | null;
  /** The library the user chose. */
  activeId?: string | null;
  /** The ranked statistics and the game's builds, for the built-in library. */
  fresh?: Freshness | null;
}): Promise<Libraries> {
  const { db, librariesDir, guidesDir } = opts;
  const builtin = builtinLibrary(db, opts.lineupsRaw, opts.fresh);
  const problems: string[] = [];
  const custom: Library[] = [];
  const files: [string, string][] = [];
  if (librariesDir) {
    if (guidesDir) await migrateGuides(guidesDir, librariesDir);
    files.push(...(await jsonFiles(librariesDir)).map((f): [string, string] => [librariesDir, f]));
  }
  // Still there: the old folder could not be moved (or there is nowhere to move it).
  const old = guidesDir && (!librariesDir || !(await exists(join(librariesDir, `${MIGRATED_ID}.json`))));
  for (const [dir, file] of files) {
    const lib = await readLibraryFile(dir, file);
    if (typeof lib === "string") {
      problems.push(lib);
      continue;
    }
    if (custom.some((c) => c.id === lib.id)) {
      problems.push(`${file}：库的 id「${lib.id}」和别的库重复`);
      continue;
    }
    const { guides, problems: wrong } = readGuides(file, lib, db, builtin.lineups);
    custom.push({ id: lib.id, name: lib.name, kind: "custom", own: true, lineups: guides, problems: wrong });
  }
  if (old) {
    const lineups: Lineup[] = [];
    const wrong: string[] = [];
    for (const file of await jsonFiles(guidesDir)) {
      const lib = await readLibraryFile(guidesDir, file);
      if (typeof lib === "string") {
        wrong.push(lib);
        continue;
      }
      const read = readGuides(file, lib, db, builtin.lineups);
      for (const g of read.guides) {
        if (lineups.some((x) => x.id === g.id)) wrong.push(`${file} ${g.name}：id 重复`);
        else lineups.push(g);
      }
      wrong.push(...read.problems);
    }
    if (lineups.length || wrong.length) custom.push({ id: MIGRATED_ID, name: "我的攻略", kind: "custom", own: true, lineups, problems: wrong });
  }
  const all = [builtin, ...custom];
  const usable = (l: Library | undefined) => !!l && l.lineups.length > 0;
  const chosen = opts.activeId ? all.find((l) => l.id === opts.activeId) : undefined;
  if (opts.activeId && chosen?.kind !== "builtin" && !usable(chosen)) {
    problems.push(chosen ? `选的库「${chosen.name}」里没有能用的阵容` : "选的库已经不在了");
  }
  const active = (chosen && (chosen.kind === "builtin" || usable(chosen)) ? chosen : custom.find(usable)) ?? builtin;
  // The page shows what is wrong with the files, whichever is in use.
  const everything = [...problems, ...custom.flatMap((c) => c.problems)];
  return { active: { ...active, problems: everything }, all };
}

/** The library in use. */
export async function loadLibrary(opts: Parameters<typeof loadLibraries>[0]): Promise<Library> {
  return (await loadLibraries(opts)).active;
}

// Changing the user's libraries (S33). Each is one JSON file in the folder; ids are the files'.

async function fileOf(dir: string, id: string): Promise<{ path: string; root: Record<string, unknown> }> {
  for (const file of await jsonFiles(dir)) {
    const path = join(dir, file);
    const root = await readJson(path).catch(() => null) as Record<string, unknown> | null;
    if (!root || !Array.isArray(root.guides)) continue;
    const own = typeof root.id === "string" && root.id.trim() ? root.id.trim() : file.replace(/\.json$/, "");
    if (own === id) return { path, root };
  }
  throw new DataFormatError(`没有这个库：${id}`);
}

const save = (path: string, root: Record<string, unknown>) =>
  atomicWrite(path, JSON.stringify({ ...root, format: LIBRARY_FORMAT }, null, 2) + "\n");

/** A new empty library; returns its id. */
export async function createLibrary(dir: string, name: string): Promise<string> {
  const title = name.trim().slice(0, 40);
  if (!title) throw new DataFormatError("库要有名字");
  await mkdir(dir, { recursive: true });
  let id = `lib-${Date.now().toString(36)}`;
  while (await exists(join(dir, `${id}.json`))) id += "x";
  await save(join(dir, `${id}.json`), { id, name: title, guides: [] });
  return id;
}

export async function renameLibrary(dir: string, id: string, name: string): Promise<void> {
  const title = name.trim().slice(0, 40);
  if (!title) throw new DataFormatError("库要有名字");
  const { path, root } = await fileOf(dir, id);
  await save(path, { ...root, id, name: title });
}

/** Moves the library's file aside into `.trash/`, where it can still be had back. */
export async function removeLibrary(dir: string, id: string): Promise<void> {
  const { path } = await fileOf(dir, id);
  const trash = join(dir, ".trash");
  await mkdir(trash, { recursive: true });
  await rename(path, join(trash, `${Date.now()}-${basename(path)}`));
}

const entryId = (entry: unknown) => refOf(entry) ?? String((entry as { id?: unknown } | null)?.id ?? "");

/** A copy of a built-in lineup, which says which version it was made of. */
const copyOf = (l: Lineup) => ({ ...toGuide(l), copiedFrom: { library: BUILTIN_ID, id: l.id, version: versionOf(l) } });

/** Adds a built-in lineup to a library, as a reference that follows it or as a copy of the user's own. */
export async function addLineup(dir: string, id: string, lineup: Lineup, mode: "ref" | "copy"): Promise<void> {
  const { path, root } = await fileOf(dir, id);
  const guides = root.guides as unknown[];
  if (guides.some((e) => entryId(e) === lineup.id)) throw new DataFormatError(`这个库里已经有编号 ${lineup.id} 的阵容`);
  await save(path, { ...root, guides: [...guides, mode === "ref" ? { ref: lineup.id } : copyOf(lineup)] });
}

export async function dropLineup(dir: string, id: string, lineupId: string): Promise<void> {
  const { path, root } = await fileOf(dir, id);
  await save(path, { ...root, guides: (root.guides as unknown[]).filter((e) => entryId(e) !== lineupId) });
}

/**
 * Puts a lineup into a library in place of the one of the same id, or last.
 * Changing a reference makes it a copy: the built-in lineup is not the user's
 * to change. `original` is the built-in lineup a copy is of, now: a copy
 * brought up to date with it, or a reference made a copy as it is.
 */
export async function putLineup(dir: string, id: string, lineup: Lineup, original?: Lineup): Promise<void> {
  const { path, root } = await fileOf(dir, id);
  const guides = [...root.guides as unknown[]];
  const at = guides.findIndex((e) => entryId(e) === lineup.id);
  const was = at >= 0 ? guides[at] : undefined;
  const from = (was as { copiedFrom?: unknown } | undefined)?.copiedFrom;
  const plain: Lineup = { ...lineup };
  delete plain.origin;
  const entry = original ? copyOf(original) : { ...toGuide(plain), ...(from !== undefined && { copiedFrom: from }) };
  if (was !== undefined && refOf(was) !== null && !original) {
    // A reference changed: the user's copy of the version it was a reference to.
    Object.assign(entry, { copiedFrom: { library: BUILTIN_ID, id: lineup.id, version: versionOf(plain) } });
  }
  if (at >= 0) guides[at] = entry;
  else guides.push(entry);
  await save(path, { ...root, guides });
}

/** An id no lineup of these libraries has, for a new lineup or a duplicate (S41). */
export function freeLineupId(libraries: readonly Library[], now = Date.now()): string {
  const taken = new Set(libraries.flatMap((l) => l.lineups.map((x) => x.id)));
  let id = now % 1e12;
  while (taken.has(String(id))) id = (id + 1) % 1e12;
  return String(id);
}

/** Copies or moves a lineup to another of the user's libraries as it is kept: a reference stays one. */
export async function transferLineup(dir: string, from: string, lineupId: string, to: string, mode: "copy" | "move"): Promise<void> {
  if (from === to) throw new DataFormatError("已经在这个库里了");
  const source = await fileOf(dir, from);
  const entry = (source.root.guides as unknown[]).find((e) => entryId(e) === lineupId);
  if (entry === undefined) throw new DataFormatError("库里没有这套阵容");
  const target = await fileOf(dir, to);
  if ((target.root.guides as unknown[]).some((e) => entryId(e) === lineupId)) throw new DataFormatError(`那个库里已经有编号 ${lineupId} 的阵容`);
  await save(target.path, { ...target.root, guides: [...target.root.guides as unknown[], entry] });
  if (mode === "move") await dropLineup(dir, from, lineupId);
}

/** The library as a file to keep or give to someone: the built-in one written out as copies. */
export async function libraryFile(dir: string, library: Library): Promise<{ name: string; text: string }> {
  const root = library.kind === "builtin"
    ? { id: library.id, name: library.name, guides: library.lineups.map(copyOf) }
    : (await fileOf(dir, library.id)).root;
  return { name: String(root.name ?? library.name), text: JSON.stringify({ ...root, format: LIBRARY_FORMAT }, null, 2) + "\n" };
}

/** A library file from elsewhere, as a new library of the user's; returns its id. Its guides are read as any library's are. */
export async function importLibrary(dir: string, text: string): Promise<string> {
  let root: Record<string, unknown>;
  try {
    root = JSON.parse(text) as Record<string, unknown>;
  } catch {
    throw new DataFormatError("文件不是 JSON");
  }
  if (!root || typeof root !== "object" || !Array.isArray(root.guides)) throw new DataFormatError("文件里没有 guides，不是攻略库");
  const id = await createLibrary(dir, typeof root.name === "string" && root.name.trim() ? root.name : "导入的库");
  const { path } = await fileOf(dir, id);
  await save(path, { ...root, id, name: typeof root.name === "string" && root.name.trim() ? root.name.trim().slice(0, 40) : "导入的库" });
  return id;
}

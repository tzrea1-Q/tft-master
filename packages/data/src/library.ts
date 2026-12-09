// The strategy library (issue 23): the guides the user keeps in a folder of their
// own, which are read here and go nowhere else, or else the official lineups.

import { AUGMENT_KINDS, GRADES, ITEM_KINDS, orderOf, type Gear, type LevelGoal } from "@tft-master/core";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { inferTempo, parseLineups, parsePlace, type Lineup, type LineupNotes, type LineupUnit } from "./lineups.ts";
import type { GameDatabase } from "./model.ts";
import { DataFormatError, object } from "./tencent.ts";

export interface Library {
  lineups: Lineup[];
  /** Whether they are the user's own guides. */
  own: boolean;
  /** What was wrong with the user's guides. */
  problems: string[];
}

const TEMPOS: readonly string[] = ["reroll5", "reroll6", "reroll7", "fast8", "fast9"] satisfies Lineup["tempo"][];
const NOTES: readonly string[] = [
  "core", "early", "middle", "late", "rolling", "unlock", "items", "augments", "positioning", "matchups", "tips",
] satisfies (keyof LineupNotes)[];
const MAX_UNITS = 14;

const kindOf = <K extends string>(kinds: readonly K[], field: string) => (v: unknown): K => {
  if (!kinds.includes(v as K)) throw new DataFormatError(`${field} 只能写 ${kinds.join("、")}：${String(v)}`);
  return v as K;
};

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
    return { unitId: unit(u.unit), star, items, carry: u.carry === true, ...(at && { at }) };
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
  const grade = GRADES.find((x) => x === text(g.quality));
  const augments = object(g.augments ?? {}, "augments");
  const enter = object(g.enter ?? {}, "enter");
  const tempo = g.tempo === undefined ? inferTempo(units, db) : g.tempo;
  if (!TEMPOS.includes(tempo as string)) throw new DataFormatError(`没有这种节奏：${String(tempo)}`);
  const notes = Object.fromEntries(
    Object.entries(object(g.notes ?? {}, "notes")).filter(([k, v]) => NOTES.includes(k) && text(v)).map(([k, v]) => [k, text(v)]),
  );
  return {
    id, name,
    quality: text(g.quality),
    author: text(g.author),
    updatedAt: text(g.updatedAt),
    units,
    boards: { early: start.map((u) => u.unitId), middle: list(boards.middle).map(unit) },
    start,
    codes: { ...code("early"), ...code("late") },
    unlockUnitIds: list(g.unlocks).map(unit),
    gear,
    ...((levels.length || g.rollAt !== undefined) && { pace: { levels, ...rollAt } }),
    ...(grade && { grade }),
    ...(text(g.difficulty) && { difficulty: text(g.difficulty) }),
    ...(text(g.stats) && { stats: text(g.stats) }),
    augments: { recommended: list(augments.recommended).map(augment), alternatives: list(augments.alternatives).map(augment) },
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
    notes,
  };
}

async function readGuides(dir: string, db: GameDatabase): Promise<{ guides: Lineup[]; problems: string[] }> {
  const guides: Lineup[] = [];
  const problems: string[] = [];
  for (const file of (await readdir(dir).catch(() => [])).filter((f) => f.endsWith(".json")).sort()) {
    let entries: unknown;
    try {
      entries = object(JSON.parse((await readFile(join(dir, file), "utf8")).replace(/^\uFEFF/, "")), file).guides;
      if (!Array.isArray(entries)) throw new DataFormatError("缺少 guides");
    } catch (error) {
      problems.push(`${file}：${error instanceof SyntaxError ? "不是 JSON" : (error as Error).message}`);
      continue;
    }
    for (const entry of entries as unknown[]) {
      try {
        const guide = parseGuide(entry, db);
        if (guides.some((g) => g.id === guide.id)) throw new DataFormatError("id 重复");
        guides.push(guide);
      } catch (error) {
        problems.push(`${file} ${String((entry as { name?: unknown } | null)?.name ?? "?")}：${(error as Error).message}`);
      }
    }
  }
  return { guides, problems };
}

/**
 * The user's guides, or the official lineups for who has none. Never both: they
 * would contradict each other.
 */
export async function loadLibrary(opts: {
  db: GameDatabase;
  lineupsRaw: string | undefined;
  /** The user's guides; null if they have nowhere to be. */
  guidesDir: string | null;
}): Promise<Library> {
  const { guides, problems } = opts.guidesDir ? await readGuides(opts.guidesDir, opts.db) : { guides: [], problems: [] };
  if (guides.length) return { lineups: guides, own: true, problems };
  return { lineups: opts.lineupsRaw ? parseLineups(opts.lineupsRaw, opts.db) : [], own: false, problems };
}

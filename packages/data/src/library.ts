// The strategy library (issue 23): the official lineups, plus the guides the user
// keeps in a folder of their own, which are read here and go nowhere else.

import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { inferTempo, parseLineups, parsePlace, type Lineup, type LineupNotes, type LineupUnit } from "./lineups.ts";
import type { GameDatabase } from "./model.ts";
import { gradeLineups, loadCompStats, type CompStats } from "./strength.ts";
import { DataFormatError, object } from "./tencent.ts";

export interface Library {
  lineups: Lineup[];
  /** How many are the user's own. */
  own: number;
  /** What was wrong with the user's guides. */
  problems: string[];
  strengthDate: string | null;
}

const TEMPOS: readonly string[] = ["reroll5", "reroll6", "reroll7", "fast8", "fast9"] satisfies Lineup["tempo"][];
const NOTES: readonly string[] = [
  "core", "early", "middle", "late", "rolling", "unlock", "items", "augments", "positioning", "matchups",
] satisfies (keyof LineupNotes)[];
const MAX_UNITS = 14;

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

  const id = text(g.id);
  if (!/^\d{1,12}$/.test(id)) throw new DataFormatError("id 要是数字");
  const name = text(g.name);
  if (!name) throw new DataFormatError("缺少 name");
  const units = list(g.units).map((v): LineupUnit => {
    const u = object(v, "units");
    const items = list(u.items).map(item);
    const star = Number(u.star ?? 2);
    if (items.length > 3) throw new DataFormatError(`${String(u.unit)} 的装备超过 3 件`);
    if (![1, 2, 3].includes(star)) throw new DataFormatError(`${String(u.unit)} 的星级不对`);
    const at = u.at === undefined ? null : parsePlace(list(u.at)[0], list(u.at)[1]);
    if (u.at !== undefined && !at) throw new DataFormatError(`${String(u.unit)} 的站位不对`);
    return { unitId: unit(u.unit), star, items, carry: u.carry === true, ...(at && { at }) };
  });
  if (!units.length || units.length > MAX_UNITS) throw new DataFormatError("units 要有 1–14 个弈子");
  const boards = object(g.boards ?? {}, "boards");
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
    boards: { early: list(boards.early).map(unit), middle: list(boards.middle).map(unit) },
    unlockUnitIds: list(g.unlocks).map(unit),
    levels: {},
    augments: { recommended: list(augments.recommended).map(augment), alternatives: list(augments.alternatives).map(augment) },
    tempo: tempo as Lineup["tempo"],
    enter: {
      items: list(enter.items).map(item),
      units: list(enter.units).map(unit),
      augments: list(enter.augments).map(augment),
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

/** Units in common, of all of both, for two lineups with a common carry to be the same. Needing the same augment will do too. */
const SAME_FROM = 0.6;

function same(a: Lineup, b: Lineup): boolean {
  const ids = (l: Lineup, carry = false) => [...new Set(l.units.filter((u) => !carry || u.carry).map((u) => u.unitId))];
  const common = (carry: boolean) => ids(a, carry).filter((id) => ids(b, carry).includes(id)).length;
  if (a.needsAugment.some((id) => b.needsAugment.includes(id))) return true;
  return common(true) > 0 && common(false) / (ids(a).length + ids(b).length - common(false)) >= SAME_FROM;
}

export async function loadLibrary(opts: {
  db: GameDatabase;
  lineupsRaw: string | undefined;
  /** Where statistics are cached; null does without. */
  cacheDir: string | null;
  /** The user's guides; null if they have nowhere to be. */
  guidesDir: string | null;
  fetch?: typeof fetch;
}): Promise<Library> {
  const { db } = opts;
  const official = opts.lineupsRaw ? parseLineups(opts.lineupsRaw, db) : [];
  const { guides, problems } = opts.guidesDir ? await readGuides(opts.guidesDir, db) : { guides: [], problems: [] };
  const stats: CompStats | null = opts.cacheDir
    ? await loadCompStats({ cacheDir: opts.cacheDir, db, ...(opts.fetch && { fetch: opts.fetch }) })
    : null;
  // The user's own take precedence.
  const others = official.filter((l) => !guides.some((g) => g.id === l.id || same(g, l)));
  return {
    lineups: gradeLineups([...guides, ...others], stats),
    own: guides.length,
    problems,
    strengthDate: stats?.date ?? null,
  };
}

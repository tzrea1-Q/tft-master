// The model's lineups made into guides that hold up: every name is one of the
// season's, every value in range, whatever is not is left out and said. What
// only the model says — no text, icon or team code for it — is marked for the
// user to look at.

import { createHash } from "node:crypto";
import { parseGuide, type GameDatabase, type GuideSource } from "@tft-master/data";
import type { ImportDoubt, ImportDraft } from "@tft-master/core";
import { placeUnits, type Board, type Label, type Spot } from "./lattice.ts";
import type { NameKind, Names } from "./names.ts";
import { iconGroups, nameBy, type PictureFacts } from "./picture.ts";
import type { Material, RawLineup } from "./structure.ts";

const NOTE_KEYS = ["core", "opening", "early", "augments", "carousel", "middle", "rolling", "stabilize", "endgame", "items", "positioning", "matchups"];
const TEMPOS = ["reroll5", "reroll6", "reroll7", "fast8", "fast9"];
const MAX_UNITS = 14;

type Json = Record<string, unknown>;
const list = (v: unknown): unknown[] => (Array.isArray(v) ? (v as unknown[]) : []);
const object = (v: unknown): Json => (typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Json) : {});
const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const number = (v: unknown) => (typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v.replace(/[%％,]/g, "")) : NaN);

/** What in the source backs a name. */
interface Evidence {
  has(kind: NameKind, id: string): boolean;
  codes: { code: string; units: string[]; maybe: string[][] }[];
}

function evidenceOf(material: Material, names: Names): Evidence {
  const said = [material.text ?? "", ...material.pictures.map((p) => p.facts.lines.map((l) => l.text).join("\n"))].join("\n").split("\n");
  const codes = material.pictures.flatMap((p) => p.facts.codes);
  const ids: Record<NameKind, Set<string>> = { unit: new Set(), item: new Set(), trait: new Set(), augment: new Set() };
  for (const line of said) {
    for (const kind of Object.keys(ids) as NameKind[]) {
      for (const name of names.within(kind, line)) ids[kind].add(names.resolve(kind, name)!);
      // A label by itself may be a nickname, or have a character wrong.
      for (const word of line.split(/[\s、，,/+|：:（）()]+/)) {
        const id = names.resolve(kind, word);
        if (id) ids[kind].add(id);
      }
    }
  }
  for (const c of codes) for (const id of [...c.units, ...c.maybe.flat()]) ids.unit.add(id);
  for (const p of material.pictures) for (const i of p.facts.icons) ids.item.add(i.itemId);
  return { has: (kind, id) => ids[kind].has(id), codes };
}

/** The same source and place in it give the same id, so that importing it again replaces what it gave before. */
export const draftId = (key: string, index: number): string =>
  `7${(BigInt(`0x${createHash("sha256").update(`${key}#${index}`).digest("hex").slice(0, 14)}`) % 1_000_000_000n).toString().padStart(9, "0")}`;

export function toDrafts(
  raws: readonly RawLineup[], material: Material, names: Names, db: GameDatabase, source: GuideSource & { key: string },
): { drafts: ImportDraft[]; problems: string[] } {
  const evidence = evidenceOf(material, names);
  const problems: string[] = [];
  const drafts: ImportDraft[] = [];
  raws.forEach((raw, index) => {
    const name = text(raw.name) || `${material.title} ${index + 1}`;
    const doubts: ImportDoubt[] = [];
    const unknown = new Set<string>();
    const resolve = (kind: NameKind, v: unknown): string | null => {
      const id = names.resolve(kind, text(v));
      if (!id && text(v) && !(kind === "unit" && names.isToken(text(v)))) unknown.add(text(v));
      return id;
    };
    const named = (kind: NameKind, v: unknown) => [...new Set(list(v).flatMap((x) => resolve(kind, x) ?? []))].map(names.nameOf);

    const seen = new Set<string>();
    const guesses = new Map<string, [number, number]>();
    const units = list(raw.units).flatMap((v): Json[] => {
      const u = typeof v === "string" ? { unit: v } : object(v);
      const id = resolve("unit", u.unit);
      if (!id || seen.has(id) || seen.size >= MAX_UNITS) return [];
      seen.add(id);
      const unit = names.nameOf(id);
      if (!evidence.has("unit", id)) doubts.push({ unit, text: "本机没有读到这个弈子，只有模型这么看" });
      const itemIds = list(u.items).flatMap((x) => resolve("item", x) ?? []).slice(0, 3);
      for (const item of itemIds) {
        if (!evidence.has("item", item)) doubts.push({ unit, text: `「${names.nameOf(item)}」本机没有读到，只有模型这么看` });
      }
      const at = list(u.at).map(Number);
      if (at.length === 2 && at.every(Number.isInteger)) guesses.set(unit, at as [number, number]);
      const star = number(u.star);
      return [{
        unit,
        ...([1, 2, 3].includes(star) && { star }),
        ...(itemIds.length && { items: itemIds.map(names.nameOf) }),
        ...(u.carry === true && { carry: true }),
        ...(u.flex === true && { flex: true }),
      }];
    });
    if (!units.length) {
      problems.push(`「${name}」没有读出成型弈子，没有导入`);
      return;
    }
    settleItems(units, placeByLabels(units, guesses, material, names, doubts), material, names);
    if (!units.some((u) => u.carry)) {
      const most = units.reduce((a, b) => (list(b.items).length > list(a.items).length ? b : a));
      if (list(most.items).length) {
        most.carry = true;
        doubts.push({ unit: most.unit as string, text: "材料没说谁是主 C，按装备最多的算" });
      } else doubts.push({ text: "没有读出主 C，请选一个" });
    }

    // The code that shares most with the board is this lineup's.
    const ids = new Set(units.map((u) => names.resolve("unit", u.unit as string)!));
    const code = evidence.codes
      .map((c) => ({ c, shared: c.units.filter((u) => ids.has(u)).length + c.maybe.filter((m) => m.some((u) => ids.has(u))).length }))
      .sort((a, b) => b.shared - a.shared)[0];
    const late = code && code.shared * 2 >= code.c.units.length + code.c.maybe.length ? code.c : null;
    if (late) {
      const missing = late.units.filter((u) => !ids.has(u)).map(names.nameOf);
      if (missing.length) doubts.push({ text: `阵容码里还有：${missing.join("、")}` });
      // A number that could be several, or none we know, may stand for any of the rest.
      const spare = late.maybe.length;
      const extra = [...ids].filter((u) => !late.units.includes(u) && !late.maybe.some((m) => m.includes(u)));
      if (!spare && extra.length) for (const u of extra) doubts.push({ unit: names.nameOf(u), text: "阵容码里没有这个弈子" });
    }

    const boards = object(raw.boards);
    const early = named("unit", list(boards.early).map((v) => (typeof v === "string" ? v : object(v).unit)));
    const middle = named("unit", list(boards.middle).map((v) => (typeof v === "string" ? v : object(v).unit)));
    const gear = list(raw.gear).flatMap((v): Json[] => {
      const g = object(v);
      const id = resolve("unit", g.unit);
      if (!id) return [];
      const entry = {
        unit: names.nameOf(id),
        sets: list(g.sets).map((set) => named("item", set)).filter((set) => set.length),
        artifacts: named("item", g.artifacts), radiants: named("item", g.radiants), emblems: named("item", g.emblems),
      };
      return entry.sets.length + entry.artifacts.length + entry.radiants.length + entry.emblems.length ? [entry] : [];
    });
    const rawAugments = object(raw.augments);
    const augments = Object.fromEntries(
      ["recommended", "alternatives", "avoid"].map((k) => [k, named("augment", rawAugments[k])] as const).filter(([, v]) => v.length),
    );
    const levels = list(raw.levels).map(object)
      .filter((l) => /^[1-9]-[1-7]$/.test(text(l.round)) && Number.isInteger(number(l.level)) && number(l.level) >= 3 && number(l.level) <= 10)
      .map((l) => ({ round: text(l.round), level: number(l.level) }));
    const rollAt = number(raw.rollAt);
    const stopStar = number(raw.stopStar);
    const quality = text(raw.quality).toUpperCase().charAt(0);
    const statistics = statisticsOf(object(raw.statistics));
    const notes = Object.fromEntries(NOTE_KEYS.map((k) => [k, text(object(raw.notes)[k])] as const).filter(([, v]) => v));
    const components = named("item", raw.components);
    const needsAugment = named("augment", raw.needsAugment);
    const { key, ...origin } = source;

    const guide: Json & { id: string; name: string } = {
      id: draftId(key, index),
      name,
      ...(/^[SABCD]$/.test(quality) && { quality }),
      ...(text(raw.author) ? { author: text(raw.author) } : source.author && { author: source.author }),
      season: db.version.season,
      ...(/^\d+\.\d+[a-z]?$/i.test(text(raw.patch)) && { patch: text(raw.patch) }),
      ...(TEMPOS.includes(text(raw.tempo)) && { tempo: text(raw.tempo) }),
      units,
      ...((early.length || middle.length) && { boards: { early, middle } }),
      ...(late && { codes: { late: late.code } }),
      ...(gear.length && { gear }),
      ...(levels.length && { levels }),
      ...(rollAt >= 3 && rollAt <= 10 && { rollAt }),
      ...([2, 3].includes(stopStar) && { stopStar }),
      ...(components.length && { components }),
      ...(Object.keys(augments).length && { augments }),
      ...(needsAugment.length && { needsAugment }),
      ...(Object.keys(statistics).length && { statistics }),
      ...(Object.keys(notes).length && { notes }),
      sources: [origin],
    };
    const exits = exitsOf(list(raw.exits), resolve, names);
    if (exits.length) guide.exits = exits;
    if (unknown.size) problems.push(`「${name}」里这些名字本赛季没有，没有写进去：${[...unknown].join("、")}`);
    try {
      parseGuide(guide, db);
      drafts.push({ guide, doubts });
    } catch (error) {
      problems.push(`「${name}」整理出来的内容不对，没有导入：${(error as Error).message}`);
    }
  });
  return { drafts, problems };
}

/**
 * Puts the units where their names are drawn on the board. A place only the
 * model gives is not kept: it counts the cells wrong for the most part.
 */
function placeByLabels(units: Json[], guesses: ReadonlyMap<string, [number, number]>, material: Material, names: Names, doubts: ImportDoubt[]): Map<string, string[]> {
  const mine = new Set(units.map((u) => u.unit as string));
  for (const p of material.pictures) {
    const labels: Label[] = [];
    const others: Spot[] = [];
    for (const l of p.facts.lines) {
      const at = { x: l.box.left + l.box.width / 2, y: l.box.top + l.box.height / 2 };
      // On a board names are written level.
      const id = l.box.width > l.box.height ? names.resolve("unit", l.text) : null;
      const unit = id ? names.nameOf(id) : null;
      if (unit) labels.push({ unit, ...at, size: l.box.height });
      else others.push(at);
    }
    const board = placeUnits(labels, guesses, others, mine, p.facts.cells);
    const places = board?.places;
    // Another lineup's board.
    if (!board || !places || [...places.keys()].filter((u) => mine.has(u)).length * 2 < places.size) continue;
    for (const unit of places.keys()) {
      if (mine.has(unit) || units.length >= MAX_UNITS) continue;
      units.push({ unit });
      doubts.push({ unit, text: "模型没有写，是按棋盘上的名字加的" });
    }
    for (const u of units) {
      const at = places.get(u.unit as string);
      if (at) u.at = at;
    }
    return itemsOnBoard(board, p.facts.icons, names);
  }
  return new Map();
}

/** The items drawn with each unit on the board. */
function itemsOnBoard(board: Board, icons: PictureFacts["icons"], names: Names): Map<string, string[]> {
  const drawn = new Map<string, string[]>();
  for (const g of iconGroups(icons)) {
    const x = g.box.left + g.box.width / 2;
    for (const [unit, spot] of board.spots) {
      if (Math.abs(x - spot.x) < 0.2 * board.width && g.box.top > spot.y && g.box.top < spot.y + 0.5 * board.height && !drawn.has(unit)) drawn.set(unit, g.items.map(names.nameOf));
    }
  }
  return drawn;
}

/**
 * The picture settles whose items they are: a unit the model gave none has those
 * drawn with it on the board, and one the model gave those that are drawn with
 * another, or more often with another, loses them: early on a unit carries them
 * for the one they are meant for.
 */
function settleItems(units: Json[], drawn: ReadonlyMap<string, string[]>, material: Material, names: Names): void {
  const key = (items: readonly unknown[]) => [...items].sort().join();
  // How often each set of items is drawn with each unit, the board included.
  const owners = new Map<string, Map<string, number>>();
  const own = (unit: string, items: readonly string[]) => {
    const of = owners.get(key(items)) ?? new Map<string, number>();
    owners.set(key(items), of.set(unit, (of.get(unit) ?? 0) + 1));
  };
  for (const { facts } of material.pictures) {
    for (const g of iconGroups(facts.icons)) {
      const by = nameBy(g.box, g.box.height, facts.lines, names);
      // A single item says little: several units may well have the same.
      if (by && g.items.length > 1) own(by, g.items.map(names.nameOf));
    }
  }
  for (const u of units) {
    const said = list(u.items);
    const unit = u.unit as string;
    const mine = drawn.get(unit)?.slice(0, 3);
    const whose = owners.get(key(said)) ?? new Map<string, number>();
    const anothers = said.length > 1 && key(said) !== key(mine ?? [])
      && ([...drawn].some(([other, items]) => other !== unit && key(items) === key(said))
        // Some of them may not have been made out on the board.
        || (!mine && [...whose.keys()].some((other) => other !== unit && drawn.get(other)?.every((i) => said.includes(i))))
        || [...whose.values()].some((n) => n > (whose.get(unit) ?? 0)));
    if (said.length && !anothers) continue;
    if (mine) u.items = mine;
    else delete u.items;
  }
}

function statisticsOf(v: Json): Json {
  const out: Json = {};
  const place = number(v.avgPlace);
  if (place >= 1 && place <= 8) out.avgPlace = place;
  for (const k of ["top4", "win", "pickRate"]) {
    const n = number(v[k]);
    // Written as a percentage now and then. A pick rate is a count per game and may pass 1.
    if (n > 0) out[k] = k !== "pickRate" && n > 1 ? n / 100 : typeof v[k] === "string" && /[%％]/.test(v[k]) ? n / 100 : n;
  }
  const games = number(v.games);
  if (games > 0) out.games = Math.round(games);
  return out;
}

function exitsOf(raws: unknown[], resolve: (kind: NameKind, v: unknown) => string | null, names: Names): Json[] {
  return raws.flatMap((v): Json[] => {
    const e = object(v);
    const w = object(e.when);
    const rest = { ...(e.stabilize === true && { stabilize: true }), ...(text(e.text) && { text: text(e.text) }) };
    if (!Object.keys(rest).length) return [];
    if (w.kind === "health" && number(w.below) > 0 && number(w.below) <= 100) return [{ when: { kind: "health", below: number(w.below) }, ...rest }];
    if (w.kind === "contested" && number(w.rivals) >= 1) return [{ when: { kind: "contested", rivals: number(w.rivals) }, ...rest }];
    if (w.kind === "short" && /^[1-9]-[1-7]$/.test(text(w.by)) && (number(w.copies) > 0 || [2, 3].includes(number(w.star)))) {
      const units = list(w.units).flatMap((u) => resolve("unit", u) ?? []).map(names.nameOf);
      return [{
        when: {
          kind: "short", by: text(w.by), units,
          ...(number(w.copies) > 0 && { copies: number(w.copies) }), ...([2, 3].includes(number(w.star)) && { star: number(w.star) }),
        },
        ...rest,
      }];
    }
    return [];
  });
}

import type { EngineLineup, EngineLineupUnit, Exit, Gear, Grade, Opening, Tempo } from "@tft-master/core";
import type { GameDatabase } from "./model.ts";
import { DataFormatError, normalizeUnitId, object, parseLenientJson } from "./tencent.ts";

export type LineupUnit = EngineLineupUnit;

/**
 * Free-text guidance of a lineup (issue 28), one part for each moment the coach
 * has a task for (packages/coach/src/focus.ts) and a few for the whole game.
 * Not our text: cached locally, never committed.
 */
export interface LineupNotes {
  /** What it wins by. */
  core?: string;
  /** 1-x: what to keep. */
  opening?: string;
  /** 2-x: win streak or save, who to field. */
  early?: string;
  augments?: string;
  carousel?: string;
  /** 3-x: what to keep for the plan, what is left to unlock. */
  middle?: string;
  /** The big roll. */
  rolling?: string;
  /** 4-5 to 5-x: hold the health or level to 9. */
  stabilize?: string;
  /** From 5-5: who to swap in. */
  endgame?: string;
  items?: string;
  positioning?: string;
  matchups?: string;
}

export const NOTE_KEYS = [
  "core", "opening", "early", "augments", "carousel", "middle", "rolling", "stabilize", "endgame", "items", "positioning", "matchups",
] as const satisfies readonly (keyof LineupNotes)[];

/** Where the notes of a guide written before issue 28 go: some share a part, one after the other. */
export const OLD_NOTE_KEYS: Readonly<Record<string, keyof LineupNotes>> = {
  unlock: "middle", late: "stabilize", tips: "core",
};

/** The parts of the guide skeleton (issue 28), each with where it came from. */
export const GUIDE_PARTS = [
  "identity", "board", "tempo", "path", "opening", "gear", "augments", "strength", "exits", "notes", "attachments",
] as const;
export type GuidePart = (typeof GUIDE_PARTS)[number];

/**
 * How far a part is to be trusted: the structured fields of an official source,
 * what a person wrote or checked, what was read off an image or text by a
 * machine and not yet checked, or what we worked out.
 */
export type Confidence = "official" | "confirmed" | "extracted" | "inferred";
export const CONFIDENCES: readonly Confidence[] = ["official", "confirmed", "extracted", "inferred"];

export interface Provenance {
  confidence: Confidence;
  /** Index into the guide's sources. */
  source?: number;
}

export type SourceKind = "official" | "stats" | "image" | "article" | "video" | "manual";
export const SOURCE_KINDS: readonly SourceKind[] = ["official", "stats", "image", "article", "video", "manual"];

export interface GuideSource {
  kind: SourceKind;
  title?: string;
  author?: string;
  url?: string;
  publishedAt?: string;
  fetchedAt?: string;
  /** What was kept of it on this machine, as paths in the libraries' folder (S36). */
  files?: string[];
}

/** Numbers from games played, for the built-in library (S34). */
export interface LineupStatistics {
  avgPlace?: number;
  /** 0–1. */
  top4?: number;
  win?: number;
  pickRate?: number;
  games?: number;
  /** The day the numbers are of. */
  date?: string;
  tier?: string;
}

/**
 * Where a lineup of a custom library came from, if from the built-in one: a
 * reference follows it, a copy is the user's and says when it has changed.
 */
export interface LineupOrigin {
  library: string;
  id: string;
  mode: "ref" | "copy";
  /** A copy whose original has changed since; a reference whose original is gone is dropped. */
  outdated?: boolean;
}

/** One lineup guide, as the guide skeleton (issue 28) has it. Only id, name and units are a must. */
export interface Lineup {
  id: string;
  name: string;
  quality: string;
  author: string;
  updatedAt: string;
  /** The season and patch it is for, e.g. "2026.S19" and "19.1b". */
  season?: string;
  patch?: string;
  sources: GuideSource[];
  provenance: Partial<Record<GuidePart, Provenance>>;
  units: LineupUnit[];
  /** Units fielded on the way to the final board. */
  boards: { early: string[]; middle: string[] };
  /** The early board again, for a guide that says where they stand. */
  start: LineupUnit[];
  /** The codes the game's own planner takes for the boards. */
  codes: { early?: string; late?: string };
  /** Augment ids; `avoid` are not to be taken for it. */
  augments: { recommended: string[]; alternatives: string[]; avoid?: string[] };
  tempo: Tempo;
  /** What makes it playable: unit, item and augment ids, the kinds of items and augments, and in words. */
  enter: Opening & { text?: string };
  /** One of `enter.augments` is a must. */
  needsAugment: string[];
  /** Components to take from the carousel, the most wanted first. */
  components: string[];
  notes: LineupNotes;
  pace?: NonNullable<EngineLineup["pace"]>;
  gear: Gear[];
  grade?: Grade;
  statistics?: LineupStatistics;
  exits?: Exit[];
  /** For the UI. */
  difficulty?: string;
  stats?: string;
  origin?: LineupOrigin;
  /** Why it is to be checked again: written before the patch or its last hotfix (S34). */
  stale?: string;
}

/** The parts a lineup has something in. */
export function filledParts(l: Lineup): GuidePart[] {
  const has: Record<GuidePart, boolean> = {
    identity: true,
    board: l.units.length > 0,
    tempo: true,
    path: l.boards.early.length + l.boards.middle.length + l.start.length + l.components.length > 0,
    opening: l.enter.units.length + l.enter.traits.length + l.enter.items.length + l.enter.itemKinds.length
      + l.enter.augments.length + l.enter.augmentKinds.length > 0 || !!l.enter.text,
    gear: l.gear.length > 0,
    augments: l.augments.recommended.length + l.augments.alternatives.length + (l.augments.avoid?.length ?? 0) + l.needsAugment.length > 0,
    strength: !!l.grade || !!l.statistics || !!l.difficulty || !!l.stats,
    exits: !!l.exits?.length,
    notes: Object.values(l.notes).some(Boolean),
    attachments: !!(l.codes.early || l.codes.late),
  };
  return GUIDE_PARTS.filter((p) => has[p]);
}

/**
 * Where each filled part came from: as given, else `confidence` from the first
 * source. A tempo nobody gave is ours.
 */
export function provenanceOf(
  l: Lineup,
  confidence: Confidence,
  given: Lineup["provenance"] = {},
  tempoGiven = true,
): Lineup["provenance"] {
  const base: Provenance = { confidence, ...(l.sources.length && { source: 0 }) };
  return Object.fromEntries(filledParts(l).map((part) => [
    part, given[part] ?? (part === "tempo" && !tempoGiven ? { confidence: "inferred" } : base),
  ]));
}

/** Null if there is no such place on the board. */
export function parsePlace(row: unknown, col: unknown): LineupUnit["at"] | null {
  const [r, c] = [Number(row), Number(col)];
  return [1, 2, 3, 4].includes(r) && Number.isInteger(c) && c >= 1 && c <= 7 ? { row: r, col: c } : null;
}

const REROLL: Record<number, Tempo> = { 1: "reroll5", 2: "reroll6", 3: "reroll7" };

/** How a lineup is played goes by what its carries cost; the official levels are only those of its boards. */
export function inferTempo(units: readonly LineupUnit[], db: GameDatabase): Tempo {
  const cost = (u: LineupUnit) => db.units.find((x) => x.id === u.unitId)?.cost ?? 0;
  const carries = units.filter((u) => u.carry);
  const cheap = Math.max(0, ...carries.map(cost));
  const reroll = carries.every((u) => u.star === 3) ? REROLL[cheap] : undefined;
  const legends = units.filter((u) => cost(u) >= 5).length;
  return reroll ?? (legends >= 4 && legends * 2 >= units.length ? "fast9" : "fast8");
}

const NOTE_FIELDS: [keyof LineupNotes, string][] = [
  ["middle", "hero_task_info"],
  ["early", "early_info"],
  ["rolling", "d_time"],
  ["items", "equipment_info"],
  ["augments", "hex_info"],
  ["positioning", "location_info"],
  ["matchups", "enemy_info"],
];

const idList = (v: unknown) =>
  typeof v === "string" ? v.split(",").map((id) => id.trim()).filter(Boolean) : [];

/** Unit ids of a board; nothing if it is not one, since a lineup is usable without. */
const heroIds = (board: unknown) =>
  (Array.isArray(board) ? (board as unknown[]) : []).flatMap((hero) => {
    const { chess_type: type, hero_id: id } = (hero ?? {}) as Record<string, unknown>;
    return type === "hero" && typeof id === "string" && id ? [normalizeUnitId(id)] : [];
  });

const strings = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && x !== "") : []);

export function parseLineupsWithReport(raw: string, db: GameDatabase): { lineups: Lineup[]; skipped: number } {
  const { lineup_list: list } = object(parseLenientJson(raw), "Lineup file");
  if (!Array.isArray(list)) throw new DataFormatError("lineup_list: expected an array");

  const lineups: Lineup[] = [];
  let skipped = 0;
  for (const value of list as unknown[]) {
    try {
      const entry = object(value, "Lineup entry");
      if (typeof entry.detail !== "string") throw new DataFormatError("detail: expected a string");
      const detail = object(parseLenientJson(entry.detail), "Lineup detail");
      const units: LineupUnit[] = [];
      const threeStar = idList(detail.level_3_heros).map(normalizeUnitId);
      if (Array.isArray(detail.hero_location)) {
        for (const value of detail.hero_location as unknown[]) {
          const hero = object(value, "hero_location entry");
          if (hero.chess_type !== "hero") continue;
          if (typeof hero.hero_id !== "string" || !hero.hero_id.trim()) {
            throw new DataFormatError("hero_id: expected a nonempty string");
          }
          const unitId = normalizeUnitId(hero.hero_id);
          const star = threeStar.includes(unitId) ? 3 : Number(String(hero.numStar ?? "").trim() || "1");
          const [row, col] = String(hero.location ?? "").split(",");
          const at = parsePlace(row, col);
          units.push({
            unitId,
            star: Number.isFinite(star) ? star : 1,
            items: typeof hero.equipment_id === "string"
              ? hero.equipment_id.split(",").map((id) => id.trim()).filter(Boolean)
              : [],
            carry: Boolean(hero.is_carry_hero),
            ...(at && { at }),
          });
        }
      }

      const notes: LineupNotes = {};
      for (const [key, field] of NOTE_FIELDS) {
        const text = detail[field];
        if (typeof text === "string" && text.trim()) notes[key] = notes[key] ? `${notes[key]}\n\n${text.trim()}` : text.trim();
      }
      const hexbuff = detail.hexbuff && typeof detail.hexbuff === "object"
        ? (detail.hexbuff as Record<string, unknown>)
        : {};
      const authorData = entry.lineupauthor_data && typeof entry.lineupauthor_data === "object"
        ? (entry.lineupauthor_data as Record<string, unknown>)
        : {};

      const name = String(detail.line_name ?? "");
      const conditions = detail.playable_conditions && typeof detail.playable_conditions === "object"
        ? (detail.playable_conditions as Record<string, unknown>)
        : {};
      const enter = {
        items: strings(conditions.equipids),
        units: strings(conditions.heroids).map(normalizeUnitId),
        augments: strings(conditions.buffids),
        traits: [],
        itemKinds: [],
        augmentKinds: [],
      };

      const author = typeof authorData.name === "string" ? authorData.name : "";
      const updatedAt = typeof entry.update_time === "string" ? entry.update_time : "";
      const lineup: Lineup = {
        id: String(entry.id ?? ""),
        name,
        quality: String(entry.quality ?? ""),
        author,
        updatedAt,
        sources: [{ kind: "official", title: "官方阵容推荐", ...(author && { author }), ...(updatedAt && { publishedAt: updatedAt }) }],
        provenance: {},
        units,
        boards: { early: heroIds(detail.hero_location_l6), middle: heroIds(detail.hero_location_l8) },
        start: [],
        codes: {},
        gear: [],
        augments: { recommended: idList(hexbuff.recomm), alternatives: idList(hexbuff.replace) },
        tempo: inferTempo(units, db),
        enter,
        needsAugment: name.includes("强化专属") ? enter.augments : [],
        components: idList(detail.equipment_order),
        notes,
      };
      lineup.provenance = provenanceOf(lineup, "official", {}, false);
      lineups.push(lineup);
    } catch (error) {
      if (!(error instanceof SyntaxError || error instanceof DataFormatError)) throw error;
      skipped++;
    }
  }
  return { lineups, skipped };
}

export function parseLineups(raw: string, db: GameDatabase): Lineup[] {
  return parseLineupsWithReport(raw, db).lineups;
}

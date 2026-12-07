import { DataFormatError, normalizeUnitId, object, parseLenientJson } from "./tencent.ts";

export interface LineupUnit {
  unitId: string;
  star: number;
  items: string[];
  carry: boolean;
}

/** Free-text guidance of a lineup, keyed by topic. Tencent's text: cached locally, never committed. */
export interface LineupNotes {
  unlock?: string;
  early?: string;
  rolling?: string;
  items?: string;
  augments?: string;
  positioning?: string;
  matchups?: string;
}

export interface Lineup {
  id: string;
  name: string;
  quality: string;
  author: string;
  updatedAt: string;
  units: LineupUnit[];
  /** Units fielded on the way to the final board. */
  boards: { early: string[]; middle: string[] };
  unlockUnitIds: string[];
  levels: { early?: string; middle?: string; final?: string };
  /** Augment ids. */
  augments: { recommended: string[]; alternatives: string[] };
  notes: LineupNotes;
}

const NOTE_FIELDS: [keyof LineupNotes, string][] = [
  ["unlock", "hero_task_info"],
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

export function parseLineupsWithReport(raw: string): { lineups: Lineup[]; skipped: number } {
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
      if (Array.isArray(detail.hero_location)) {
        for (const value of detail.hero_location as unknown[]) {
          const hero = object(value, "hero_location entry");
          if (hero.chess_type !== "hero") continue;
          if (typeof hero.hero_id !== "string" || !hero.hero_id.trim()) {
            throw new DataFormatError("hero_id: expected a nonempty string");
          }
          const star = Number(String(hero.numStar ?? "").trim() || "1");
          units.push({
            unitId: normalizeUnitId(hero.hero_id),
            star: Number.isFinite(star) ? star : 1,
            items: typeof hero.equipment_id === "string"
              ? hero.equipment_id.split(",").map((id) => id.trim()).filter(Boolean)
              : [],
            carry: Boolean(hero.is_carry_hero),
          });
        }
      }

      const levels: Lineup["levels"] = {};
      if (detail.needLevel_early != null) levels.early = String(detail.needLevel_early);
      if (detail.needLevel_middle != null) levels.middle = String(detail.needLevel_middle);
      if (detail.needLevel != null) levels.final = String(detail.needLevel);

      const notes: LineupNotes = {};
      for (const [key, field] of NOTE_FIELDS) {
        const text = detail[field];
        if (typeof text === "string" && text.trim()) notes[key] = text.trim();
      }
      const hexbuff = detail.hexbuff && typeof detail.hexbuff === "object"
        ? (detail.hexbuff as Record<string, unknown>)
        : {};
      const authorData = entry.lineupauthor_data && typeof entry.lineupauthor_data === "object"
        ? (entry.lineupauthor_data as Record<string, unknown>)
        : {};

      lineups.push({
        id: String(entry.id ?? ""),
        name: String(detail.line_name ?? ""),
        quality: String(entry.quality ?? ""),
        author: typeof authorData.name === "string" ? authorData.name : "",
        updatedAt: typeof entry.update_time === "string" ? entry.update_time : "",
        units,
        boards: { early: heroIds(detail.hero_location_l6), middle: heroIds(detail.hero_location_l8) },
        unlockUnitIds: Array.isArray(detail.hero_task_id_list)
          ? detail.hero_task_id_list.filter((id): id is string => typeof id === "string").map(normalizeUnitId)
          : [],
        levels,
        augments: { recommended: idList(hexbuff.recomm), alternatives: idList(hexbuff.replace) },
        notes,
      });
    } catch (error) {
      if (!(error instanceof SyntaxError || error instanceof DataFormatError)) throw error;
      skipped++;
    }
  }
  return { lineups, skipped };
}

export function parseLineups(raw: string): Lineup[] {
  return parseLineupsWithReport(raw).lineups;
}

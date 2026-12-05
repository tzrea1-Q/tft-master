import { DataFormatError, normalizeUnitId, object, parseLenientJson } from "./tencent.ts";

export interface LineupUnit {
  unitId: string;
  star: number;
  items: string[];
  carry: boolean;
}

export interface Lineup {
  id: string;
  name: string;
  quality: string;
  units: LineupUnit[];
  unlockUnitIds: string[];
  levels: { early?: string; middle?: string; final?: string };
}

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

      lineups.push({
        id: String(entry.id ?? ""),
        name: String(detail.line_name ?? ""),
        quality: String(entry.quality ?? ""),
        units,
        unlockUnitIds: Array.isArray(detail.hero_task_id_list)
          ? detail.hero_task_id_list.filter((id): id is string => typeof id === "string").map(normalizeUnitId)
          : [],
        levels,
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

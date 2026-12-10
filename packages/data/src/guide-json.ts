// A lineup written back as a guide of a library file (issue 28): what a copy
// of a built-in lineup or an imported one is kept as. `parseGuide` reads it
// back to the same lineup.

import { GRADES } from "@tft-master/core";
import type { Lineup, LineupUnit } from "./lineups.ts";

const unit = (u: LineupUnit) => ({
  unit: u.unitId,
  star: u.star,
  ...(u.items.length && { items: u.items }),
  ...(u.carry && { carry: true }),
  ...(u.at && { at: [u.at.row, u.at.col] }),
  ...(u.flex && { flex: true }),
});

const some = <T extends object>(o: T) => Object.fromEntries(Object.entries(o).filter(([, v]) => (Array.isArray(v) ? v.length : v !== undefined && v !== "")));

/** The guide JSON of a lineup; ids, not names, so it reads back whatever the names become. */
export function toGuide(l: Lineup): Record<string, unknown> {
  const early = l.start.length ? l.start.map(unit) : l.boards.early;
  return some({
    id: l.id,
    name: l.name,
    quality: l.quality,
    // A guide's quality is read as its grade: say so where it is not.
    grade: l.grade ? (l.grade === l.quality ? undefined : l.grade) : (GRADES as readonly string[]).includes(l.quality) ? null : undefined,
    author: l.author,
    updatedAt: l.updatedAt,
    season: l.season,
    patch: l.patch,
    sources: l.sources,
    provenance: Object.keys(l.provenance).length ? l.provenance : undefined,
    tempo: l.tempo,
    units: l.units.map(unit),
    boards: early.length || l.boards.middle.length ? some({ early, middle: l.boards.middle }) : undefined,
    codes: l.codes.early || l.codes.late ? l.codes : undefined,
    gear: l.gear.map((g) => some({ unit: g.unitId, sets: g.sets, artifacts: g.artifacts, radiants: g.radiants, emblems: g.emblems })),
    levels: l.pace?.levels,
    rollAt: l.pace?.rollAt,
    stopStar: l.pace?.stopStar,
    components: l.components,
    augments: l.augments.recommended.length || l.augments.alternatives.length || l.augments.avoid?.length ? some(l.augments) : undefined,
    needsAugment: l.needsAugment,
    enter: Object.keys(some(l.enter)).length ? some(l.enter) : undefined,
    exits: l.exits,
    statistics: l.statistics,
    difficulty: l.difficulty,
    stats: l.stats,
    notes: Object.keys(l.notes).length ? l.notes : undefined,
  });
}

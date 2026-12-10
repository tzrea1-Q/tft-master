// Units the entry drawer offers, with the search keys computed once here so the
// page (desktop window or phone) needs no pinyin dictionary.

import { GRADES, tempoOf, type Catalog, type CatalogUnit, type EngineSeason, type GuideView } from "@tft-master/core";
import type { GameDatabase, Library, Lineup } from "@tft-master/data";
import { pinyin } from "pinyin-pro";
import { artUrl } from "./art.ts";

const syllables = (name: string, pattern?: "first") =>
  pinyin(name, { toneType: "none", type: "array", ...(pattern ? { pattern } : {}) })
    .join("")
    .toLowerCase();

const NOTES: [keyof Lineup["notes"], string, GuideView["notes"][number]["stages"]][] = [
  ["core", "核心", null],
  ["opening", "开局留牌", [1, 1]],
  ["early", "前期", [1, 2]],
  ["augments", "海克斯", null],
  ["carousel", "选秀", null],
  ["middle", "中期", [3, 4]],
  ["rolling", "搜牌", [3, 4]],
  ["stabilize", "稳血或升 9", [4, 5]],
  ["endgame", "收尾", [5, 9]],
  ["items", "装备", null],
  ["positioning", "站位", null],
  ["matchups", "克制", null],
];

const plain = (text: string) => text.replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, "").trim();

const percent = (x: number) => `${Math.round(x * 100)}%`;

/** The ranked statistics in a line, e.g. "前四 61% · 平均 3.9 名 · 5,000 局（12-10，黄金到翡翠）". */
export function statisticsText(s: Lineup["statistics"]): string | null {
  if (!s) return null;
  const parts = [
    s.top4 !== undefined && `前四 ${percent(s.top4)}`,
    s.win !== undefined && `登顶 ${percent(s.win)}`,
    s.avgPlace !== undefined && `平均 ${s.avgPlace.toFixed(1)} 名`,
    s.games !== undefined && `${s.games.toLocaleString("en-US")} 局`,
  ].filter(Boolean);
  const when = [s.date && s.date.replace(/^\d{4}(\d{2})(\d{2})$/, "$1-$2"), s.tier].filter(Boolean).join("，");
  return parts.length ? `${parts.join(" · ")}${when ? `（${when}）` : ""}` : null;
}

function guideView(l: Lineup, season: EngineSeason | null): GuideView {
  const bare = (unitId: string) => ({ unitId, star: 1, items: [], carry: false });
  const notes = NOTES.flatMap(([key, title, stages]) => (l.notes[key] ? [{ title, stages, text: plain(l.notes[key]) }] : []));
  // It comes first in the game, so it comes right after what the lineup is about.
  if (l.enter.text) notes.splice(Number(notes[0]?.title === "核心"), 0, { title: "开局条件", stages: null, text: plain(l.enter.text) });
  return {
    id: l.id, name: l.name, grade: l.grade ?? null, tempo: (season && tempoOf(l, season)?.name) ?? "",
    difficulty: l.difficulty ?? null, stats: l.stats ?? statisticsText(l.statistics), updatedAt: l.updatedAt,
    late: l.units, early: l.start.length ? l.start : l.boards.early.map(bare),
    codes: l.codes, augments: l.augments, needsAugment: l.needsAugment, gear: l.gear, notes,
    ...(l.origin && { origin: { mode: l.origin.mode, outdated: !!l.origin.outdated } }),
    ...(l.stale && { stale: l.stale }),
  };
}

export function buildCatalog(
  db: GameDatabase | null,
  library: Library | null,
  season: EngineSeason | null = null,
  /** Every library (S33); just the one in use if not given. */
  libraries: readonly Library[] = library ? [library] : [],
): Catalog {
  if (!db) return { version: null, units: [], items: [], augments: {}, guides: [], library: null, libraries: [] };
  const traitName = new Map(db.traits.map((t) => [t.id, t.name]));
  const seen = new Set<string>();
  const units: CatalogUnit[] = [];
  for (const u of db.units) {
    // The shop also sells the legends of cost 7; what costs nothing is summoned.
    if (u.cost < 1 || seen.has(u.id)) continue;
    seen.add(u.id);
    units.push({
      id: u.id,
      name: u.name,
      cost: u.cost,
      traits: u.traitIds.map((id) => traitName.get(id) ?? id),
      image: artUrl("champions", u.image),
      initials: syllables(u.name, "first"),
      pinyin: syllables(u.name),
      en: u.id.replace(/^DA_/, "").replace(/\d+$/, "").toLowerCase(),
    });
  }
  units.sort((a, b) => a.cost - b.cost || a.pinyin.localeCompare(b.pinyin));
  // Databases cached by an older version may have no item images yet.
  const items = db.items.map(({ id, name, image }) => ({ id, name, image: artUrl("equip", image) }));
  // Every augment, for saying which one was taken (issue 24).
  const augments = Object.fromEntries(db.augments.map(({ id, name, tier }) => [id, { name, tier, initials: syllables(name, "first"), pinyin: syllables(name) }]));
  const gradeOf = (g: GuideView) => (g.grade ? GRADES.indexOf(g.grade) : GRADES.length);
  const views = (l: Library) => l.lineups.map((x) => guideView(x, season)).sort((a, b) => gradeOf(a) - gradeOf(b));
  const guides = library ? views(library) : [];
  return {
    version: db.version.version, units, items, augments, guides,
    libraries: libraries.map((l) => ({
      id: l.id, name: l.name, kind: l.kind, active: l.id === library?.id, guides: l.id === library?.id ? guides : views(l),
    })),
    library: library && { name: library.name, lineups: library.lineups.length, own: library.own, problems: library.problems },
  };
}

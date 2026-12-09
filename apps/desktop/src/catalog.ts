// Units the entry drawer offers, with the search keys computed once here so the
// page (desktop window or phone) needs no pinyin dictionary.

import { GRADES, tempoOf, type Catalog, type CatalogUnit, type EngineSeason, type GuideView } from "@tft-master/core";
import type { GameDatabase, Library, Lineup } from "@tft-master/data";
import { pinyin } from "pinyin-pro";

const ART = "https://game.gtimg.cn/images/lol/act/img/tft/";

const syllables = (name: string, pattern?: "first") =>
  pinyin(name, { toneType: "none", type: "array", ...(pattern ? { pattern } : {}) })
    .join("")
    .toLowerCase();

const NOTES: [keyof Lineup["notes"], string, GuideView["notes"][number]["stages"]][] = [
  ["core", "核心", null],
  ["unlock", "解锁", null],
  ["early", "前期", [1, 2]],
  ["middle", "中期", [3, 4]],
  ["rolling", "搜牌", [3, 4]],
  ["late", "后期", [5, 9]],
  ["items", "装备", null],
  ["augments", "海克斯", null],
  ["positioning", "站位", null],
  ["matchups", "克制", null],
  ["tips", "信息差", null],
];

const plain = (text: string) => text.replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, "").trim();

function guideView(l: Lineup, season: EngineSeason | null): GuideView {
  const bare = (unitId: string) => ({ unitId, star: 1, items: [], carry: false });
  const notes = NOTES.flatMap(([key, title, stages]) => (l.notes[key] ? [{ title, stages, text: plain(l.notes[key]) }] : []));
  // It comes first in the game, so it comes right after what the lineup is about.
  if (l.enter.text) notes.splice(Number(notes[0]?.title === "核心"), 0, { title: "开局条件", stages: null, text: plain(l.enter.text) });
  return {
    id: l.id, name: l.name, grade: l.grade ?? null, tempo: (season && tempoOf(l, season)?.name) ?? "",
    difficulty: l.difficulty ?? null, stats: l.stats ?? null, updatedAt: l.updatedAt,
    late: l.units, early: l.start.length ? l.start : l.boards.early.map(bare),
    codes: l.codes, augments: l.augments, needsAugment: l.needsAugment, gear: l.gear, notes,
  };
}

export function buildCatalog(db: GameDatabase | null, library: Library | null, season: EngineSeason | null = null): Catalog {
  if (!db) return { version: null, units: [], items: [], augments: {}, guides: [], library: null };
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
      image: u.image ? `${ART}champions/${u.image}` : null,
      initials: syllables(u.name, "first"),
      pinyin: syllables(u.name),
      en: u.id.replace(/^DA_/, "").replace(/\d+$/, "").toLowerCase(),
    });
  }
  units.sort((a, b) => a.cost - b.cost || a.pinyin.localeCompare(b.pinyin));
  // Databases cached by an older version may have no item images yet.
  const items = db.items.map(({ id, name, image }) => ({ id, name, image: image ? `${ART}equip/${image}` : null }));
  const asked = new Set(library?.lineups.flatMap((l) => [...l.needsAugment, ...l.augments.recommended, ...l.augments.alternatives]));
  const augments = Object.fromEntries(db.augments.filter((a) => asked.has(a.id)).map(({ id, name, tier }) => [id, { name, tier }]));
  const gradeOf = (g: GuideView) => (g.grade ? GRADES.indexOf(g.grade) : GRADES.length);
  const guides = (library?.lineups ?? []).map((l) => guideView(l, season)).sort((a, b) => gradeOf(a) - gradeOf(b));
  return {
    version: db.version.version, units, items, augments, guides,
    library: library && { lineups: library.lineups.length, own: library.own, problems: library.problems },
  };
}

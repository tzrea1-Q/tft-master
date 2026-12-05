// Units the entry drawer offers, with the search keys computed once here so the
// page (desktop window or phone) needs no pinyin dictionary.

import type { Catalog, CatalogUnit } from "@tft-master/core";
import type { GameDatabase } from "@tft-master/data";
import { pinyin } from "pinyin-pro";

const PORTRAITS = "https://game.gtimg.cn/images/lol/act/img/tft/champions/";

const syllables = (name: string, pattern?: "first") =>
  pinyin(name, { toneType: "none", type: "array", ...(pattern ? { pattern } : {}) })
    .join("")
    .toLowerCase();

export function buildCatalog(db: GameDatabase | null): Catalog {
  if (!db) return { version: null, units: [] };
  const traitName = new Map(db.traits.map((t) => [t.id, t.name]));
  const seen = new Set<string>();
  const units: CatalogUnit[] = [];
  for (const u of db.units) {
    if (!u.inShop || seen.has(u.id)) continue;
    seen.add(u.id);
    units.push({
      id: u.id,
      name: u.name,
      cost: u.cost,
      traits: u.traitIds.map((id) => traitName.get(id) ?? id),
      image: u.image ? PORTRAITS + u.image : null,
      initials: syllables(u.name, "first"),
      pinyin: syllables(u.name),
      en: u.id.replace(/^DA_/, "").replace(/\d+$/, "").toLowerCase(),
    });
  }
  units.sort((a, b) => a.cost - b.cost || a.pinyin.localeCompare(b.pinyin));
  return { version: db.version.version, units };
}

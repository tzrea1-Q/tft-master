import type { CatalogUnit } from "@tft-master/core";

export function search(units: CatalogUnit[], query: string, targets: ReadonlySet<string>): CatalogUnit[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  function score(unit: CatalogUnit): number {
    const name = unit.name.toLowerCase();
    const initials = unit.initials.toLowerCase();
    if (name === q) return 0;
    if (name.includes(q)) return 0.5;
    if (initials === q) return 0.8;
    if (initials.startsWith(q)) return 1;
    if (unit.pinyin.toLowerCase().startsWith(q)) return 2;
    if (initials.includes(q)) return 3;
    if (unit.en.toLowerCase().startsWith(q)) return 4;
    return Infinity;
  }
  return units.map((unit) => ({ unit, score: score(unit) }))
    .filter((entry) => Number.isFinite(entry.score))
    .sort((a, b) => a.score - b.score ||
      Number(targets.has(b.unit.id)) - Number(targets.has(a.unit.id)) ||
      a.unit.cost - b.unit.cost)
    .map(({ unit }) => unit);
}

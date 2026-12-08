import type { Advice, Catalog, CatalogUnit } from "@tft-master/core";
import { Portrait, unitName } from "./unit.tsx";

const ROWS = [1, 2, 3, 4];
const COLUMNS = [1, 2, 3, 4, 5, 6, 7];
/** Every other row is half a place to the right. */
const place = (row: number, col: number) => ({ gridRow: row, gridColumn: `${2 * col - 1 + Number(row % 2 === 0)} / span 2` });

/** Where the units of the plan's lineup stand, the front row at the top. */
export function FormationMap({ advice, byId, catalog }: {
  advice: Advice;
  catalog: Catalog | undefined;
  byId: ReadonlyMap<string, CatalogUnit>;
}) {
  const { formation, plan, matches } = advice;
  if (!formation) return null;
  const fielded = new Set(matches[0]?.have);
  const note = plan.lineupId === null ? undefined : catalog?.positioning[plan.lineupId];
  return <>
    <ul class="formation">
      {ROWS.flatMap((row) => COLUMNS.map((col) => {
        const unit = formation.units.find((u) => u.row === row && u.col === col);
        if (!unit) return <li key={`${row},${col}`} class="vacant" style={place(row, col)} aria-hidden="true" />;
        const name = unitName(unit.unitId, byId.get(unit.unitId));
        return <li key={`${row},${col}`} style={place(row, col)} aria-label={`${name}，第 ${row} 排第 ${col} 格`}>
          <Portrait id={unit.unitId} unit={byId.get(unit.unitId)} look={fielded.has(unit.unitId) ? undefined : "missing"} />
        </li>;
      }))}
    </ul>
    <p class="muted">最上面是靠近敌人的前排，左右可以整个对调。{note}</p>
  </>;
}

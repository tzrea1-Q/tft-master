import type { Catalog, CatalogUnit } from "@tft-master/core";
import { ItemIcon, Portrait, unitName } from "./unit.tsx";

const ROWS = [1, 2, 3, 4];
const COLUMNS = [1, 2, 3, 4, 5, 6, 7];
/** Every other row is half a place to the right. */
const place = (row: number, col: number) => ({ gridRow: row, gridColumn: `${2 * col - 1 + Number(row % 2 === 0)} / span 2` });

export interface Placed {
  unitId: string;
  row: number;
  col: number;
  items?: readonly string[];
}

/** Where units stand, the front row at the top. Those that are not `fielded` are faint, unless they are on the `bench`. */
export function FormationMap({ units, fielded, bench = null, byId, catalog }: {
  units: readonly Placed[];
  fielded: ReadonlySet<string> | null;
  bench?: ReadonlySet<string> | null;
  catalog: Catalog | undefined;
  byId: ReadonlyMap<string, CatalogUnit>;
}) {
  const items = new Map(catalog?.items.map((i) => [i.id, i]));
  return <ul class="formation">
    {ROWS.flatMap((row) => COLUMNS.map((col) => {
      const unit = units.find((u) => u.row === row && u.col === col);
      if (!unit) return <li key={`${row},${col}`} class="vacant" style={place(row, col)} aria-hidden="true" />;
      const name = unitName(unit.unitId, byId.get(unit.unitId));
      return <li key={`${row},${col}`} style={place(row, col)} aria-label={`${name}，第 ${row} 排第 ${col} 格`}>
        <Portrait id={unit.unitId} unit={byId.get(unit.unitId)} look={!fielded || fielded.has(unit.unitId) ? undefined : bench?.has(unit.unitId) ? "maybe" : "missing"} />
        {unit.items && unit.items.length > 0 && <span class="worn">{unit.items.map((id, i) => <ItemIcon key={i} id={id} item={items.get(id)} />)}</span>}
      </li>;
    }))}
  </ul>;
}

export const FORMATION_HINT = "最上面是靠近敌人的前排，左右可以整个对调。";

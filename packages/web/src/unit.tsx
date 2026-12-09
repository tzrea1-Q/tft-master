import { useState } from "preact/hooks";
import type { CatalogItem, CatalogUnit } from "@tft-master/core";

interface PortraitProps {
  id: string;
  unit?: CatalogUnit | undefined;
  star?: number | undefined;
  /** "missing": not owned; "maybe": may be on the bench. */
  look?: "missing" | "maybe" | undefined;
}

export function ItemIcon({ id, item }: { id: string; item: CatalogItem | undefined }) {
  return <span class="item" title={item?.name ?? id}>
    {item?.image && <img src={item.image} alt={item.name}
      onError={(event) => { event.currentTarget.style.visibility = "hidden"; }} />}
  </span>;
}

/** Catalog name, or a readable form of the id while the database is loading. */
export const unitName = (id: string, unit?: CatalogUnit) =>
  unit?.name ?? id.replace(/^DA_/, "").replace(/\d+$/, "");

export function Portrait({ id, unit, star, look }: PortraitProps) {
  const [broken, setBroken] = useState(false);
  const name = unitName(id, unit);
  return <span class={`portrait c${unit?.cost ?? 0}${look ? ` ${look}` : ""}`} title={name}>
    {/* The initial shows until the portrait has loaded over it, and stays if it never does. */}
    <span class="face">
      <span aria-hidden="true">{name.slice(0, 1)}</span>
      {unit?.image && !broken && <img src={unit.image} alt="" onError={() => setBroken(true)} />}
    </span>
    {star && <span class="stars" aria-label={`${star}星`}>{"★".repeat(star)}</span>}
  </span>;
}

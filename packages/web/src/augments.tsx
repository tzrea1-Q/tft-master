// Saying which augment was taken (issue 24): the assistant cannot see it, and the
// lineups it points to are weighed by it.

import type { Catalog, ManualAction } from "@tft-master/core";
import { useState } from "preact/hooks";

const SHOWN = 6;

/** One id per name, the first, as guides name them. */
function byName(augments: Catalog["augments"]) {
  const seen = new Set<string>();
  return Object.entries(augments).filter(([, a]) => !seen.has(a.name) && seen.add(a.name));
}

export function AugmentPicker({ catalog, taken, disabled, act }: {
  catalog: Catalog | undefined; taken: readonly string[]; disabled: boolean; act: (action: ManualAction) => void;
}) {
  const [query, setQuery] = useState("");
  const augments = catalog?.augments ?? {};
  const q = query.trim().toLowerCase();
  const found = q ? byName(augments)
    .filter(([id, a]) => !taken.includes(id) && (a.name.includes(query.trim()) || a.initials.startsWith(q) || a.pinyin.startsWith(q)))
    .slice(0, SHOWN) : [];
  const take = (augmentId: string) => {
    act({ kind: "takeAugment", augmentId });
    setQuery("");
  };
  return <div class="augment-picker">
    {taken.length > 0 && <ul class="taken" aria-label="拿了的海克斯">{taken.map((id) => <li key={id}>
      {augments[id]?.name ?? id}
      <button class="x" disabled={disabled} aria-label={`没拿${augments[id]?.name ?? id}`} onClick={() => act({ kind: "dropAugment", augmentId: id })}>×</button>
    </li>)}</ul>}
    <input type="search" value={query} disabled={disabled} placeholder="拿了别的海克斯？输入名字或拼音"
      aria-label="搜索海克斯" onInput={(e) => setQuery(e.currentTarget.value)} />
    {found.length > 0 && <ul class="found">{found.map(([id, a]) => <li key={id}>
      <button class={`tier${a.tier}`} disabled={disabled} onClick={() => take(id)}>{a.name}</button>
    </li>)}</ul>}
  </div>;
}

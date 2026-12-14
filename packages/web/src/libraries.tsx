// The strategy libraries (issue 28, S33): browsing any of them on the lineup
// page, and the list of libraries the library page (S41) manages them with.

import { useState } from "preact/hooks";
import type { ComponentChildren } from "preact";
import { GRADES, type Catalog, type CatalogUnit, type ClientMessage, type GuideView, type LibraryListing, type ManualAction } from "@tft-master/core";
import { lineupName } from "./format.ts";
import { Fold, Grade, Guide } from "./guide.tsx";

export const ORIGIN = (o: NonNullable<GuideView["origin"]>) =>
  o.mode === "ref" ? "引用自带库" : o.outdated ? "复制自带库 · 自带库有更新" : "复制自带库";

/** Every lineup of a library, best first, to read and to lock; the one in use unless another is picked. Changed on the library page. */
export function LibraryBrowser({ catalog, byId, locked, disabled, act }: {
  catalog: Catalog;
  byId: ReadonlyMap<string, CatalogUnit>;
  locked: string | null;
  disabled: boolean;
  act: (action: ManualAction) => void;
}) {
  const active = catalog.libraries.find((l) => l.active) ?? null;
  const [picked, pick] = useState<string | null>(null);
  const shown: LibraryListing | null = catalog.libraries.find((l) => l.id === picked) ?? active;
  // Without the listing (an older app), the guides in use are all there is.
  const guides = shown?.guides ?? catalog.guides;
  if (!guides.length && !catalog.libraries.length) return null;
  const groups = [...GRADES, null].map((grade) => guides.filter((g) => g.grade === grade)).filter((g) => g.length);

  const entry = (guide: GuideView) => {
    const { short, detail } = lineupName(guide.name);
    const usable = shown?.active ?? true;
    return <li key={guide.id}><Fold className="entry" summary={<><Grade grade={guide.grade} /><b>{short}</b>
      <span class="muted">{[guide.tempo, guide.difficulty, guide.needsAugment.length && "要专属海克斯", guide.stale && "待复核", guide.origin && ORIGIN(guide.origin)].filter(Boolean).join(" · ")}</span></>}>
      {() => <>
        {detail && <p class="muted">{detail}</p>}
        {usable && <button class="lock" aria-pressed={locked === guide.id} aria-label={`锁定${short}`} disabled={disabled}
          onClick={() => act({ kind: "lockLineup", lineupId: locked === guide.id ? null : guide.id })}>{locked === guide.id ? "已锁定" : "锁定这套"}</button>}
        <Guide guide={guide} fielded={null} catalog={catalog} byId={byId} />
      </>}
    </Fold></li>;
  };

  return <section class="block" aria-label="全部阵容">
    <header>
      <h2>{catalog.libraries.length > 1
        ? <select aria-label="看哪个攻略库" value={shown?.id} onChange={(e) => pick(e.currentTarget.value)}>
          {catalog.libraries.map((l) => <option key={l.id} value={l.id}>{l.name}{l.active ? "（在用）" : ""}</option>)}
        </select>
        : "全部阵容"}</h2>
      <span class="muted">{guides.length} 套</span>
    </header>
    {shown && !shown.active && <p class="muted">没在用这个库，在「攻略库」页可以换。</p>}
    {!guides.length && <p class="muted">这个库还是空的，在「攻略库」页添阵容。</p>}
    <ul class="library">{groups.flatMap((g) => g.map(entry))}</ul>
  </section>;
}

/** The libraries, which one is in use, a new one, renaming and putting one aside; `extra` for each, `footer` below. */
export function LibraryManager({ libraries, connected, send, extra, footer }: {
  libraries: readonly LibraryListing[];
  connected: boolean;
  send: (message: ClientMessage) => void;
  extra?: (library: LibraryListing) => ComponentChildren;
  footer?: ComponentChildren;
}) {
  const [name, setName] = useState("");
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const create = () => {
    if (!name.trim()) return;
    send({ type: "library", action: "create", name: name.trim() });
    setName("");
  };
  return <section class="block settings" aria-label="攻略库">
    <header><h2>攻略库</h2><span class="muted">同一时间只用一个</span></header>
    <ul class="libraries">{libraries.map((l) => <li key={l.id}>
      {renaming?.id === l.id
        ? <form class="actions" onSubmit={(e) => {
          e.preventDefault();
          if (renaming.name.trim()) send({ type: "library", action: "rename", id: l.id, name: renaming.name.trim() });
          setRenaming(null);
        }}>
          <input aria-label="新名字" value={renaming.name} maxLength={40} onInput={(e) => setRenaming({ id: l.id, name: e.currentTarget.value })} />
          <button type="submit" disabled={!connected}>改名</button>
          <button type="button" onClick={() => setRenaming(null)}>算了</button>
        </form>
        : <div class="actions">
          <span><b>{l.name}</b> <span class="muted">{l.guides.length} 套{l.kind === "builtin" ? "，自动更新" : ""}</span></span>
          {l.active ? <span class="tag">在用</span>
            : <button disabled={!connected || !l.guides.length} onClick={() => send({ type: "library", action: "activate", id: l.id })}>用这个</button>}
          {l.kind === "custom" && <>
            <button disabled={!connected} onClick={() => setRenaming({ id: l.id, name: l.name })}>改名</button>
            <button disabled={!connected} onClick={() => {
              if (window.confirm(`把「${l.name}」移到攻略库文件夹的 .trash 里？`)) send({ type: "library", action: "remove", id: l.id });
            }}>删除</button>
          </>}
          {extra?.(l)}
        </div>}
    </li>)}</ul>
    <form class="actions" onSubmit={(e) => { e.preventDefault(); create(); }}>
      <input aria-label="新库的名字" placeholder="新库的名字" value={name} maxLength={40} onInput={(e) => setName(e.currentTarget.value)} />
      <button type="submit" disabled={!connected || !name.trim()}>新建</button>
    </form>
    {footer}
  </section>;
}

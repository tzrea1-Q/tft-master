// The strategy libraries (issue 28, S33): browsing any of them on the lineup
// page, taking built-in lineups into one's own, and managing them in settings.
// Changes go to the desktop app, which writes the files and sends the catalog again.

import { useState } from "preact/hooks";
import { GRADES, type Catalog, type CatalogUnit, type ClientMessage, type GuideView, type LibraryListing, type ManualAction } from "@tft-master/core";
import { lineupName } from "./format.ts";
import { Fold, Grade, Guide } from "./guide.tsx";
import { ImportPanel } from "./import.tsx";

const ORIGIN = (o: NonNullable<GuideView["origin"]>) =>
  o.mode === "ref" ? "引用自带库" : o.outdated ? "复制自带库 · 自带库有更新" : "复制自带库";

/** Every lineup of a library, best first; the one in use unless another is picked. */
export function LibraryBrowser({ catalog, byId, locked, disabled, editable, act, send }: {
  catalog: Catalog;
  byId: ReadonlyMap<string, CatalogUnit>;
  locked: string | null;
  disabled: boolean;
  /** The desktop window: the libraries can be changed. */
  editable: boolean;
  act: (action: ManualAction) => void;
  send: (message: ClientMessage) => void;
}) {
  const active = catalog.libraries.find((l) => l.active) ?? null;
  const [picked, pick] = useState<string | null>(null);
  const shown: LibraryListing | null = catalog.libraries.find((l) => l.id === picked) ?? active;
  const own = catalog.libraries.filter((l) => l.kind === "custom");
  const [target, setTarget] = useState<string | null>(null);
  const into = own.find((l) => l.id === target) ?? (active?.kind === "custom" ? active : own[0]) ?? null;
  const builtin = catalog.libraries.find((l) => l.kind === "builtin");
  // Without the listing (an older app), the guides in use are all there is.
  const guides = shown?.guides ?? catalog.guides;
  if (!guides.length && !catalog.libraries.length) return null;
  const groups = [...GRADES, null].map((grade) => guides.filter((g) => g.grade === grade)).filter((g) => g.length);
  const change = (message: ClientMessage) => send(message);

  const tools = (guide: GuideView) => {
    if (!editable || !shown) return null;
    if (shown.kind === "builtin") {
      if (!into) return <p class="muted">在「设置」里新建一个自己的库，就能把这套加进去。</p>;
      const there = into.guides.some((g) => g.id === guide.id);
      return <div class="actions">
        {there ? <span class="muted">已在「{into.name}」里</span> : <>
          <button disabled={disabled} onClick={() => change({ type: "library", action: "add", id: into.id, lineupId: guide.id, mode: "ref" })}>引用到「{into.name}」</button>
          <button disabled={disabled} onClick={() => change({ type: "library", action: "add", id: into.id, lineupId: guide.id, mode: "copy" })}>复制到「{into.name}」</button>
        </>}
      </div>;
    }
    const original = guide.origin && builtin?.guides.find((g) => g.id === guide.id);
    return <>
      <div class="actions">
        {guide.origin?.mode === "ref" && <button disabled={disabled}
          onClick={() => change({ type: "library", action: "copy", id: shown.id, lineupId: guide.id })}>转成复制（自己改）</button>}
        {guide.origin?.outdated && <button disabled={disabled}
          onClick={() => change({ type: "library", action: "update", id: shown.id, lineupId: guide.id })}>换成自带库的新版本</button>}
        <button disabled={disabled} onClick={() => change({ type: "library", action: "drop", id: shown.id, lineupId: guide.id })}>移出这个库</button>
      </div>
      {guide.origin?.outdated && original && <Fold summary="对照自带库的新版本">
        {() => <Guide guide={original} fielded={null} catalog={catalog} byId={byId} />}
      </Fold>}
    </>;
  };

  const entry = (guide: GuideView) => {
    const { short, detail } = lineupName(guide.name);
    const usable = shown?.active ?? true;
    return <li key={guide.id}><Fold className="entry" summary={<><Grade grade={guide.grade} /><b>{short}</b>
      <span class="muted">{[guide.tempo, guide.difficulty, guide.needsAugment.length && "要专属海克斯", guide.stale && "待复核", guide.origin && ORIGIN(guide.origin)].filter(Boolean).join(" · ")}</span></>}>
      {() => <>
        {detail && <p class="muted">{detail}</p>}
        {usable && <button class="lock" aria-pressed={locked === guide.id} aria-label={`锁定${short}`} disabled={disabled}
          onClick={() => act({ kind: "lockLineup", lineupId: locked === guide.id ? null : guide.id })}>{locked === guide.id ? "已锁定" : "锁定这套"}</button>}
        {tools(guide)}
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
    {shown && !shown.active && <div class="actions">
      <span class="muted">没在用这个库</span>
      {editable && <button disabled={disabled || !shown.guides.length} onClick={() => change({ type: "library", action: "activate", id: shown.id })}>用这个库</button>}
    </div>}
    {editable && shown && <ImportPanel catalog={catalog} own={own} into={shown.kind === "custom" ? shown : into} disabled={disabled} send={send} />}
    {editable && shown?.kind === "builtin" && own.length > 1 && <label class="muted">加到
      <select aria-label="加到哪个库" value={into?.id} onChange={(e) => setTarget(e.currentTarget.value)}>
        {own.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
      </select></label>}
    {!guides.length && <p class="muted">这个库还是空的。在「自带攻略库」里把阵容引用或复制进来。</p>}
    <ul class="library">{groups.flatMap((g) => g.map(entry))}</ul>
  </section>;
}

/** Settings: the libraries, which one is in use, a new one, renaming and putting one aside. */
export function LibraryManager({ libraries, connected, send }: {
  libraries: readonly LibraryListing[];
  connected: boolean;
  send: (message: ClientMessage) => void;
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
        </div>}
    </li>)}</ul>
    <form class="actions" onSubmit={(e) => { e.preventDefault(); create(); }}>
      <input aria-label="新库的名字" placeholder="新库的名字" value={name} maxLength={40} onInput={(e) => setName(e.currentTarget.value)} />
      <button type="submit" disabled={!connected || !name.trim()}>新建</button>
    </form>
  </section>;
}

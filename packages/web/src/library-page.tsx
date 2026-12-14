// The library page (issue 30, S41): the libraries, their lineups to find, copy,
// move and edit, and importing. Changes go to the desktop app, which writes the
// files, sends the catalog again and says how each went; the phone only looks.

import { useEffect, useState } from "preact/hooks";
import { GRADES, type Catalog, type CatalogUnit, type ClientMessage, type GuideView, type LibraryListing, type ManualAction } from "@tft-master/core";
import type { LibraryReply } from "./app.tsx";
import { GuideEditor } from "./editor.tsx";
import { lineupName } from "./format.ts";
import { Fold, Grade, Guide } from "./guide.tsx";
import { ImportPanel } from "./import.tsx";
import { LibraryManager } from "./libraries.tsx";

const ORIGINS = { ref: "引用自带库", copy: "复制自带库", own: "自己的" } as const;
type Origin = keyof typeof ORIGINS;
const originOf = (g: GuideView): Origin => g.origin?.mode ?? "own";

type Editing = { library: string; lineupId: string | null; guide: Record<string, unknown> | null };

export function LibraryPage({ catalog, byId, editable, connected, locked, act, send, reply }: {
  catalog: Catalog | undefined;
  byId: ReadonlyMap<string, CatalogUnit>;
  /** The desktop window: the libraries can be changed. */
  editable: boolean;
  connected: boolean;
  locked: string | null;
  act: (action: ManualAction) => void;
  send: (message: ClientMessage) => void;
  reply: LibraryReply | null;
}) {
  const libraries = catalog?.libraries ?? [];
  const own = libraries.filter((l) => l.kind === "custom");
  const [picked, pick] = useState<string | null>(null);
  const shown: LibraryListing | null = libraries.find((l) => l.id === picked) ?? libraries.find((l) => l.active) ?? libraries[0] ?? null;
  const [editing, setEditing] = useState<Editing | null>(null);
  const [waiting, setWaiting] = useState<string | null>(null);
  const [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null);

  // The desktop app's answer to what this page asked.
  useEffect(() => {
    if (!reply) return;
    const m = reply.message;
    if (m.type === "libraryGuide") {
      setEditing((e) => (e && e.lineupId === m.lineupId && !e.guide ? { ...e, guide: m.guide } : e));
      return;
    }
    if (m.action !== waiting) return;
    setWaiting(null);
    if (!m.ok) {
      setSaid({ ok: false, text: m.error ?? "没有改成" });
      return;
    }
    if (m.action === "put") setEditing(null);
    setSaid({ ok: true, text: DONE[m.action] ?? "改好了" });
  }, [reply?.seq]);

  const change = (message: Extract<ClientMessage, { type: "library" }>) => {
    setWaiting(message.action);
    setSaid(null);
    send(message);
  };
  const edit = (library: string, lineupId: string | null) => {
    setSaid(null);
    setEditing({ library, lineupId, guide: lineupId ? null : { name: "", units: [] } });
    if (lineupId) send({ type: "library", action: "get", id: library, lineupId });
  };

  if (!catalog) return <section class="block"><p class="muted">游戏数据还没加载。</p></section>;

  if (editing && editable) {
    const into = libraries.find((l) => l.id === editing.library);
    if (!editing.guide) return <section class="block"><p class="muted">正在读这套阵容…</p></section>;
    return <GuideEditor key={editing.lineupId ?? "new"} guide={editing.guide} library={into?.name ?? ""} catalog={catalog} byId={byId}
      others={into?.guides.filter((g) => g.id !== editing.lineupId).map((g) => ({ id: g.id, name: g.name })) ?? []}
      busy={waiting === "put"} error={said && !said.ok ? said.text : null}
      onSave={(guide) => change({ type: "library", action: "put", id: editing.library, guide })}
      onCancel={(changed) => {
        if (!changed || window.confirm("改的还没存，不要了？")) setEditing(null);
      }} />;
  }

  return <>
    {said && <p class={said.ok ? "done" : "error"} role="status">{said.text}</p>}
    {editable && <LibraryManager libraries={libraries} connected={connected} send={send} extra={(l) => <>
      <button disabled={!connected} onClick={() => change({ type: "library", action: "export", id: l.id })}>导出</button>
    </>} footer={<div class="actions">
      <button disabled={!connected} onClick={() => change({ type: "library", action: "importFile" })}>从文件导入一个库</button>
      <button disabled={!connected} onClick={() => send({ type: "guides", action: "open" })}>打开攻略库文件夹</button>
      <button disabled={!connected} onClick={() => send({ type: "guides", action: "reload" })}>重新读取</button>
    </div>} />}
    {editable && <section class="block" aria-label="导入攻略">
      <header><h2>导入</h2></header>
      <ImportPanel catalog={catalog} byId={byId} own={own} into={shown?.kind === "custom" ? shown : own.find((l) => l.active) ?? own[0] ?? null} disabled={!connected} send={send} />
    </section>}
    {shown && <Lineups key={shown.id} library={shown} libraries={libraries} catalog={catalog} byId={byId} editable={editable} connected={connected}
      locked={locked} act={act} pick={pick} edit={edit} change={change} />}
  </>;
}

const DONE: Record<string, string> = {
  put: "存好了", duplicate: "复制了一份", transfer: "改好了", drop: "移出了", add: "加进去了", copy: "转成了复制", update: "换成了新版本",
  export: "导出了", importFile: "导入了", create: "建好了", rename: "改好了名字", remove: "删除了", activate: "换好了",
};

function Lineups({ library, libraries, catalog, byId, editable, connected, locked, act, pick, edit, change }: {
  library: LibraryListing;
  libraries: readonly LibraryListing[];
  catalog: Catalog;
  byId: ReadonlyMap<string, CatalogUnit>;
  editable: boolean;
  connected: boolean;
  locked: string | null;
  act: (action: ManualAction) => void;
  pick: (id: string) => void;
  edit: (library: string, lineupId: string | null) => void;
  change: (message: Extract<ClientMessage, { type: "library" }>) => void;
}) {
  const [query, setQuery] = useState("");
  const [grade, setGrade] = useState("");
  const [tempo, setTempo] = useState("");
  const [origin, setOrigin] = useState("");
  const own = libraries.filter((l) => l.kind === "custom");
  const others = own.filter((l) => l.id !== library.id);
  const [target, setTarget] = useState<string | null>(null);
  const into = others.find((l) => l.id === target) ?? others[0] ?? null;
  const q = query.trim().toLowerCase();
  const matches = (g: GuideView) => !q || g.name.toLowerCase().includes(q) || g.late.some((u) => {
    const unit = byId.get(u.unitId);
    return !!unit && (unit.name.includes(query.trim()) || unit.initials.startsWith(q) || unit.pinyin.startsWith(q));
  });
  const tempos = [...new Set(library.guides.map((g) => g.tempo).filter(Boolean))];
  const shown = library.guides.filter((g) => matches(g) && (!grade || (g.grade ?? "-") === grade) && (!tempo || g.tempo === tempo)
    && (!origin || originOf(g) === origin));
  const custom = library.kind === "custom";
  const original = (g: GuideView) => (g.origin?.outdated ? libraries.find((l) => l.kind === "builtin")?.guides.find((x) => x.id === g.id) : undefined);

  const tools = (g: GuideView) => {
    if (!editable) return null;
    if (!custom) {
      const there = (l: LibraryListing) => l.guides.some((x) => x.id === g.id);
      const to = own.find((l) => l.id === target) ?? own.find((l) => l.active) ?? own[0];
      if (!to) return <p class="muted">先新建一个自己的库，就能把这套加进去。</p>;
      return <div class="actions">{there(to) ? <span class="muted">已在「{to.name}」里</span> : <>
        <button disabled={!connected} onClick={() => change({ type: "library", action: "add", id: to.id, lineupId: g.id, mode: "ref" })}>引用到「{to.name}」</button>
        <button disabled={!connected} onClick={() => change({ type: "library", action: "add", id: to.id, lineupId: g.id, mode: "copy" })}>复制到「{to.name}」</button>
      </>}</div>;
    }
    return <div class="actions">
      <button class="primary" disabled={!connected} onClick={() => edit(library.id, g.id)}>编辑</button>
      <button disabled={!connected} onClick={() => change({ type: "library", action: "duplicate", id: library.id, lineupId: g.id })}>复制一份</button>
      {g.origin?.mode === "ref" && <button disabled={!connected} onClick={() => change({ type: "library", action: "copy", id: library.id, lineupId: g.id })}>转成复制</button>}
      {g.origin?.outdated && <button disabled={!connected} onClick={() => change({ type: "library", action: "update", id: library.id, lineupId: g.id })}>换成自带库的新版本</button>}
      {into && <>
        <button disabled={!connected} onClick={() => change({ type: "library", action: "transfer", id: library.id, lineupId: g.id, to: into.id, mode: "copy" })}>复制到「{into.name}」</button>
        <button disabled={!connected} onClick={() => change({ type: "library", action: "transfer", id: library.id, lineupId: g.id, to: into.id, mode: "move" })}>移到「{into.name}」</button>
      </>}
      <button disabled={!connected} onClick={() => {
        if (window.confirm(`把「${lineupName(g.name).short}」移出「${library.name}」？`)) change({ type: "library", action: "drop", id: library.id, lineupId: g.id });
      }}>删除</button>
      {original(g) && <Fold summary="对照自带库的新版本">{() => <Guide guide={original(g)!} fielded={null} catalog={catalog} byId={byId} />}</Fold>}
    </div>;
  };

  return <section class="block" aria-label="阵容列表">
    <header>
      <h2>{libraries.length > 1
        ? <select aria-label="看哪个攻略库" value={library.id} onChange={(e) => pick(e.currentTarget.value)}>
          {libraries.map((l) => <option key={l.id} value={l.id}>{l.name}{l.active ? "（在用）" : ""}</option>)}
        </select> : library.name}</h2>
      <span class="muted">{shown.length === library.guides.length ? `${library.guides.length} 套` : `${shown.length} / ${library.guides.length} 套`}</span>
    </header>
    <div class="filters">
      <input type="search" aria-label="按名字或弈子找" placeholder="按名字或弈子找" value={query} onInput={(e) => setQuery(e.currentTarget.value)} />
      <select aria-label="评级" value={grade} onChange={(e) => setGrade(e.currentTarget.value)}>
        <option value="">全部评级</option>{[...GRADES, "-"].map((x) => <option key={x} value={x}>{x === "-" ? "没评级" : x}</option>)}
      </select>
      <select aria-label="节奏" value={tempo} onChange={(e) => setTempo(e.currentTarget.value)}>
        <option value="">全部节奏</option>{tempos.map((x) => <option key={x}>{x}</option>)}
      </select>
      {custom && <select aria-label="来源" value={origin} onChange={(e) => setOrigin(e.currentTarget.value)}>
        <option value="">全部来源</option>{(Object.keys(ORIGINS) as Origin[]).map((x) => <option key={x} value={x}>{ORIGINS[x]}</option>)}
      </select>}
    </div>
    {editable && <div class="actions">
      {custom && <button class="primary" disabled={!connected} onClick={() => edit(library.id, null)}>新建阵容</button>}
      {custom && others.length > 1 && <label class="muted">复制或移到
        <select aria-label="复制或移到哪个库" value={into?.id} onChange={(e) => setTarget(e.currentTarget.value)}>
          {others.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
        </select></label>}
      {!custom && own.length > 1 && <label class="muted">加到
        <select aria-label="加到哪个库" value={target ?? own.find((l) => l.active)?.id ?? own[0]?.id} onChange={(e) => setTarget(e.currentTarget.value)}>
          {own.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
        </select></label>}
    </div>}
    {!library.guides.length && <p class="muted">这个库还是空的：新建一套，导入攻略，或者在「自带攻略库」里把阵容引用、复制进来。</p>}
    <ul class="library">{shown.map((g) => {
      const { short, detail } = lineupName(g.name);
      return <li key={g.id}><Fold className="entry" summary={<><Grade grade={g.grade} /><b>{short}</b>
        <span class="muted">{[g.tempo, g.difficulty, custom && ORIGINS[originOf(g)], g.origin?.outdated && "自带库有更新", g.stale && "待复核"].filter(Boolean).join(" · ")}</span></>}>
        {() => <>
          {detail && <p class="muted">{detail}</p>}
          {library.active && <button class="lock" aria-pressed={locked === g.id} disabled={!connected}
            onClick={() => act({ kind: "lockLineup", lineupId: locked === g.id ? null : g.id })}>{locked === g.id ? "已锁定" : "锁定这套"}</button>}
          {tools(g)}
          <Guide guide={g} fielded={null} catalog={catalog} byId={byId} />
        </>}
      </Fold></li>;
    })}</ul>
  </section>;
}


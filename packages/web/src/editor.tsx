// Editing one lineup of the user's library (issue 30, S41): every part of the
// guide skeleton the page knows, on the guide JSON the desktop app sends. Units,
// items and augments may be written by name (an import's draft) or by id; what
// is added here is written by id. Parts not edited are sent back as they were.

import { useState } from "preact/hooks";
import type { Catalog, CatalogUnit } from "@tft-master/core";
import { search } from "./search.ts";
import { ItemIcon, Portrait, unitName } from "./unit.tsx";

type Json = Record<string, unknown>;

interface UnitEntry {
  unit: string;
  star?: number;
  items?: string[];
  carry?: boolean;
  flex?: boolean;
  at?: [number, number];
}

interface GearEntry {
  unit: string;
  sets?: string[][];
  artifacts?: string[];
  radiants?: string[];
  emblems?: string[];
}

export const TEMPOS: Record<string, string> = { reroll5: "低费追三星", reroll6: "6 级追三星", reroll7: "7 级追三星", fast8: "速升 8 级", fast9: "速升 9 级" };
const GRADES = ["S", "A", "B", "C", "D"];
export const NOTES: [string, string][] = [
  ["core", "核心思路"], ["opening", "开局留牌"], ["early", "前期运营"], ["augments", "海克斯"], ["carousel", "选秀"], ["middle", "中期准备和解锁"],
  ["rolling", "大搜"], ["stabilize", "稳血或升 9"], ["endgame", "收尾补强"], ["items", "装备"], ["positioning", "站位"], ["matchups", "克制"],
];
const MAX_UNITS = 12;
const MAX_ITEMS = 3;
const SHOWN = 8;

/** Which part of the skeleton each change is to, so that it is marked as checked by a person. */
type Part = "identity" | "board" | "tempo" | "gear" | "augments" | "notes" | "attachments" | "strength";

interface Names {
  catalog: Catalog;
  byId: ReadonlyMap<string, CatalogUnit>;
}

/** The catalog's id for a unit, item or augment written by id or by name. */
function resolver(catalog: Catalog) {
  const units = new Map(catalog.units.flatMap((u) => [[u.id, u.id], [u.name, u.id]] as const));
  const items = new Map(catalog.items.flatMap((i) => [[i.id, i.id], [i.name, i.id]] as const));
  const augments = new Map(Object.entries(catalog.augments).flatMap(([id, a]) => [[id, id], [a.name, id]] as const));
  return { unit: (v: string) => units.get(v) ?? v, item: (v: string) => items.get(v) ?? v, augment: (v: string) => augments.get(v) ?? v };
}

/** Search as you type; tapping one adds it. */
function Picker<T>({ label, find, show, onPick, disabled }: {
  label: string; find: (query: string) => T[]; show: (x: T) => preact.ComponentChildren; onPick: (x: T) => void; disabled?: boolean;
}) {
  const [query, setQuery] = useState("");
  const found = query.trim() ? find(query).slice(0, SHOWN) : [];
  return <div class="picker">
    <input type="search" aria-label={label} placeholder={label} value={query} disabled={disabled} onInput={(e) => setQuery(e.currentTarget.value)} />
    {found.length > 0 && <ul class="found">{found.map((x, i) => <li key={i}>
      <button type="button" onClick={() => { onPick(x); setQuery(""); }}>{show(x)}</button>
    </li>)}</ul>}
  </div>;
}

function ItemList({ ids, label, catalog, onChange, max }: { ids: readonly string[]; label: string; onChange: (ids: string[]) => void; max?: number } & Pick<Names, "catalog">) {
  const id = resolver(catalog).item;
  const items = new Map(catalog.items.map((i) => [i.id, i]));
  const find = (q: string) => catalog.items.filter((i) => i.name.includes(q.trim()));
  return <div class="chips" aria-label={label}>
    {ids.map((v, i) => <span key={`${v}-${i}`} class="chip">
      <ItemIcon id={id(v)} item={items.get(id(v))} />{items.get(id(v))?.name ?? v}
      <button type="button" class="x" aria-label={`去掉${items.get(id(v))?.name ?? v}`} onClick={() => onChange(ids.filter((_, k) => k !== i))}>×</button>
    </span>)}
    {(max === undefined || ids.length < max) && <Picker label={`加装备（${label}）`} find={find} show={(x) => <><ItemIcon id={x.id} item={x} />{x.name}</>}
      onPick={(x) => onChange([...ids, x.id])} />}
  </div>;
}

function AugmentList({ ids, label, catalog, onChange }: { ids: readonly string[]; label: string; onChange: (ids: string[]) => void } & Pick<Names, "catalog">) {
  const id = resolver(catalog).augment;
  const name = (v: string) => catalog.augments[id(v)]?.name ?? v;
  const find = (q: string) => {
    const s = q.trim().toLowerCase();
    const seen = new Set<string>();
    return Object.entries(catalog.augments)
      .filter(([, a]) => (a.name.includes(q.trim()) || a.initials.startsWith(s) || a.pinyin.startsWith(s)) && !seen.has(a.name) && seen.add(a.name))
      .map(([key, a]) => ({ id: key, name: a.name }));
  };
  return <div class="chips" aria-label={label}>
    {ids.map((v, i) => <span key={`${v}-${i}`} class="chip">{name(v)}
      <button type="button" class="x" aria-label={`去掉${name(v)}`} onClick={() => onChange(ids.filter((_, k) => k !== i))}>×</button>
    </span>)}
    <Picker label={`加海克斯（${label}）`} find={find} show={(x) => x.name} onPick={(x) => onChange([...ids, x.id])} />
  </div>;
}

const ROWS = [1, 2, 3, 4];
const COLUMNS = [1, 2, 3, 4, 5, 6, 7];
const place = (row: number, col: number) => ({ gridRow: row, gridColumn: `${2 * col - 1 + Number(row % 2 === 0)} / span 2` });

/** The built board: the units, each with its star, items and place; a place is set by picking the unit, then the cell. */
function BoardEditor({ units, onChange, catalog, byId }: { units: UnitEntry[]; onChange: (units: UnitEntry[]) => void } & Names) {
  const [selected, select] = useState<number | null>(null);
  const id = resolver(catalog).unit;
  const name = (v: string) => unitName(id(v), byId.get(id(v)));
  type Patch = { [K in keyof UnitEntry]?: UnitEntry[K] | undefined };
  const set = (i: number, patch: Patch | null) => {
    const next = patch === null ? units.filter((_, k) => k !== i) : units.map((u, k) => {
      if (k !== i) return u;
      const changed = { ...u, ...patch };
      for (const key of Object.keys(patch) as (keyof UnitEntry)[]) if (patch[key] === undefined) delete changed[key];
      return changed as UnitEntry;
    });
    if (patch === null) select(null);
    onChange(next);
  };
  const cell = (row: number, col: number) => {
    const at = units.findIndex((u) => u.at?.[0] === row && u.at[1] === col);
    if (selected === null) {
      if (at >= 0) select(at);
      return;
    }
    // The unit there takes the selected one's place, if it had one.
    const moved = units.map((u, k) => {
      if (k === selected) return { ...u, at: [row, col] as [number, number] };
      if (k === at) {
        const from = units[selected]!.at;
        const rest = { ...u };
        delete rest.at;
        return from ? { ...rest, at: from } : rest;
      }
      return u;
    });
    onChange(moved);
    select(null);
  };
  return <>
    <p class="muted">{selected === null ? "点一个弈子，再点棋盘上的格子放它；最上面是前排。" : `把${name(units[selected]!.unit)}放到哪一格？`}</p>
    <ul class="formation editing" aria-label="站位">
      {ROWS.flatMap((row) => COLUMNS.map((col) => {
        const at = units.findIndex((u) => u.at?.[0] === row && u.at[1] === col);
        const u = units[at];
        return <li key={`${row},${col}`} style={place(row, col)} class={at >= 0 && at === selected ? "selected" : u ? "" : "vacant"}>
          <button type="button" aria-label={u ? `${name(u.unit)}，第 ${row} 排第 ${col} 格` : `第 ${row} 排第 ${col} 格`} onClick={() => cell(row, col)}>
            {u && <Portrait id={id(u.unit)} unit={byId.get(id(u.unit))} />}
          </button>
        </li>;
      }))}
    </ul>
    <ul class="edit-units">{units.map((u, i) => <li key={`${u.unit}-${i}`} class={i === selected ? "selected" : undefined}>
      <button type="button" class="who" aria-pressed={i === selected} onClick={() => select(i === selected ? null : i)}>
        <Portrait id={id(u.unit)} unit={byId.get(id(u.unit))} /><b>{name(u.unit)}</b>
      </button>
      <div class="fields">
        <select aria-label={`${name(u.unit)}的星级`} value={String(u.star ?? 2)} onChange={(e) => set(i, { star: Number(e.currentTarget.value) })}>
          {[1, 2, 3].map((s) => <option key={s} value={String(s)}>{s} 星</option>)}
        </select>
        <label class="check"><input type="checkbox" checked={u.carry === true} onChange={(e) => set(i, { carry: e.currentTarget.checked || undefined })} />主 C</label>
        <label class="check"><input type="checkbox" checked={u.flex === true} onChange={(e) => set(i, { flex: e.currentTarget.checked || undefined })} />灵活位</label>
        {u.at ? <button type="button" onClick={() => set(i, { at: undefined })}>不放（第 {u.at[0]} 排第 {u.at[1]} 格）</button> : <span class="muted">没放</span>}
        <button type="button" class="x" aria-label={`去掉${name(u.unit)}`} onClick={() => set(i, null)}>×</button>
      </div>
      <ItemList ids={u.items ?? []} label={`${name(u.unit)}的装备`} catalog={catalog} max={MAX_ITEMS} onChange={(items) => set(i, { items: items.length ? items : undefined })} />
    </li>)}</ul>
    {units.length < MAX_UNITS && <Picker label="加弈子" find={(q) => search(catalog.units, q, new Set()).filter((x) => !units.some((u) => id(u.unit) === x.id))}
      show={(x) => <><Portrait id={x.id} unit={x} />{x.name}</>} onPick={(x) => onChange([...units, { unit: x.id, star: 2 }])} />}
  </>;
}

function GearEditor({ gear, units, onChange, catalog, byId }: { gear: GearEntry[]; units: UnitEntry[]; onChange: (gear: GearEntry[]) => void } & Names) {
  const id = resolver(catalog).unit;
  const name = (v: string) => unitName(id(v), byId.get(id(v)));
  const set = (i: number, patch: Partial<GearEntry> | null) =>
    onChange(patch === null ? gear.filter((_, k) => k !== i) : gear.map((g, k) => (k === i ? { ...g, ...patch } : g)));
  const without = units.filter((u) => !gear.some((g) => id(g.unit) === id(u.unit)));
  return <>
    {gear.map((g, i) => {
      const sets = g.sets?.length ? g.sets : [[]];
      return <section key={`${g.unit}-${i}`} class="gear-edit" aria-label={`${name(g.unit)}的装备方案`}>
        <header><Portrait id={id(g.unit)} unit={byId.get(id(g.unit))} /><b>{name(g.unit)}</b>
          <button type="button" class="x" aria-label={`去掉${name(g.unit)}的装备方案`} onClick={() => set(i, null)}>×</button></header>
        {sets.map((s, k) => <div key={k} class="row"><span class="muted">{k ? `备选 ${k}` : "首选"}</span>
          <ItemList ids={s} label={`${name(g.unit)}${k ? `的备选 ${k}` : "的首选"}`} catalog={catalog} max={MAX_ITEMS}
            onChange={(ids) => set(i, { sets: sets.map((x, j) => (j === k ? ids : x)).filter((x, j) => x.length || j === 0) })} />
        </div>)}
        <button type="button" onClick={() => set(i, { sets: [...sets, []] })}>加一套备选</button>
        {(["artifacts", "radiants", "emblems"] as const).map((key) => <div key={key} class="row">
          <span class="muted">{{ artifacts: "神器", radiants: "光明", emblems: "转职" }[key]}</span>
          <ItemList ids={g[key] ?? []} label={`${name(g.unit)}的${{ artifacts: "神器", radiants: "光明装", emblems: "转职" }[key]}`} catalog={catalog}
            onChange={(ids) => set(i, { [key]: ids })} />
        </div>)}
      </section>;
    })}
    {without.length > 0 && <label>给谁写装备方案<select value="" onChange={(e) => {
      if (e.currentTarget.value) onChange([...gear, { unit: e.currentTarget.value, sets: [[]] }]);
    }}><option value="">选弈子</option>{without.map((u) => <option key={u.unit} value={id(u.unit)}>{name(u.unit)}</option>)}</select></label>}
  </>;
}

const list = <T,>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);
const object = (v: unknown): Json => (v && typeof v === "object" && !Array.isArray(v) ? (v as Json) : {});

export function GuideEditor({ guide, library, catalog, byId, busy, error, onSave, onCancel }: {
  guide: Json;
  /** The library it is saved into, by name. */
  library: string;
  busy: boolean;
  error: string | null;
  onSave: (guide: Json) => void;
  onCancel: (changed: boolean) => void;
} & Names) {
  const [draft, setDraft] = useState<Json>(guide);
  const [touched, setTouched] = useState<ReadonlySet<Part>>(new Set());
  const set = (part: Part, patch: Json) => {
    setDraft((d) => {
      const next = { ...d, ...patch };
      for (const [k, v] of Object.entries(patch)) if (v === undefined || v === "") delete next[k];
      return next;
    });
    setTouched((t) => new Set([...t, part]));
  };
  const units = list<UnitEntry>(draft.units);
  const gear = list<GearEntry>(draft.gear);
  const augments = object(draft.augments);
  const notes = object(draft.notes) as Record<string, string>;
  const codes = object(draft.codes) as { early?: string; late?: string };
  const name = typeof draft.name === "string" ? draft.name : "";
  const save = () => {
    // What a person changed is theirs: it says so, and still says where the rest came from.
    const provenance = { ...object(draft.provenance) };
    for (const part of touched) provenance[part] = { ...object(provenance[part]), confidence: "confirmed" };
    onSave({ ...draft, ...(touched.size && { provenance }), name: name.trim() });
  };
  /** What has something in it, or nothing at all. */
  const someOf = (o: Json) => {
    const kept = Object.fromEntries(Object.entries(o).filter(([, v]) => (Array.isArray(v) ? v.length : v)));
    return Object.keys(kept).length ? kept : undefined;
  };
  return <article class="editor" aria-label={`编辑${name || "新阵容"}`}>
    <header class="editor-bar">
      <button type="button" onClick={() => onCancel(touched.size > 0)}>返回</button>
      <b>{name || "新阵容"}</b><span class="muted">存到「{library}」</span>
      <button type="button" class="primary" disabled={busy || !name.trim() || !units.length} onClick={save}>{busy ? "正在保存…" : "保存"}</button>
    </header>
    {error && <p class="error" role="alert">{error}</p>}

    <section class="block" aria-label="基本信息"><h3>基本信息</h3>
      <label>名字<input value={name} maxLength={60} onInput={(e) => set("identity", { name: e.currentTarget.value })} /></label>
      <div class="fields">
        <label>评级<select value={String(draft.quality ?? "")} onChange={(e) => set("strength", { quality: e.currentTarget.value || undefined })}>
          <option value="">没写</option>{GRADES.map((g) => <option key={g}>{g}</option>)}
        </select></label>
        <label>节奏<select value={String(draft.tempo ?? "")} onChange={(e) => set("tempo", { tempo: e.currentTarget.value || undefined })}>
          <option value="">按主 C 推断</option>{Object.entries(TEMPOS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select></label>
        <label>难度<input value={String(draft.difficulty ?? "")} maxLength={20} onInput={(e) => set("strength", { difficulty: e.currentTarget.value })} /></label>
        <label>作者<input value={String(draft.author ?? "")} maxLength={40} onInput={(e) => set("identity", { author: e.currentTarget.value })} /></label>
      </div>
    </section>

    <section class="block" aria-label="成型"><h3>成型</h3>
      <BoardEditor units={units} catalog={catalog} byId={byId} onChange={(u) => set("board", { units: u })} />
    </section>

    <section class="block" aria-label="装备方案"><h3>装备方案</h3>
      <GearEditor gear={gear} units={units} catalog={catalog} byId={byId} onChange={(g) => set("gear", { gear: g.length ? g : undefined })} />
    </section>

    <section class="block" aria-label="海克斯"><h3>海克斯</h3>
      <div class="row"><span class="muted">必须有</span><AugmentList ids={list<string>(draft.needsAugment)} label="必须有" catalog={catalog}
        onChange={(ids) => set("augments", { needsAugment: ids.length ? ids : undefined })} /></div>
      {(["recommended", "alternatives", "avoid"] as const).map((key) => <div key={key} class="row">
        <span class="muted">{{ recommended: "首选", alternatives: "备选", avoid: "避开" }[key]}</span>
        <AugmentList ids={list<string>(augments[key])} label={{ recommended: "首选", alternatives: "备选", avoid: "避开" }[key]} catalog={catalog}
          onChange={(ids) => set("augments", { augments: someOf({ ...augments, [key]: ids }) })} />
      </div>)}
    </section>

    <section class="block" aria-label="打法"><h3>打法</h3>
      {NOTES.map(([key, title]) => <label key={key}>{title}
        <textarea rows={Math.min(8, Math.ceil((notes[key]?.length ?? 0) / 24) + 2)} value={notes[key] ?? ""}
          onInput={(e) => set("notes", { notes: someOf({ ...notes, [key]: e.currentTarget.value }) })} /></label>)}
    </section>

    <section class="block" aria-label="阵容码"><h3>阵容码</h3>
      {(["late", "early"] as const).map((key) => <label key={key}>{key === "late" ? "后期" : "前期"}
        <input value={codes[key] ?? ""} maxLength={200} onInput={(e) => set("attachments", { codes: someOf({ ...codes, [key]: e.currentTarget.value.trim() }) })} /></label>)}
    </section>
  </article>;
}

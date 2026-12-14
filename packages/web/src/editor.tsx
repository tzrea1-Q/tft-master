// Editing one lineup of the user's library (issue 30, S41, S42): every part of
// the guide skeleton, on the guide JSON the desktop app sends; an import's draft
// is checked with the same editor. Units, items and augments may be written by
// name (an import's draft) or by id; what is added here is written by id. Parts
// not edited are sent back as they were.

import type { ComponentChildren } from "preact";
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

/** A unit of the early board: by name alone, or placed (the board it opens with). */
type BoardEntry = string | UnitEntry;

interface LevelEntry {
  round: string;
  level: number;
}

interface ExitWhen {
  kind: "short" | "contested" | "noAugment" | "health" | "got";
  by?: string;
  units?: string[];
  copies?: number;
  star?: number;
  rivals?: number;
  below?: number;
  items?: string[];
  augments?: string[];
}

interface ExitEntry {
  when: ExitWhen;
  to?: string;
  tempo?: string;
  stabilize?: boolean;
  text?: string;
}

/** Some fields, where undefined takes one away. */
type Loose<T> = { [K in keyof T]?: T[K] | undefined };

interface Doubt {
  unit?: string;
  text: string;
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

const ROUNDS = [2, 3, 4, 5, 6].flatMap((stage) => [1, 2, 3, 4, 5, 6, 7].map((n) => `${stage}-${n}`));
const LEVELS = [3, 4, 5, 6, 7, 8, 9, 10];
const ITEM_KINDS: [string, string][] = [["ad", "物理"], ["ap", "法系"]];
const AUGMENT_KINDS: [string, string][] = [["economy", "经济"], ["artifact", "神器"], ["emblem", "转职"], ["hero", "专属"]];
const WHEN: Record<ExitWhen["kind"], string> = {
  short: "到某回合还没凑齐", contested: "有人和我抢", noAugment: "没拿到必须的海克斯", health: "血量低", got: "拿到了某件装备或海克斯",
};

/** Which part of the skeleton each change is to, so that it is marked as checked by a person. */
type Part = "identity" | "board" | "tempo" | "path" | "opening" | "gear" | "augments" | "exits" | "notes" | "attachments" | "strength";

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

function UnitList({ ids, label, catalog, byId, onChange }: { ids: readonly string[]; label: string; onChange: (ids: string[]) => void } & Names) {
  const id = resolver(catalog).unit;
  const name = (v: string) => unitName(id(v), byId.get(id(v)));
  return <div class="chips" aria-label={label}>
    {ids.map((v, i) => <span key={`${v}-${i}`} class="chip"><Portrait id={id(v)} unit={byId.get(id(v))} />{name(v)}
      <button type="button" class="x" aria-label={`去掉${name(v)}`} onClick={() => onChange(ids.filter((_, k) => k !== i))}>×</button>
    </span>)}
    <Picker label={`加弈子（${label}）`} find={(q) => search(catalog.units, q, new Set()).filter((x) => !ids.some((v) => id(v) === x.id))}
      show={(x) => <><Portrait id={x.id} unit={x} />{x.name}</>} onPick={(x) => onChange([...ids, x.id])} />
  </div>;
}

/** Traits by name: the page knows them only from the units. */
function TraitList({ names, label, catalog, onChange }: { names: readonly string[]; label: string; onChange: (names: string[]) => void } & Pick<Names, "catalog">) {
  const traits = [...new Set(catalog.units.flatMap((u) => u.traits))];
  return <div class="chips" aria-label={label}>
    {names.map((v, i) => <span key={`${v}-${i}`} class="chip">{v}
      <button type="button" class="x" aria-label={`去掉${v}`} onClick={() => onChange(names.filter((_, k) => k !== i))}>×</button>
    </span>)}
    <Picker label={`加羁绊（${label}）`} find={(q) => traits.filter((t) => t.includes(q.trim()) && !names.includes(t))} show={(t) => t}
      onPick={(t) => onChange([...names, t])} />
  </div>;
}

/** A choice of a few numbers, or none. */
function NumberChoice({ label, value, options, none, onChange }: {
  label: string; value: number | undefined; options: readonly number[]; none?: string; onChange: (value: number | undefined) => void;
}) {
  return <label>{label}<select value={value === undefined ? "" : String(value)} onChange={(e) => onChange(e.currentTarget.value ? Number(e.currentTarget.value) : undefined)}>
    {none !== undefined && <option value="">{none}</option>}
    {options.map((n) => <option key={n} value={String(n)}>{n}</option>)}
  </select></label>;
}

const ROWS = [1, 2, 3, 4];
const COLUMNS = [1, 2, 3, 4, 5, 6, 7];
const place = (row: number, col: number) => ({ gridRow: row, gridColumn: `${2 * col - 1 + Number(row % 2 === 0)} / span 2` });

/** The built board: the units, each with its star, items and place; a place is set by picking the unit, then the cell. */
function BoardEditor({ units, onChange, catalog, byId, label = "站位", simple = false, doubts = [] }: {
  units: UnitEntry[];
  onChange: (units: UnitEntry[]) => void;
  label?: string;
  /** Only where they stand and their stars: a board on the way, not the built one. */
  simple?: boolean;
  doubts?: readonly Doubt[];
} & Names) {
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
    <ul class="formation editing" aria-label={label}>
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
    <ul class="edit-units">{units.map((u, i) => {
      const own = doubts.filter((d) => d.unit !== undefined && id(d.unit) === id(u.unit));
      return <li key={`${u.unit}-${i}`} class={[i === selected && "selected", own.length && "doubtful"].filter(Boolean).join(" ") || undefined}>
      <button type="button" class="who" aria-pressed={i === selected} onClick={() => select(i === selected ? null : i)}>
        <Portrait id={id(u.unit)} unit={byId.get(id(u.unit))} /><b>{name(u.unit)}</b>
      </button>
      <div class="fields">
        <select aria-label={`${name(u.unit)}的星级`} value={String(u.star ?? 2)} onChange={(e) => set(i, { star: Number(e.currentTarget.value) })}>
          {[1, 2, 3].map((s) => <option key={s} value={String(s)}>{s} 星</option>)}
        </select>
        {!simple && <>
          <label class="check"><input type="checkbox" checked={u.carry === true} onChange={(e) => set(i, { carry: e.currentTarget.checked || undefined })} />主 C</label>
          <label class="check"><input type="checkbox" checked={u.flex === true} onChange={(e) => set(i, { flex: e.currentTarget.checked || undefined })} />灵活位</label>
        </>}
        {u.at ? <button type="button" onClick={() => set(i, { at: undefined })}>不放（第 {u.at[0]} 排第 {u.at[1]} 格）</button> : <span class="muted">没放</span>}
        <button type="button" class="x" aria-label={`去掉${name(u.unit)}`} onClick={() => set(i, null)}>×</button>
      </div>
      {!simple && <ItemList ids={u.items ?? []} label={`${name(u.unit)}的装备`} catalog={catalog} max={MAX_ITEMS} onChange={(items) => set(i, { items: items.length ? items : undefined })} />}
      {own.map((d) => <p key={d.text} class="doubt">{d.text}</p>)}
    </li>;
    })}</ul>
    {units.length < MAX_UNITS && <Picker label={simple ? `加弈子（${label}）` : "加弈子"} find={(q) => search(catalog.units, q, new Set()).filter((x) => !units.some((u) => id(u.unit) === x.id))}
      show={(x) => <><Portrait id={x.id} unit={x} />{x.name}</>} onPick={(x) => onChange([...units, simple ? { unit: x.id } : { unit: x.id, star: 2 }])} />}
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

/** Rounds to level up on, where they differ from the tempo's. */
function LevelsEditor({ levels, onChange }: { levels: LevelEntry[]; onChange: (levels: LevelEntry[]) => void }) {
  const set = (i: number, patch: Partial<LevelEntry> | null) =>
    onChange(patch === null ? levels.filter((_, k) => k !== i) : levels.map((l, k) => (k === i ? { ...l, ...patch } : l)));
  return <>
    {levels.map((l, i) => <div key={i} class="fields" aria-label={`第 ${i + 1} 个升级回合`}>
      <label>回合<select value={l.round} onChange={(e) => set(i, { round: e.currentTarget.value })}>
        {ROUNDS.map((r) => <option key={r}>{r}</option>)}</select></label>
      <NumberChoice label="升到几级" value={l.level} options={LEVELS} onChange={(level) => set(i, { level: level ?? l.level })} />
      <button type="button" class="x" aria-label={`去掉 ${l.round} 升 ${l.level} 级`} onClick={() => set(i, null)}>×</button>
    </div>)}
    <button type="button" onClick={() => onChange([...levels, { round: "4-1", level: 8 }])}>加一个升级回合</button>
  </>;
}

function ExitsEditor({ exits, others, onChange, catalog, byId }: {
  exits: ExitEntry[];
  /** The lineups of the same library it may go to. */
  others: readonly { id: string; name: string }[];
  onChange: (exits: ExitEntry[]) => void;
} & Names) {
  const set = (i: number, patch: Loose<ExitEntry>) => onChange(exits.map((x, k) => {
    if (k !== i) return x;
    const next: Record<string, unknown> = { ...x, ...patch };
    for (const [key, v] of Object.entries(patch)) if (v === undefined || v === "" || v === false) delete next[key];
    return next as unknown as ExitEntry;
  }));
  const when = (i: number, patch: Loose<ExitWhen>) => {
    const w: Record<string, unknown> = { ...exits[i]!.when, ...patch };
    for (const [key, v] of Object.entries(patch)) if (v === undefined || (Array.isArray(v) && !v.length)) delete w[key];
    set(i, { when: w as unknown as ExitWhen });
  };
  const fresh = (kind: ExitWhen["kind"]): ExitWhen => ({
    short: { kind, by: "4-1" }, contested: { kind, rivals: 1 }, noAugment: { kind }, health: { kind, below: 40 }, got: { kind },
  } as Record<ExitWhen["kind"], ExitWhen>)[kind];
  return <>
    {exits.map((x, i) => {
      const w = x.when;
      return <section key={i} class="gear-edit" aria-label={`第 ${i + 1} 条退路`}>
        <header><b>第 {i + 1} 条</b>
          <button type="button" class="x" aria-label={`去掉第 ${i + 1} 条退路`} onClick={() => onChange(exits.filter((_, k) => k !== i))}>×</button></header>
        <label>什么情况<select value={w.kind} onChange={(e) => set(i, { when: fresh(e.currentTarget.value as ExitWhen["kind"]) })}>
          {Object.entries(WHEN).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        {w.kind === "short" && <>
          <div class="fields">
            <label>到哪个回合<select value={w.by ?? "4-1"} onChange={(e) => when(i, { by: e.currentTarget.value })}>
              {ROUNDS.map((r) => <option key={r}>{r}</option>)}</select></label>
            <NumberChoice label="还差几张" value={w.copies} options={[1, 2, 3, 4, 5, 6, 7, 8, 9]} none="不按张数" onChange={(copies) => when(i, { copies })} />
            <NumberChoice label="不到几星" value={w.star} options={[2, 3]} none="不按星级" onChange={(star) => when(i, { star })} />
          </div>
          <div class="row"><span class="muted">谁（不写是主 C）</span>
            <UnitList ids={w.units ?? []} label={`第 ${i + 1} 条退路看谁`} catalog={catalog} byId={byId} onChange={(units) => when(i, { units })} /></div>
        </>}
        {w.kind === "contested" && <NumberChoice label="几家在玩" value={w.rivals ?? 1} options={[1, 2, 3]} onChange={(rivals) => when(i, { rivals: rivals ?? 1 })} />}
        {w.kind === "health" && <NumberChoice label="血量低于" value={w.below ?? 40} options={[10, 20, 30, 40, 50, 60, 70]} onChange={(below) => when(i, { below: below ?? 40 })} />}
        {w.kind === "got" && <>
          <div class="row"><span class="muted">装备</span><ItemList ids={w.items ?? []} label={`第 ${i + 1} 条退路的装备`} catalog={catalog} onChange={(items) => when(i, { items })} /></div>
          <div class="row"><span class="muted">海克斯</span><AugmentList ids={w.augments ?? []} label={`第 ${i + 1} 条退路的海克斯`} catalog={catalog} onChange={(augments) => when(i, { augments })} /></div>
        </>}
        <div class="fields">
          <label>转去哪套<select value={x.to ?? ""} onChange={(e) => set(i, { to: e.currentTarget.value || undefined })}>
            <option value="">不转</option>
            {/* One no longer in the library is still shown, so that it is not dropped unseen. */}
            {x.to && !others.some((o) => o.id === x.to) && <option value={x.to}>{x.to}（库里没有）</option>}
            {others.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></label>
          <label>节奏改成<select value={x.tempo ?? ""} onChange={(e) => set(i, { tempo: e.currentTarget.value || undefined })}>
            <option value="">不改</option>{Object.entries(TEMPOS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
          <label class="check"><input type="checkbox" checked={x.stabilize === true} onChange={(e) => set(i, { stabilize: e.currentTarget.checked || undefined })} />停手稳血</label>
        </div>
        <label>一句话说<input value={x.text ?? ""} maxLength={200} onInput={(e) => set(i, { text: e.currentTarget.value })} /></label>
      </section>;
    })}
    <button type="button" onClick={() => onChange([...exits, { when: fresh("short") }])}>加一条退路</button>
  </>;
}

const list = <T,>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);
const object = (v: unknown): Json => (v && typeof v === "object" && !Array.isArray(v) ? (v as Json) : {});

/** The guide with the parts a person changed marked as theirs, still saying where the rest came from. */
function confirmed(guide: Json, parts: Iterable<Part>): Json {
  const provenance = { ...object(guide.provenance) };
  let any = false;
  for (const part of parts) {
    provenance[part] = { ...object(provenance[part]), confidence: "confirmed" };
    any = true;
  }
  return any ? { ...guide, provenance } : guide;
}

export function GuideEditor({ guide, library, others = [], catalog, byId, busy, error, onSave, onCancel, onChange, doubts = [], intro, saveLabel = "保存", cancelLabel = "返回" }: {
  guide: Json;
  /** The library it is saved into, by name. */
  library: string;
  /** The other lineups of that library, for an exit to go to. */
  others?: readonly { id: string; name: string }[];
  busy: boolean;
  error: string | null;
  onSave: (guide: Json) => void;
  onCancel: (changed: boolean) => void;
  /** Each change, as it would be saved: an import keeps its drafts while the user looks at another page. */
  onChange?: (guide: Json) => void;
  /** What a machine read and is not sure of (an import's draft). */
  doubts?: readonly Doubt[];
  intro?: ComponentChildren;
  saveLabel?: string;
  cancelLabel?: string;
} & Names) {
  const [draft, setDraft] = useState<Json>(guide);
  const [touched, setTouched] = useState<ReadonlySet<Part>>(new Set());
  const set = (part: Part, patch: Json) => {
    const next = { ...draft, ...patch };
    for (const [k, v] of Object.entries(patch)) if (v === undefined || v === "") delete next[k];
    const parts = new Set([...touched, part]);
    setDraft(next);
    setTouched(parts);
    onChange?.(confirmed(next, parts));
  };
  const units = list<UnitEntry>(draft.units);
  const gear = list<GearEntry>(draft.gear);
  const augments = object(draft.augments);
  const notes = object(draft.notes) as Record<string, string>;
  const codes = object(draft.codes) as { early?: string; late?: string };
  const boards = object(draft.boards);
  const early = list<BoardEntry>(boards.early).map((v): UnitEntry => (typeof v === "string" ? { unit: v } : v));
  const middle = list<string>(boards.middle);
  const levels = list<LevelEntry>(draft.levels);
  const enter = object(draft.enter);
  const exits = list<ExitEntry>(draft.exits);
  const num = (v: unknown) => (typeof v === "number" ? v : undefined);
  const name = typeof draft.name === "string" ? draft.name : "";
  const save = () => onSave({ ...confirmed(draft, touched), name: name.trim() });
  const setBoards = (patch: { early?: UnitEntry[]; middle?: string[] }) => {
    const next = { early, middle, ...patch };
    // Names alone, unless one is placed or starred: then it is the board the lineup opens with.
    const placed = next.early.some((u) => u.at || u.star !== undefined);
    set("path", { boards: someOf({ early: placed ? next.early : next.early.map((u) => u.unit), middle: next.middle }) });
  };
  const whole = doubts.filter((d) => d.unit === undefined || !list<UnitEntry>(draft.units).some((u) => resolver(catalog).unit(u.unit) === resolver(catalog).unit(d.unit!)));
  /** What has something in it, or nothing at all. */
  const someOf = (o: Json) => {
    const kept = Object.fromEntries(Object.entries(o).filter(([, v]) => (Array.isArray(v) ? v.length : v)));
    return Object.keys(kept).length ? kept : undefined;
  };
  return <article class="editor" aria-label={`编辑${name || "新阵容"}`}>
    <header class="editor-bar">
      <button type="button" onClick={() => onCancel(touched.size > 0)}>{cancelLabel}</button>
      <b>{name || "新阵容"}</b><span class="muted">存到「{library}」</span>
      <button type="button" class="primary" disabled={busy || !name.trim() || !units.length} onClick={save}>{busy ? "正在保存…" : saveLabel}</button>
    </header>
    {error && <p class="error" role="alert">{error}</p>}
    {intro}
    {whole.map((d) => <p key={d.text} class="doubt">{d.text}</p>)}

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
      <BoardEditor units={units} catalog={catalog} byId={byId} doubts={doubts} onChange={(u) => set("board", { units: u })} />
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

    <section class="block" aria-label="过渡"><h3>过渡</h3>
      <p class="muted">前期的弈子放了站位或写了星级，就是开局的站位。</p>
      <BoardEditor units={early} label="前期" simple catalog={catalog} byId={byId} onChange={(u) => setBoards({ early: u })} />
      <div class="row"><span class="muted">中期</span><UnitList ids={middle} label="中期" catalog={catalog} byId={byId} onChange={(m) => setBoards({ middle: m })} /></div>
      <div class="row"><span class="muted">选秀散件</span><ItemList ids={list<string>(draft.components)} label="选秀散件" catalog={catalog}
        onChange={(ids) => set("path", { components: ids.length ? ids : undefined })} /></div>
    </section>

    <section class="block" aria-label="升级和大搜"><h3>升级和大搜</h3>
      <p class="muted">只写和节奏不一样的升级回合。</p>
      <LevelsEditor levels={levels} onChange={(l) => set("tempo", { levels: l.length ? l : undefined })} />
      <div class="fields">
        <NumberChoice label="几级大搜" value={num(draft.rollAt)} options={LEVELS} none="按节奏" onChange={(rollAt) => set("tempo", { rollAt })} />
        <NumberChoice label="主 C 几星停手" value={num(draft.stopStar)} options={[2, 3]} none="按节奏" onChange={(stopStar) => set("tempo", { stopStar })} />
      </div>
    </section>

    <section class="block" aria-label="开局条件"><h3>开局条件</h3>
      <p class="muted">任意一项命中就算适合玩，选路线时按它算推荐度。</p>
      <div class="row"><span class="muted">弈子</span><UnitList ids={list<string>(enter.units)} label="开局有对子或两星" catalog={catalog} byId={byId}
        onChange={(ids) => set("opening", { enter: someOf({ ...enter, units: ids }) })} /></div>
      <div class="row"><span class="muted">羁绊</span><TraitList names={list<string>(enter.traits)} label="开局的羁绊" catalog={catalog}
        onChange={(names) => set("opening", { enter: someOf({ ...enter, traits: names }) })} /></div>
      <div class="row"><span class="muted">装备</span><ItemList ids={list<string>(enter.items)} label="开局的装备" catalog={catalog}
        onChange={(ids) => set("opening", { enter: someOf({ ...enter, items: ids }) })} /></div>
      <div class="row"><span class="muted">海克斯</span><AugmentList ids={list<string>(enter.augments)} label="开局的海克斯" catalog={catalog}
        onChange={(ids) => set("opening", { enter: someOf({ ...enter, augments: ids }) })} /></div>
      <div class="fields">
        {([["itemKinds", ITEM_KINDS, "装备"], ["augmentKinds", AUGMENT_KINDS, "海克斯"]] as const).flatMap(([key, kinds, what]) => kinds.map(([kind, label]) => {
          const has = list<string>(enter[key]);
          return <label key={`${key}-${kind}`} class="check"><input type="checkbox" checked={has.includes(kind)} onChange={(e) =>
            set("opening", { enter: someOf({ ...enter, [key]: e.currentTarget.checked ? [...has, kind] : has.filter((k) => k !== kind) }) })} />{label}{what}</label>;
        }))}
      </div>
      <label>一句话说<input value={String(enter.text ?? "")} maxLength={200} onInput={(e) => set("opening", { enter: someOf({ ...enter, text: e.currentTarget.value }) })} /></label>
    </section>

    <section class="block" aria-label="转型与退路"><h3>转型与退路</h3>
      <p class="muted">按顺序看。写了转去哪套的，条件成立时计划跟着转（锁定时只提示）。</p>
      <ExitsEditor exits={exits} others={others} catalog={catalog} byId={byId} onChange={(x) => set("exits", { exits: x.length ? x : undefined })} />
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

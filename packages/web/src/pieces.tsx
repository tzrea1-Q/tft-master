// The player's own units: the board read from the game files, the inferred
// bench, and the entry drawer (issue 10) for corrections.

import { useLayoutEffect, useRef, useState } from "preact/hooks";
import type { Catalog, CatalogUnit, ManualAction, Piece, StateView } from "@tft-master/core";
import { search } from "./search.ts";
import { Portrait, unitName } from "./unit.tsx";

type Destination = "bench" | "board";
const STARS = [1, 2, 3];

interface PiecesProps {
  view: StateView | undefined;
  catalog: Catalog | undefined;
  byId: ReadonlyMap<string, CatalogUnit>;
  targets: ReadonlySet<string>;
  disabled: boolean;
  act: (action: ManualAction) => void;
}

function Drawer({ destination, board, catalog, targets, act, close }: {
  destination: Destination;
  board: Piece[];
  catalog: Catalog | undefined;
  targets: ReadonlySet<string>;
  act: (action: ManualAction) => void;
  close: () => void;
}) {
  const [star, setStar] = useState(1);
  const [tab, setTab] = useState(0);
  const [query, setQuery] = useState("");
  const input = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => input.current?.focus(), []);
  const units = catalog?.units ?? [];
  const results = query.trim() ? search(units, query, targets)
    : units.filter((unit) => tab === 0 ? targets.has(unit.id) : unit.cost === tab);

  function add(unit: CatalogUnit) {
    act(destination === "board"
      ? { kind: "setBoard", units: [...board, { unitId: unit.id, star, items: [] }] }
      : { kind: "addBench", unitId: unit.id, star });
    setQuery("");
    input.current?.focus();
  }

  return <section class="block drawer" onKeyDown={(event) => { if (event.key === "Escape") close(); }}>
    <header><h2>补录到{destination === "board" ? "场上" : "备战席"}</h2><button onClick={close}>完成</button></header>
    <input ref={input} aria-label="搜索弈子" placeholder="中文、拼音或英文，回车选第一个" value={query}
      onInput={(event) => setQuery(event.currentTarget.value)} onKeyDown={(event) => {
        if (event.key === "Enter" && !event.isComposing && event.keyCode !== 229 && results[0]) add(results[0]);
      }} />
    <div class="choices" role="group" aria-label="星级">
      {STARS.map((n) => <button key={n} aria-pressed={star === n}
        onClick={() => { setStar(n); input.current?.focus(); }}>{n}★</button>)}
    </div>
    <div class="choices" role="group" aria-label="费用">
      {[0, 1, 2, 3, 4, 5].map((cost) => <button key={cost} aria-pressed={tab === cost && !query.trim()}
        onClick={() => { setTab(cost); setQuery(""); input.current?.focus(); }}>{cost ? `${cost}费` : "目标"}</button>)}
    </div>
    <div class="picks">{results.length ? results.map((unit) => <button key={unit.id} onClick={() => add(unit)}>
      <Portrait id={unit.id} unit={unit} /><span>{unit.name}</span>
    </button>) : <p class="muted">没有匹配的弈子</p>}</div>
  </section>;
}

export function PiecesPage({ view, catalog, byId, targets, disabled, act }: PiecesProps) {
  const [edit, setEdit] = useState<string | null>(null);
  const [drawer, setDrawer] = useState<Destination | null>(null);
  const board = view?.board?.units ?? [];
  const bench = view?.bench ?? [];
  const items = new Map(catalog?.items.map((item) => [item.id, item]));
  const setBoard = (units: Piece[]) => act({ kind: "setBoard", units });

  // Board entries are edited by position, so an edit never outlives a board change.
  const boardKey = JSON.stringify(board);
  useLayoutEffect(() => setEdit(null), [boardKey]);

  const editor = (change: (star: number) => void, remove: () => void) => <div class="editor">
    {STARS.map((n) => <button key={n} onClick={() => { change(n); setEdit(null); }}>{n}★</button>)}
    <button class="danger" onClick={() => { remove(); setEdit(null); }}>移除</button>
  </div>;

  return <fieldset disabled={disabled}>
    {drawer ? <Drawer key={drawer} destination={drawer} board={board} catalog={catalog} targets={targets} act={act}
      close={() => setDrawer(null)} /> : <>
      {view?.shop && <section class="block" aria-label="商店">
        <header><h2>商店</h2><span class="muted">{view.xp && `经验 ${view.xp.have}/${view.xp.need}，`}屏幕识别</span></header>
        <ol class="units named shop">{view.shop.map((slot, i) => <li key={i}>{slot.kind === "unit" ? <>
          <Portrait id={slot.unitId} unit={byId.get(slot.unitId)} />
          <span class="label">{unitName(slot.unitId, byId.get(slot.unitId))}</span>
        </> : <span class="label">{slot.kind === "empty" ? "空" : "其他"}</span>}</li>)}</ol>
      </section>}
      <section class="block">
        <header><h2>场上</h2>
          <span class="muted">{view?.board && (!view.board.current ? "几回合前" : view.board.source === "manual" ? "手动录入"
            : view.round?.phase === "planning" ? "上一场战斗时" : "自动读取")}</span>
        </header>
        {board.length ? <ul class="rows">{board.map((piece, index) => {
          const key = `board:${index}`;
          const unit = byId.get(piece.unitId);
          return <li key={key}>
            <button class="line" aria-expanded={edit === key} onClick={() => setEdit(edit === key ? null : key)}>
              <Portrait id={piece.unitId} unit={unit} star={piece.star} />
              <span>{unitName(piece.unitId, unit)}</span>
              <span class="items">{piece.items.map((id, i) => {
                const item = items.get(id);
                return <span key={i} class="item" title={item?.name ?? id}>
                  {item?.image && <img src={item.image} alt={item.name}
                    onError={(event) => { event.currentTarget.style.visibility = "hidden"; }} />}
                </span>;
              })}</span>
            </button>
            {edit === key && editor(
              (star) => setBoard(board.map((p, i) => i === index ? { ...p, star } : p)),
              () => setBoard(board.filter((_, i) => i !== index)),
            )}
          </li>;
        })}</ul> : <p class="muted">还没有弈子</p>}
        <button class="quiet" onClick={() => { setEdit(null); setDrawer("board"); }}>＋ 补录场上</button>
      </section>
      <section class="block">
        <header><h2>备战席</h2><span class="muted">虚线是推测，卖了就点 ✕</span></header>
        {bench.length ? <ul class="bench">{bench.map((unit) => {
          const known = byId.get(unit.unitId);
          const name = unitName(unit.unitId, known);
          const remove = () => act({ kind: "remove", key: unit.key });
          return <li key={unit.key} class={edit === unit.key ? "open" : ""}>
            <button class="line" aria-expanded={edit === unit.key} aria-label={`编辑 ${name}`}
              onClick={() => setEdit(edit === unit.key ? null : unit.key)}>
              <Portrait id={unit.unitId} unit={known} star={unit.star} look={unit.status === "confirmed" ? undefined : "maybe"} />
              <span>{name}</span>
            </button>
            <button class="x" aria-label={`移除 ${name}`} onClick={remove}>✕</button>
            {edit === unit.key && editor((star) => act({ kind: "setStar", key: unit.key, star }), remove)}
          </li>;
        })}</ul> : <p class="muted">空</p>}
        <button class="quiet" onClick={() => { setEdit(null); setDrawer("bench"); }}>＋ 补录备战席</button>
      </section>
    </>}
  </fieldset>;
}

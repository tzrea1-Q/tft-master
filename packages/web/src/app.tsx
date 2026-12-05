import { useLayoutEffect, useRef, useState } from "preact/hooks";
import type { CatalogUnit, ManualAction, Piece, ServerMessage } from "@tft-master/core";
import { search } from "./search.ts";

interface AppProps {
  hello: Extract<ServerMessage, { type: "hello" }> | null;
  state: Extract<ServerMessage, { type: "state" }> | null;
  connected: boolean;
  send: (action: ManualAction) => void;
}

const stars = [1, 2, 3];
const phases = { planning: "备战", combat: "战斗", draft: "选秀" };
const percent = (ratio: number) => Math.round(ratio * 100);
type Destination = "bench" | "board";

function Chip({ id, unit, star, target, onClick }: {
  id: string;
  unit?: CatalogUnit | undefined;
  star?: number | undefined;
  target: boolean;
  onClick?: (() => void) | undefined;
}) {
  const Tag = onClick ? "button" : "span";
  return (
    <Tag class={`u c${unit?.cost ?? 0}${target ? " tgt" : ""}`} title={unit?.traits.join(" / ")} onClick={onClick}>
      {unit?.image && <img key={unit.image} src={unit.image} alt="" loading="lazy"
        onError={(event) => { event.currentTarget.style.visibility = "hidden"; }} />}
      <span>{unit?.name ?? id}</span>
      {star && <span class="st" aria-label={`${star}星`}>{"★".repeat(star)}</span>}
    </Tag>
  );
}

export function App({ hello, state, connected, send }: AppProps) {
  const [why, setWhy] = useState(false);
  const [drawer, setDrawer] = useState<Destination | null>(null);
  const [star, setStar] = useState(1);
  const [tab, setTab] = useState(0);
  const [query, setQuery] = useState("");
  const [edit, setEdit] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const root = useRef<HTMLElement>(null);
  const view = state?.view;
  const advice = state?.advice;
  const catalog = hello?.catalog;
  const units = catalog?.units ?? [];
  const targets = new Set(advice?.targetUnitIds);
  const byId = new Map(units.map((unit) => [unit.id, unit]));
  const board = view?.board?.units ?? [];
  const pending = view?.bench.filter((unit) => unit.status === "inferred") ?? [];
  const bench = view?.bench.filter((unit) => unit.status !== "inferred") ?? [];
  const best = advice?.matches[0];
  const results = query.trim() ? search(units, query, targets)
    : units.filter((unit) => tab === 0 ? targets.has(unit.id) : unit.cost === tab);

  const ready = state !== null;
  useLayoutEffect(() => {
    const mount = root.current?.parentElement;
    if (ready && mount?.id === "app") mount.dataset.ready = "true";
  }, [ready]);

  useLayoutEffect(() => {
    input.current?.focus();
  }, [drawer]);

  useLayoutEffect(() => {
    setEdit(null);
  }, [state]);

  function openDrawer(destination: Destination) {
    setEdit(null);
    setQuery("");
    setStar(1);
    setTab(0);
    setDrawer(destination);
  }

  function add(unit: CatalogUnit) {
    if (!connected) return;
    send(drawer === "board"
      ? { kind: "setBoard", units: [...board, { unitId: unit.id, star, items: [] }] }
      : { kind: "addBench", unitId: unit.id, star });
    setQuery("");
    input.current?.focus();
  }

  function chip(id: string, rating?: number, onClick?: () => void) {
    return <Chip id={id} unit={byId.get(id)} star={rating} target={targets.has(id)} onClick={onClick} />;
  }

  function popover(change: (rating: number) => void, remove: () => void) {
    return <div class="pop">
      {stars.map((rating) => <button key={rating} onClick={() => { change(rating); setEdit(null); }}>{rating}★</button>)}
      <button class="remove" onClick={() => { remove(); setEdit(null); }}>移除</button>
    </div>;
  }

  function setBoard(units: Piece[]) {
    send({ kind: "setBoard", units });
  }

  return <main class="assistant" ref={root} onKeyDown={(event) => {
    if (event.key === "Escape") {
      setDrawer(null);
      setEdit(null);
    }
  }}>
    <header class="row">
      <strong>{view?.round?.label ?? "—"}</strong>
      {view?.round && <span>{phases[view.round.phase]}</span>}
      <span>HP {view?.health ?? "—"}</span>
      {view?.gold && <span>金币 {view.gold.value}</span>}
      {view?.level && <span>等级 {view.level.value}</span>}
      <span class="connection" role="status">{connected ? "已连接" : "连接中…"}</span>
    </header>
    <section class="dir">
      {best ? <>
        <div class="line">▸ 目标阵容：{best.name}（{percent(best.ratio)}%）</div>
        <div class="line">{best.missing.length
          ? `▸ 还缺：${best.missing.slice(0, 5).map((id) => byId.get(id)?.name ?? id).join("、")}`
          : "▸ 阵容已成型"}</div>
      </> : <div class="line">▸ 等待对局数据</div>}
      <button class="toggle" aria-expanded={why} onClick={() => setWhy(!why)}>为什么 {why ? "▾" : "▸"}</button>
      {why && <div class="why">
        {advice?.traits.filter((trait) => trait.active > 0).map((trait) =>
          <div key={trait.traitId}>{trait.name} {trait.count}（档位 {trait.tiers.join("/")}）</div>)}
        {advice?.matches.slice(1).map((match) => <div key={match.lineupId}>{match.name} {percent(match.ratio)}%</div>)}
      </div>}
    </section>
    <fieldset disabled={!connected || !state}>
      {pending.length > 0 && <section class="sec">
        <div class="section-head"><h2>买入提示</h2><button onClick={() => send({ kind: "confirmAll" })}>全部 ✓</button></div>
        {pending.map((unit) => <div class="pend" key={unit.key}>
          {chip(unit.unitId, unit.star)}<span class="prompt">放备战席？</span>
          <button onClick={() => send({ kind: "confirm", key: unit.key })}>✓</button>
          <button onClick={() => send({ kind: "remove", key: unit.key })}>✗</button>
        </div>)}
      </section>}
      <section class="sec">
        <h2>场上{view?.board && (view.board.source === "file" ? "（对局文件）" : "（手动）")}
          {view?.board?.current === false && " · 上一阶段"}</h2>
        <div class="row">{board.length ? board.map((piece, index) => {
          const key = `board:${index}`;
          return <div class="editable" key={key}>
            {chip(piece.unitId, piece.star, () => setEdit(edit === key ? null : key))}
            {edit === key && popover(
              (rating) => setBoard(board.map((unit, i) => i === index ? { ...unit, star: rating } : unit)),
              () => setBoard(board.filter((_, i) => i !== index)),
            )}
          </div>;
        }) : <span class="muted">空</span>}</div>
      </section>
      <section class="sec">
        <h2>备战席</h2>
        <div class="row">{bench.length ? bench.map((unit) => {
          const name = byId.get(unit.unitId)?.name ?? unit.unitId;
          const remove = () => send({ kind: "remove", key: unit.key });
          return <div class={`editable bench-unit${unit.status === "unknown" ? " unknown" : ""}`} key={unit.key}>
            {chip(unit.unitId, unit.star, () => setEdit(edit === unit.key ? null : unit.key))}
            {unit.status === "unknown" && <>
              <span class="muted">去向未知</span>
              <button aria-label={`确认 ${name}`} onClick={() => send({ kind: "confirm", key: unit.key })}>✓</button>
            </>}
            <button class="remove" aria-label={`移除 ${name}`} onClick={remove}>✕</button>
            {edit === unit.key && popover((rating) => send({ kind: "setStar", key: unit.key, star: rating }), remove)}
          </div>;
        }) : <span class="muted">空</span>}</div>
      </section>
      <div class="sec row">
        <button class="pri" onClick={() => openDrawer("bench")}>＋ 录入备战席</button>
        <button onClick={() => openDrawer("board")}>＋ 录入场上</button>
      </div>
      {drawer && <section class="drawer">
        <div class="search">
          <input ref={input} placeholder="搜索：中文 / 拼音首字母 / 全拼 / 英文" aria-label="搜索英雄"
            value={query} onInput={(event) => setQuery(event.currentTarget.value)} onKeyDown={(event) => {
              if (event.key === "Enter" && !event.isComposing && results[0]) add(results[0]);
            }} />
          <button onClick={() => setDrawer(null)}>关闭</button>
        </div>
        <div class="tabs">
          <span class="muted">放到 {drawer === "board" ? "场上" : "备战席"}，星级</span>
          {stars.map((rating) => <button key={rating} aria-pressed={star === rating}
            onClick={() => { setStar(rating); input.current?.focus(); }}>{rating}★</button>)}
        </div>
        <div class="tabs">
          {[0, 1, 2, 3, 4, 5].map((cost) => <button key={cost} aria-pressed={tab === cost && !query.trim()}
            onClick={() => { setTab(cost); setQuery(""); input.current?.focus(); }}>{cost ? `${cost}费` : "🎯目标"}</button>)}
        </div>
        <div class="grid">{results.length ? results.map((unit) =>
          <Chip key={unit.id} id={unit.id} unit={unit} target={targets.has(unit.id)} onClick={() => add(unit)} />,
        ) : <span class="muted">无匹配</span>}</div>
      </section>}
    </fieldset>
    <footer>
      {hello?.secondScreenUrl && <div>第二屏：{hello.secondScreenUrl}</div>}
      {catalog?.version && <div>数据版本：{catalog.version}</div>}
    </footer>
  </main>;
}

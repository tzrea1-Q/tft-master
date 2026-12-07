import { useLayoutEffect, useRef, useState } from "preact/hooks";
import { MAX_QUESTION_CHARS, type CatalogUnit, type ClientMessage, type CoachView, type LlmSettingsView,
  type ManualAction, type Piece, type ServerMessage } from "@tft-master/core";
import { search } from "./search.ts";

interface AppProps {
  hello: Extract<ServerMessage, { type: "hello" }> | null;
  state: Extract<ServerMessage, { type: "state" }> | null;
  connected: boolean;
  coach: CoachView | null;
  settings: LlmSettingsView | null;
  send: (message: ClientMessage) => void;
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

function Thinking() {
  const [seconds, setSeconds] = useState(0);
  useLayoutEffect(() => {
    const start = Date.now();
    const timer = setInterval(() => setSeconds(Math.floor((Date.now() - start) / 1000)), 1000);
    return () => clearInterval(timer);
  }, []);
  return <div class="muted">教练思考中… {seconds} 秒</div>;
}

export function App({ hello, state, coach, settings, connected, send }: AppProps) {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [question, setQuestion] = useState("");
  const canAsk = connected && settings?.configured === true;

  function ask() {
    const trimmed = question.trim();
    if (!canAsk || !trimmed) return;
    send({ type: "ask", question: trimmed });
    setQuestion("");
  }

  function act(action: ManualAction) {
    send({ type: "manual", action });
  }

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
    act(drawer === "board"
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
    act({ kind: "setBoard", units });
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
      {settings?.editable && <button aria-label="教练设置" aria-expanded={settingsOpen}
        onClick={() => setSettingsOpen(!settingsOpen)}>⚙</button>}
    </header>
    {settings?.editable && settingsOpen && <form class="sec llm-settings" onSubmit={(event) => {
      event.preventDefault();
      if (!connected) return;
      const fields = new FormData(event.currentTarget);
      const baseUrl = String(fields.get("baseUrl")).trim();
      const model = String(fields.get("model")).trim();
      const apiKey = String(fields.get("apiKey")).trim();
      send({ type: "setLlm", baseUrl, model, thinking: fields.has("thinking"), autoAsk: fields.has("autoAsk"),
        ...(apiKey && { apiKey }) });
      event.currentTarget.reset();
      setSettingsOpen(false);
    }}>
      <label>Base URL<input name="baseUrl" type="url" pattern="https?://.+" required maxLength={300}
        defaultValue={settings.baseUrl} /></label>
      <label>模型<input name="model" required pattern=".*\S.*" maxLength={100} defaultValue={settings.model} /></label>
      <label>API Key<input name="apiKey" type="password" autoComplete="new-password" maxLength={500}
        pattern="\s*\S+\s*" placeholder={settings.keySource === "stored" ? "已保存（留空不修改）"
          : settings.keySource === "env" ? "来自开发环境文件" : "粘贴你的 key"} /></label>
      <label><input name="thinking" type="checkbox" defaultChecked={settings.thinking} /> 思考模式（推荐，约 10 秒）</label>
      <label><input name="autoAsk" type="checkbox" defaultChecked={settings.autoAsk} /> 每个备战阶段自动提问</label>
      <div class="muted">Key 只保存在本机，加密存储；直连你填写的接口。</div>
      <button class="pri" disabled={!connected}>保存</button>
    </form>}
    <section class="dir">
      {best ? <>
        <div class="line">▸ 目标阵容：{best.name}（{percent(best.ratio)}%）</div>
        <div class="line">{best.missing.length
          ? `▸ 还缺：${best.missing.slice(0, 5).map((id) => byId.get(id)?.name ?? id).join("、")}`
          : "▸ 阵容已成型"}</div>
      </> : <div class="line">▸ 等待对局数据</div>}
      {settings && !settings.configured && <div class="muted coach-status">教练未配置
        {settings.editable && <button onClick={() => setSettingsOpen(true)}>设置</button>}
      </div>}
      {coach && settings?.configured !== false && <div class="coach">
        <div class="muted">问{coach.label && `（${coach.label}）`}：{coach.question}</div>
        {coach.status === "thinking" && <Thinking key={coach.id} />}
        {coach.directive ? <div class="line">▸ 教练：{coach.directive}</div>
          : coach.status === "streaming" && <div class="muted">{coach.text.split("\n", 1)[0]}</div>}
        {coach.rewritten && <span class="coach-tag">已按引擎校验重写</span>}
        {coach.status === "rewriting" && <span class="coach-tag">引擎发现问题，正在重写…</span>}
        {coach.problems.length > 0 && <ul class="coach-problems">
          {coach.problems.map(({ message }, index) => <li key={index}>⚠ {message}</li>)}
        </ul>}
        {coach.error && <div class="coach-error">教练出错：{coach.error}</div>}
      </div>}
      <button class="toggle" aria-expanded={why} onClick={() => setWhy(!why)}>为什么 {why ? "▾" : "▸"}</button>
      {why && <div class="why">
        {settings?.configured !== false && coach && <>
          {coach.reasons.map((reason, index) => <div key={index}>{reason}</div>)}
          {coach.expand && <div class="muted coach-expand"><strong>展开</strong><div>{coach.expand}</div></div>}
          <div class="muted">{[
            coach.firstTokenSeconds !== null && `首字 ${coach.firstTokenSeconds.toFixed(1)} 秒`,
            coach.totalSeconds !== null && `完成 ${coach.totalSeconds.toFixed(1)} 秒`,
          ].filter(Boolean).join(" · ")}</div>
        </>}
        {advice?.traits.filter((trait) => trait.active > 0).map((trait) =>
          <div key={trait.traitId}>{trait.name} {trait.count}（档位 {trait.tiers.join("/")}）</div>)}
        {advice?.matches.slice(1).map((match) => <div key={match.lineupId}>{match.name} {percent(match.ratio)}%</div>)}
      </div>}
    </section>
    <div class="sec search">
      <input aria-label="追问教练" placeholder="追问教练，回车发送" maxLength={MAX_QUESTION_CHARS}
        disabled={!canAsk} value={question} onInput={(event) => setQuestion(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && !event.isComposing && event.keyCode !== 229) ask();
        }} />
      <button disabled={!canAsk} onClick={ask}>问</button>
    </div>
    <fieldset disabled={!connected || !state}>
      {pending.length > 0 && <section class="sec">
        <div class="section-head"><h2>买入提示</h2><button onClick={() => act({ kind: "confirmAll" })}>全部 ✓</button></div>
        {pending.map((unit) => <div class="pend" key={unit.key}>
          {chip(unit.unitId, unit.star)}<span class="prompt">放备战席？</span>
          <button onClick={() => act({ kind: "confirm", key: unit.key })}>✓</button>
          <button onClick={() => act({ kind: "remove", key: unit.key })}>✗</button>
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
          const remove = () => act({ kind: "remove", key: unit.key });
          return <div class={`editable bench-unit${unit.status === "unknown" ? " unknown" : ""}`} key={unit.key}>
            {chip(unit.unitId, unit.star, () => setEdit(edit === unit.key ? null : unit.key))}
            {unit.status === "unknown" && <>
              <span class="muted">去向未知</span>
              <button aria-label={`确认 ${name}`} onClick={() => act({ kind: "confirm", key: unit.key })}>✓</button>
            </>}
            <button class="remove" aria-label={`移除 ${name}`} onClick={remove}>✕</button>
            {edit === unit.key && popover((rating) => act({ kind: "setStar", key: unit.key, star: rating }), remove)}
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

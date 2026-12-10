// The review page (issue 26, S25): the recorded games, and for one of them the
// facts the engine worked out: the opening, the lineup and whether it was
// contested, the rounds that mattered. Every round label opens that round.
// Nothing here is the LLM's yet (S26).

import type { JSX } from "preact";
import { useEffect, useState } from "preact/hooks";
import { MAX_QUESTION_CHARS } from "@tft-master/core";
import type {
  Catalog, CatalogUnit, ClientMessage, Contest, KeyReason, Piece, ReviewDiagnosis, ReviewFacts, ReviewFrameView, ReviewGameView, ReviewQA, ServerMessage,
} from "@tft-master/core";
import { lineupName } from "./format.ts";
import { ItemIcon, Portrait, unitName } from "./unit.tsx";

type Review = Extract<ServerMessage, { type: "review" }>;
type Frame = Extract<ServerMessage, { type: "reviewFrame" }>;
type Diagnosis = Extract<ServerMessage, { type: "reviewDiagnosis" }>;
type Answer = Extract<ServerMessage, { type: "reviewAnswer" }>;

interface ReviewProps {
  games: ReviewGameView[] | null;
  review: Review | null;
  frame: Frame | null;
  /** The diagnosis as it is being written, newer than the one that came with the facts. */
  diagnosis?: Diagnosis | null;
  /** Answers to questions, as they are written. */
  answers?: Answer[];
  catalog: Catalog | undefined;
  connected: boolean;
  send: (message: ClientMessage) => void;
}

const WHY: Record<KeyReason, string> = { loss: "掉血多", change: "换了目标", streak: "连胜连败断了", window: "决策窗口" };
const MISSING = { screen: "没开屏幕识别，金币和等级不知道", augments: "没录入海克斯", opponents: "没有对手的棋盘" };
const ANONYMOUS = "tftm.review.anonymous";

/** A viewer's own choice; the page works without storage. */
function useAnonymous(): [boolean, (on: boolean) => void] {
  const [on, setOn] = useState(() => {
    try {
      return localStorage.getItem(ANONYMOUS) === "1";
    } catch {
      return false;
    }
  });
  return [on, (next) => {
    setOn(next);
    try {
      localStorage.setItem(ANONYMOUS, next ? "1" : "0");
    } catch {
      // Not kept: fine.
    }
  }];
}

const when = (at: number) => {
  const d = new Date(at);
  const two = (n: number) => String(n).padStart(2, "0");
  return `${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}`;
};

export function ReviewPage({ games, review, frame, diagnosis = null, answers = [], catalog, connected, send }: ReviewProps) {
  const [gameId, setGameId] = useState<number | null>(null);
  useEffect(() => {
    if (connected && gameId === null) send({ type: "review", action: "list" });
  }, [connected, gameId]);

  if (gameId !== null) {
    const game = games?.find((g) => g.id === gameId) ?? null;
    return <GameReview game={game} review={review?.gameId === gameId ? review : null} frame={frame?.gameId === gameId ? frame : null}
      written={diagnosis?.gameId === gameId ? diagnosis.diagnosis : null}
      answers={answers.filter((a) => a.gameId === gameId).map((a) => a.qa)}
      catalog={catalog} connected={connected} send={send} onBack={() => setGameId(null)} />;
  }
  return <section class="block review-list" aria-label="对局记录">
    <header><h2>复盘</h2><span class="muted">点开一局才计算</span></header>
    {games === null ? <p class="muted">{connected ? "正在读取对局记录…" : "正在连接…"}</p>
      : games.length === 0 ? <p class="muted">还没有对局记录。开着助手打一局，就会自动记下来。</p>
      : <ul class="games">{games.map((g) => <li key={g.id}>
        <button disabled={!connected} onClick={() => {
          setGameId(g.id);
          send({ type: "review", action: "open", gameId: g.id });
        }}>
          <span class={`place${g.placement !== null && g.placement <= 4 ? " top" : ""}`}>{g.placement ?? "?"}</span>
          <span class="what">
            <b>{g.lineupName ? lineupName(g.lineupName).short : "没有目标阵容"}</b>
            <small>{when(g.startedAt)}{g.lastLabel && ` · 打到 ${g.lastLabel}`}{g.source === "replay" && " · 回放"}{g.endedAt === null && " · 没打完"}</small>
          </span>
        </button>
      </li>)}</ul>}
  </section>;
}

interface GameProps {
  game: ReviewGameView | null;
  review: Review | null;
  written: ReviewDiagnosis | null;
  answers: ReviewQA[];
  frame: Frame | null;
  catalog: Catalog | undefined;
  connected: boolean;
  send: (message: ClientMessage) => void;
  onBack: () => void;
}

function GameReview({ game, review, written, answers, frame, catalog, connected, send, onBack }: GameProps) {
  const [anonymous, setAnonymous] = useAnonymous();
  const [round, setRound] = useState<number | null>(null);
  const facts = review?.facts ?? null;
  const byId = new Map((catalog?.units ?? []).map((u) => [u.id, u]));
  const names = new Map(facts?.opponents.map((o) => [o.n, o.name]));
  const ctx: Ctx = {
    byId,
    catalog,
    who: (n) => (n === 0 ? "我" : anonymous ? `对手 ${n}` : names.get(n) ?? `对手 ${n}`),
    lineup: (id) => {
      if (!id) return "无";
      const name = catalog?.guides.find((g) => g.id === id)?.name;
      return name ? lineupName(name).short : id;
    },
    open: (roundIndex) => {
      setRound(roundIndex);
      send({ type: "review", action: "frame", gameId: game?.id ?? review?.gameId ?? -1, roundIndex });
    },
    connected,
  };
  const shown = frame && round !== null && frame.frame?.at.roundIndex === round ? frame.frame : null;

  return <div class="review">
    <header class="review-head">
      <button class="back" onClick={onBack}>← 全部对局</button>
      <label class="check"><input type="checkbox" checked={anonymous} onChange={(e) => setAnonymous(e.currentTarget.checked)} /> 匿名显示</label>
    </header>
    {!review ? <p class="block muted">正在计算…</p>
      : !facts ? <p class="block error">{review.reason}</p>
      : <>
        <section class="block">
          <header><h2>第 {facts.placement ?? "?"} 名 · {ctx.lineup(facts.lineup.played)}</h2>
            <span class="muted">{game && when(game.startedAt)}{facts.lastLabel && ` · 打到 ${facts.lastLabel}`}</span></header>
          {facts.missing.length > 0 && <p class="muted">这局{facts.missing.map((m) => MISSING[m]).join("、")}，相关的事实没有算。</p>}
          <Health facts={facts} ctx={ctx} />
        </section>
        <Notes diagnosis={written ?? review.diagnosis} canWrite={review.canWrite} facts={facts} ctx={ctx}
          onWrite={() => send({ type: "review", action: "diagnose", gameId: facts.gameId })} />
        <Chat chat={[...review.chat, ...answers.filter((a) => !review.chat.some((c) => c.id === a.id))]} canAsk={review.canWrite} facts={facts} ctx={ctx}
          ask={(question) => send({ type: "review", action: "ask", gameId: facts.gameId, question })} />
        <Opening facts={facts} ctx={ctx} />
        <Lineup facts={facts} ctx={ctx} />
        <KeyRounds facts={facts} ctx={ctx} />
      </>}
    {round !== null && <RoundDrawer frame={shown} ctx={ctx} onClose={() => setRound(null)} />}
  </div>;
}

interface Ctx {
  byId: ReadonlyMap<string, CatalogUnit>;
  catalog: Catalog | undefined;
  who: (n: number) => string;
  lineup: (id: string | null) => string;
  open: (roundIndex: number) => void;
  connected: boolean;
}

function RoundLink({ at, ctx }: { at: { roundIndex: number; label: string | null }; ctx: Ctx }) {
  return <button class="round" disabled={!ctx.connected} onClick={() => ctx.open(at.roundIndex)} title="看这回合的场上">{at.label ?? "?"}</button>;
}

const names = (ids: readonly string[], ctx: Ctx) => ids.map((id) => unitName(id, ctx.byId.get(id))).join("、");

/** The coach's words, with the rounds it cites opening them and opponents named as the page names them. */
function Cited({ text, facts, ctx }: { text: string; facts: ReviewFacts; ctx: Ctx }) {
  const parts: (string | JSX.Element)[] = [];
  let last = 0;
  // A round may carry a note, "[5-3 事后看]".
  for (const m of text.matchAll(/\[(\d-\d)(\s[^[\]\n]{1,10})?\]|对手\s*(\d+)/g)) {
    parts.push(text.slice(last, m.index));
    last = m.index + m[0].length;
    const round = m[1] ? facts.rounds.find((r) => r.at.label === m[1]) : undefined;
    if (round) parts.push(<RoundLink key={last} at={round.at} ctx={ctx} />, m[2] ?? "");
    else if (m[3]) parts.push(ctx.who(Number(m[3])));
    else parts.push(m[0]);
  }
  parts.push(text.slice(last));
  return <>{parts}</>;
}

function Notes({ diagnosis, canWrite, facts, ctx, onWrite }: {
  diagnosis: ReviewDiagnosis | null; canWrite: boolean; facts: ReviewFacts; ctx: Ctx; onWrite: () => void;
}) {
  const writing = diagnosis?.status === "writing";
  return <section class="block notes" aria-label="诊断">
    <header><h2>诊断</h2>
      {writing ? <span class="muted" role="status">正在写…</span>
        : canWrite && diagnosis && <button class="quiet" disabled={!ctx.connected} onClick={onWrite}>{diagnosis.status === "error" ? "重试" : "重新生成"}</button>}
    </header>
    {!diagnosis ? <p class="muted">{canWrite ? "正在准备…" : "在「设置」里配好 LLM，这里会写出这局的诊断和教训。下面是引擎整理的事实。"}</p> : <>
      {diagnosis.diagnosis.length > 0 && <ul class="diagnosis">{diagnosis.diagnosis.map((d, i) => <li key={i}><Cited text={d} facts={facts} ctx={ctx} /></li>)}</ul>}
      {diagnosis.lessons.length > 0 && <>
        <h3>下一局</h3>
        <ol class="lessons">{diagnosis.lessons.map((l, i) => <li key={i}><Cited text={l} facts={facts} ctx={ctx} /></li>)}</ol>
      </>}
      {diagnosis.status === "error" && <p class="error">{diagnosis.error}</p>}
      {diagnosis.problems.length > 0 && <details class="muted"><summary>有 {diagnosis.problems.length} 处和事实对不上</summary>
        <ul>{diagnosis.problems.map((p) => <li key={p}>{p}</li>)}</ul></details>}
    </>}
  </section>;
}

/** Questions about the game and the coach's answers, then a box to ask another. */
function Chat({ chat, canAsk, facts, ctx, ask }: {
  chat: ReviewQA[]; canAsk: boolean; facts: ReviewFacts; ctx: Ctx; ask: (question: string) => void;
}) {
  const [question, setQuestion] = useState("");
  const busy = chat.some((c) => c.status === "writing");
  const enabled = canAsk && ctx.connected && !busy;
  const submit = () => {
    const trimmed = question.trim();
    if (!enabled || !trimmed) return;
    ask(trimmed);
    setQuestion("");
  };
  if (!canAsk && !chat.length) return null;
  return <section class="block chat" aria-label="追问">
    {chat.length > 0 && <ol class="qa">{chat.map((c) => <li key={c.id}>
      <p class="q">{c.question}</p>
      {c.status === "error" ? <p class="error">{c.error}</p>
        : <p class="a">{c.answer ? <Cited text={c.answer} facts={facts} ctx={ctx} /> : <span class="muted">正在想…</span>}</p>}
      {c.problems.length > 0 && <details class="muted"><summary>有 {c.problems.length} 处和事实对不上</summary>
        <ul>{c.problems.map((p) => <li key={p}>{p}</li>)}</ul></details>}
    </li>)}</ol>}
    {canAsk && <div class="composer">
      <input aria-label="追问这局" placeholder="问问这局，比如：4-2 该转吗？" maxLength={MAX_QUESTION_CHARS} disabled={!enabled}
        value={question} onInput={(event) => setQuestion(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && !event.isComposing && event.keyCode !== 229) submit();
        }} />
      <button disabled={!enabled} onClick={submit}>问</button>
    </div>}
  </section>;
}

function Health({ facts, ctx }: { facts: ReviewFacts; ctx: Ctx }) {
  const points = facts.rounds.filter((r) => r.health !== null);
  if (points.length < 2) return null;
  const w = 300;
  const h = 56;
  const x = (i: number) => (i / (points.length - 1)) * w;
  const y = (hp: number) => 4 + (1 - Math.max(0, Math.min(100, hp)) / 100) * (h - 8);
  const keys = new Set(facts.keyRounds.map((k) => k.at.roundIndex));
  return <figure class="health" aria-label="血量曲线">
    <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" role="img" aria-label={`血量从 ${points[0]!.health} 到 ${points.at(-1)!.health}`}>
      <polyline points={points.map((r, i) => `${x(i)},${y(r.health!)}`).join(" ")} />
      {points.map((r, i) => keys.has(r.at.roundIndex) && <circle key={r.at.roundIndex} cx={x(i)} cy={y(r.health!)} r="3.5" />)}
    </svg>
    <figcaption class="muted">关键回合：{facts.keyRounds.map((k) => <RoundLink key={k.at.roundIndex} at={k.at} ctx={ctx} />)}</figcaption>
  </figure>;
}

function Opening({ facts, ctx }: { facts: ReviewFacts; ctx: Ctx }) {
  const o = facts.opening;
  if (!o) return null;
  const item = (id: string) => ctx.catalog?.items.find((i) => i.id === id);
  return <section class="block">
    <header><h2>开局条件</h2><RoundLink at={o.at} ctx={ctx} /></header>
    <dl class="facts">
      <div><dt>对子</dt><dd>{o.pairs.length ? <span class="units">{o.pairs.map((p) => <span key={p.unitId} class="count">
        <Portrait id={p.unitId} unit={ctx.byId.get(p.unitId)} /><small>×{p.copies}</small></span>)}</span> : "没有"}</dd></div>
      {o.items.length > 0 && <div><dt>装备</dt><dd class="items">{o.items.map((id, i) => <ItemIcon key={`${id}${i}`} id={id} item={item(id)} />)}</dd></div>}
      {o.augments.length > 0 && <div><dt>海克斯</dt><dd>{o.augments.map((id) => ctx.catalog?.augments[id]?.name ?? id).join("、")}</dd></div>}
      {o.routes.length > 0 && <div><dt>当时推荐</dt><dd><ul class="routes">{o.routes.map((r) => <li key={r.lineupId}>
        <b>{ctx.lineup(r.lineupId)}</b> <span class="score">{r.score}</span>{r.reasons.length > 0 && <small class="muted"> {r.reasons.join("，")}</small>}
      </li>)}</ul></dd></div>}
    </dl>
  </section>;
}

function ContestLines({ c, ctx }: { c: Contest; ctx: Ctx }) {
  return <ul class="contest">
    <li>在玩这套：{c.rivals.length ? c.rivals.map(ctx.who).join("、") : "没有"}</li>
    {c.keys.map((k) => {
      const taken = k.others.reduce((s, o) => s + o.copies, 0);
      return <li key={k.unitId}>{unitName(k.unitId, ctx.byId.get(k.unitId))}：卡池 {k.pool} 张，我 {k.mine} 张，别人场上至少 {taken} 张
        {k.others.length > 0 && <span class="muted">（{k.others.map((o) => `${ctx.who(o.n)} ${o.copies}`).join("，")}）</span>}</li>;
    })}
  </ul>;
}

function Lineup({ facts, ctx }: { facts: ReviewFacts; ctx: Ctx }) {
  const l = facts.lineup;
  return <section class="block">
    <header><h2>定阵</h2>{l.since && <span class="muted">{ctx.lineup(l.played)} 从 {l.since.label} 起</span>}</header>
    {l.changes.length > 0 && <ol class="changes">{l.changes.map((c) => <li key={c.at.roundIndex}>
      <RoundLink at={c.at} ctx={ctx} /> {c.from ? <>{ctx.lineup(c.from)} → </> : "定下 "}<b>{ctx.lineup(c.to)}</b>
    </li>)}</ol>}
    {l.played && <div class="then">
      <h3>当时看得到的</h3>
      {l.signal ? <>
        <p><RoundLink at={l.signal.at} ctx={ctx} /> 起点开对手的棋盘就能看出撞车：</p>
        <ContestLines c={l.signal} ctx={ctx} />
        {l.better && <p class="better"><RoundLink at={l.better.at} ctx={ctx} /> 可以转 <b>{ctx.lineup(l.better.lineupId)}</b>
          <span class="muted">（推荐度 {l.better.score}，当时这套 {l.better.playedScore}，没人在玩）</span>
          ：能留下 {names(l.better.keep, ctx) || "无"}；要卖掉 {names(l.better.drop, ctx) || "无"}</p>}
      </> : <p class="muted">第 4 阶段结束前，没有对手明显在玩这套。</p>}
    </div>}
    {l.later && <div class="later">
      <h3>事后才知道的</h3>
      <p><RoundLink at={l.later.at} ctx={ctx} /> 时：</p>
      <ContestLines c={l.later} ctx={ctx} />
    </div>}
    {l.lobby.length > 0 && <details class="lobby">
      <summary>各家的结局</summary>
      <ol>{l.lobby.map((p) => <li key={p.n} class={p.n === 0 ? "me" : undefined}>
        <span class="place">{p.standing}</span> {ctx.who(p.n)}：{p.lineupId ? ctx.lineup(p.lineupId) : <span class="muted">认不出阵容</span>}
      </li>)}</ol>
    </details>}
  </section>;
}

function KeyRounds({ facts, ctx }: { facts: ReviewFacts; ctx: Ctx }) {
  if (!facts.keyRounds.length) return null;
  return <section class="block">
    <header><h2>关键回合</h2></header>
    <ol class="keys">{facts.keyRounds.map((k) => {
      const d = k.did;
      const did = [
        d.bought.length ? `买了 ${names(d.bought, ctx)}` : "",
        d.skipped.length ? `必买没买 ${names(d.skipped, ctx)}` : "",
        d.added.length ? `上场 ${names(d.added, ctx)}` : "",
        d.removed.length ? `下场 ${names(d.removed, ctx)}` : "",
        d.starred.length ? `升星 ${names(d.starred, ctx)}` : "",
        d.level[0] !== null && d.level[1] !== null ? (d.level[1] > d.level[0] ? `升到 ${d.level[1]} 级` : `没升级（${d.level[1]} 级）`) : "",
        d.gold[1] !== null ? `剩 ${d.gold[1]} 金` : "",
        d.lineup[1] && d.lineup[0] !== d.lineup[1] ? `目标改成 ${ctx.lineup(d.lineup[1])}` : "",
      ].filter(Boolean);
      return <li key={k.at.roundIndex}>
        <header><RoundLink at={k.at} ctx={ctx} />{k.why.map((w) => <span key={w} class="tag">{WHY[w]}</span>)}
          {k.lost ? <span class="lost">-{k.lost} 血</span> : null}</header>
        <p><span class="muted">做了</span> {did.length ? did.join("，") : "没有变化"}</p>
        {k.said.todo.length > 0 && <p><span class="muted">引擎说</span> {k.said.todo.join("；")}</p>}
        {k.said.mustBuy.length > 0 && <p><span class="muted">必买</span> {names(k.said.mustBuy, ctx)}</p>}
        {k.said.coach.length > 0 && <p><span class="muted">教练说</span> {k.said.coach.join("；")}</p>}
      </li>;
    })}</ol>
  </section>;
}

function Board({ units, ctx }: { units: readonly Piece[]; ctx: Ctx }) {
  return units.length ? <span class="units">{units.map((u, i) => <Portrait key={`${u.unitId}${i}`} id={u.unitId} unit={ctx.byId.get(u.unitId)} star={u.star} />)}</span>
    : <span class="muted">空</span>;
}

function RoundDrawer({ frame, ctx, onClose }: { frame: ReviewFrameView | null; ctx: Ctx; onClose: () => void }) {
  return <section class="block drawer round-drawer" aria-label="这回合的场上">
    <header><h2>{frame?.at.label ?? "…"}</h2>
      {frame && <span class="muted">{frame.health ?? "?"} 血{frame.level !== null && ` · ${frame.level} 级`}{frame.gold !== null && ` · ${frame.gold} 金`}</span>}
      <button onClick={onClose}>关闭</button></header>
    {!frame ? <p class="muted">正在读取…</p> : <>
      <div class="row me"><span class="who">我{frame.lineupId && <small> · {ctx.lineup(frame.lineupId)}</small>}</span><Board units={frame.board} ctx={ctx} /></div>
      {frame.todo.length > 0 && <p><span class="muted">引擎说</span> {frame.todo.join("；")}</p>}
      {frame.coach.filter((c) => c.directive).map((c, i) => <p key={i}><span class="muted">教练说</span> {c.directive}</p>)}
      {frame.opponents?.map((o) => <div key={o.n} class="row"><span class="who">{ctx.who(o.n)}<small> · {o.health} 血</small></span><Board units={o.board} ctx={ctx} /></div>)}
    </>}
  </section>;
}

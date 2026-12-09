// The match page: what to do now, why, and the follow-up box.

import { useLayoutEffect, useState } from "preact/hooks";
import { AUTO_QUESTION, MAX_QUESTION_CHARS, type CatalogUnit, type ClientMessage, type CoachView,
  type LlmSettingsView, type Todo } from "@tft-master/core";
import { lineupName, parseReason, splitNames } from "./format.ts";

function Thinking() {
  const [seconds, setSeconds] = useState(0);
  useLayoutEffect(() => {
    const start = Date.now();
    const timer = setInterval(() => setSeconds(Math.floor((Date.now() - start) / 1000)), 1000);
    return () => clearInterval(timer);
  }, []);
  return <>
    <p class="muted">教练思考中… {seconds} 秒</p>
    <div class="skeleton" aria-hidden="true"><i /><i /></div>
  </>;
}

function Names({ text, units }: { text: string; units: readonly CatalogUnit[] }) {
  return <>{splitNames(text, units).map(({ text: part, unit }, index) =>
    unit ? <span key={index} class={`name c${unit.cost}`}>{part}</span> : part)}</>;
}

/** Why, and the rest: folded while there is a round to play, open in combat. */
function Why({ coach, open }: { coach: CoachView; open: boolean }) {
  const timing = [
    coach.firstTokenSeconds !== null && `首字 ${coach.firstTokenSeconds.toFixed(1)} 秒`,
    coach.totalSeconds !== null && `完成 ${coach.totalSeconds.toFixed(1)} 秒`,
  ].filter(Boolean).join("，");
  if (!coach.reasons.length && !coach.expand && !timing) return null;
  return <details class="why" open={open}>
    <summary>为什么</summary>
    {coach.reasons.length > 0 && <ul class="reasons">
      {coach.reasons.map(parseReason).map(({ text, sources, estimated }, index) => <li key={index}>
        {text}
        {sources.length > 0 && <>{" "}<span class="source">{sources.join("、")}</span></>}
        {estimated && <>{" "}<span class="source estimate">按估算</span></>}
      </li>)}
    </ul>}
    {coach.expand && <p>{coach.expand}</p>}
    {timing && <p class="muted">{timing}</p>}
  </details>;
}

/** What the engine says to do this round: there at once, and never at odds with the plan. */
function Todos({ todo }: { todo: readonly Todo[] }) {
  return todo.length > 0 && <ul class="todo" aria-label="这回合">{todo.map(({ kind, text }) => <li key={text} class={kind}>{text}</li>)}</ul>;
}

/** The engine's first word, while the coach has none for this round. */
function EngineHeadline({ todo }: { todo: readonly Todo[] }) {
  const [first, ...rest] = todo;
  return first ? <><h1 class={`engine ${first.kind}`}>{first.text}</h1><Todos todo={rest} /></> : null;
}

function Answer({ coach, units, round, todo, planning, onRetry, onRoute }: {
  coach: CoachView;
  units: readonly CatalogUnit[];
  round: string | null;
  todo: readonly Todo[];
  planning: boolean;
  onRetry: (() => void) | null;
  onRoute: ((lineupId: string) => void) | null;
}) {
  const followUp = coach.question !== AUTO_QUESTION;
  const earlier = coach.label !== null && coach.label !== round;
  // Until the coach has something for this round, the engine speaks.
  const engine = todo.length > 0 && (!coach.directive || (earlier && !followUp));
  return <>
    {engine && <EngineHeadline todo={todo} />}
    {(followUp || earlier) && <p class="muted context">
      {earlier && `${coach.label} 的建议`}{earlier && followUp && "，"}{followUp && `你问：${coach.question}`}
      {engine && earlier && coach.directive && `：${coach.directive}`}
    </p>}
    {coach.status === "thinking" && <Thinking key={coach.id} />}
    {engine ? null : coach.directive
      ? <><h1 class={[...coach.directive].length > 30 ? "long" : ""} aria-live="polite">
          <Names text={coach.directive} units={units} /></h1><Todos todo={todo} /></>
      : coach.status === "streaming" && <p class="muted">{coach.text.split("\n", 1)[0]}</p>}
    {coach.status === "rewriting" && <p class="tag">引擎发现问题，正在重写…</p>}
    {coach.quick && <p class="tag">思考太久，这是快速回答</p>}
    {coach.rewritten && <p class="tag">已按引擎校验重写</p>}
    {coach.problems.length > 0 && <ul class="problems">
      {coach.problems.map(({ message }, index) => <li key={index}>{message}</li>)}
    </ul>}
    {coach.error && <p class="error">教练出错：{coach.error}</p>}
    {coach.status === "error" && onRetry && <button class="retry" onClick={onRetry}>再问一次</button>}
    {coach.route && onRoute && !earlier && <button class="retry"
      onClick={() => onRoute(coach.route!.lineupId)}>改走{lineupName(coach.route.name).short}</button>}
    {!engine && <Why key={`${coach.id}${planning}`} coach={coach} open={!planning} />}
  </>;
}

export function CoachPanel({ coach, settings, units, round, over = null, todo = [], planning = true, onSettings, onRetry, onRoute }: {
  coach: CoachView | null;
  /** The game is over for the player: where they placed, if known. */
  over?: { standing: number | null } | null;
  settings: LlmSettingsView | null;
  units: readonly CatalogUnit[];
  /** Label of the current round; null before a game. */
  round: string | null;
  /** The engine's, for this round. */
  todo?: readonly Todo[];
  /** In a planning phase there is time to act, not to read: the reasons are folded. */
  planning?: boolean;
  onSettings: () => void;
  /** Asks the same question again; null while that is impossible. */
  onRetry: (() => void) | null;
  /** Locks the lineup the coach suggests; null while that is impossible. */
  onRoute: ((lineupId: string) => void) | null;
}) {
  return <section class="directive" aria-label="教练">
    {settings?.configured === false
      ? <>
          <EngineHeadline todo={todo} />
          <p class={todo.length ? "muted context" : ""}>{todo.length ? "教练没设置，只有引擎的建议。" : <b>先设置教练</b>}</p>
          <p class="muted">填好 API Key，教练才能给建议。</p>
          {settings.editable && <button class="primary" onClick={onSettings}>去设置</button>}
        </>
      : over ? <><h1>本局结束{over.standing ? ` · 第 ${over.standing} 名` : ""}</h1>
          <p class="muted">下一局开始后会自动读取。</p></>
      : coach ? <Answer coach={coach} units={units} round={round} todo={todo} planning={planning} onRetry={onRetry} onRoute={onRoute} />
      : round && todo.length ? <EngineHeadline todo={todo} />
      : round
        ? <><h1>等待教练</h1>
            <p class="muted">{settings?.autoAsk === false ? "自动提问已关闭，在下面问一句。" : "下个备战阶段会自动给出建议。"}</p></>
        : <><h1>等待对局</h1><p class="muted">进入对局后会自动读取，不用操作。</p></>}
  </section>;
}

export function Composer({ enabled, send }: { enabled: boolean; send: (message: ClientMessage) => void }) {
  const [question, setQuestion] = useState("");
  function ask() {
    const trimmed = question.trim();
    if (!enabled || !trimmed) return;
    send({ type: "ask", question: trimmed });
    setQuestion("");
  }
  return <div class="composer">
    <input aria-label="追问教练" placeholder="追问教练" maxLength={MAX_QUESTION_CHARS} disabled={!enabled}
      value={question} onInput={(event) => setQuestion(event.currentTarget.value)}
      onKeyDown={(event) => {
        if (event.key === "Enter" && !event.isComposing && event.keyCode !== 229) ask();
      }} />
    <button disabled={!enabled} onClick={ask}>问</button>
  </div>;
}

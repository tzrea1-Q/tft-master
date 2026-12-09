// The plan for the game and what to do this round (issue 23): the engine's, so
// it is there before the coach has thought.

import type { Advice, GuideView, ManualAction, StateView } from "@tft-master/core";
import { lineupName } from "./format.ts";

const STATUS = { open: "", leaning: "倾向", settled: "已定", locked: "已锁定" };

export function PlanPanel({ view, advice, guide, disabled, act }: {
  view: StateView;
  advice: Advice;
  /** The plan's. */
  guide: GuideView | undefined;
  disabled: boolean;
  act: (action: ManualAction) => void;
}) {
  const { plan, todo, matches } = advice;
  if (!view.round || (!plan.lineupId && !matches.length && !todo.length)) return null;
  const stage = Number(view.round.label?.split("-")[0]);
  const say = guide?.notes.filter(({ stages }) => stages && stage >= stages[0] && stage <= stages[1]) ?? [];
  return <section class="plan" aria-label="计划">
    {plan.name !== null ? <>
      <p class="route"><b>{lineupName(plan.name).short}</b>
        <span class="muted">{[plan.tempo, STATUS[plan.status]].filter(Boolean).join(" · ")}</span></p>
      {plan.changedFrom !== null && <p class="changed">从{lineupName(plan.changedFrom).short}改走这套</p>}
      {plan.next !== null && <p>下一步：{plan.next}</p>}
      {say.length > 0 && <details class="say"><summary>攻略怎么说</summary>{say.map(({ title, text }) => <p key={title}><b>{title}</b> {text}</p>)}</details>}
    </> : matches.length > 0 && <>
      <p class="muted">还没定阵容，可以走：</p>
      <ul class="routes">{matches.map(({ lineupId, name }) => <li key={lineupId}>
        <button class="lock" disabled={disabled} aria-label={`走${lineupName(name).short}`}
          onClick={() => act({ kind: "lockLineup", lineupId })}>{lineupName(name).short}</button>
      </li>)}</ul>
    </>}
    {todo.length > 0 && <ul class="todo" aria-label="这回合">{todo.map(({ kind, text }) => <li key={text} class={kind}>{text}</li>)}</ul>}
  </section>;
}

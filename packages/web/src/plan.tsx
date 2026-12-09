// The plan for the game and what to do this round (issue 23): the engine's, so
// it is there before the coach has thought.

import type { Advice, GuideView, ManualAction, StateView } from "@tft-master/core";
import { lineupName } from "./format.ts";

const STATUS = { open: "", leaning: "倾向", settled: "已定", locked: "已锁定" };

export function PlanPanel({ view, advice, guide, planning, disabled, act }: {
  view: StateView;
  advice: Advice;
  /** The plan's. */
  guide: GuideView | undefined;
  /** In a planning phase what the guide says is folded; there is time to read it in combat. */
  planning: boolean;
  disabled: boolean;
  act: (action: ManualAction) => void;
}) {
  const { plan, matches, moments } = advice;
  if (!view.round || (!plan.lineupId && !matches.length)) return null;
  // The roll card says what the next step would.
  const next = moments.some((m) => m.kind === "roll") ? null : plan.next;
  const stage = Number(view.round.label?.split("-")[0]);
  const say = guide?.notes.filter(({ stages }) => stages && stage >= stages[0] && stage <= stages[1]) ?? [];
  return <section class="plan" aria-label="计划">
    {plan.name !== null ? <>
      <p class="route"><b>{lineupName(plan.name).short}</b>
        <span class="muted">{[plan.tempo, STATUS[plan.status]].filter(Boolean).join(" · ")}</span></p>
      {plan.changedFrom !== null && <p class="changed">从{lineupName(plan.changedFrom).short}改走这套</p>}
      {next !== null && <p>下一步：{next}</p>}
      {say.length > 0 && <details class="say" open={!planning} key={String(planning)}><summary>攻略怎么说</summary>{say.map(({ title, text }) => <p key={title}><b>{title}</b> {text}</p>)}</details>}
    </> : matches.length > 0 && <>
      <p class="muted">还没定阵容，可以走：</p>
      <ul class="routes">{matches.map(({ lineupId, name }) => <li key={lineupId}>
        <button class="lock" disabled={disabled} aria-label={`走${lineupName(name).short}`}
          onClick={() => act({ kind: "lockLineup", lineupId })}>{lineupName(name).short}</button>
      </li>)}</ul>
    </>}
  </section>;
}

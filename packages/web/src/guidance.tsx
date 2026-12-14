// The guide laid out through the game, and the lineups to choose from before one
// is settled on (issue 30, S40). The engine's, so they are there at once.

import { useState } from "preact/hooks";
import type { Advice, Candidate, CatalogUnit, Check, GuideView, ManualAction, RoadStep, StepKey } from "@tft-master/core";
import { lineupName } from "./format.ts";
import { Grade } from "./guide.tsx";
import { Portrait, unitName } from "./unit.tsx";

const STEPS: Record<StepKey, { name: string; notes: string[] }> = {
  opening: { name: "开局", notes: ["开局条件", "开局留牌"] },
  early: { name: "前期", notes: ["前期"] },
  middle: { name: "中期", notes: ["中期"] },
  roll: { name: "大搜", notes: ["搜牌"] },
  formed: { name: "成型", notes: ["稳血或升 9", "收尾"] },
};

const mark = (met: boolean | null) => (met === null ? "·" : met ? "✓" : "✗");

function Checks({ checks }: { checks: readonly Check[] }) {
  return <ul class="checks">{checks.map((c, i) => <li key={i} class={c.met === null ? "unknown" : c.met ? "met" : "unmet"}>
    <span aria-hidden="true">{mark(c.met)}</span>{c.text}</li>)}</ul>;
}

function Step({ step, guide, byId }: { step: RoadStep; guide: GuideView | undefined; byId: ReadonlyMap<string, CatalogUnit> }) {
  const notes = guide?.notes.filter((n) => STEPS[step.key].notes.includes(n.title)) ?? [];
  const empty = !step.units.length && !step.levels.length && !step.checks.length && !notes.length;
  return <div class="step">
    {step.units.length > 0 && <ul class="units">{step.units.map((u) => <li key={u.unitId}>
      <Portrait id={u.unitId} unit={byId.get(u.unitId)} look={u.owned ? undefined : "missing"} />
    </li>)}</ul>}
    {step.levels.length > 0 && <ul class="checks">{step.levels.map((l) => <li key={l.level} class={l.reached === null ? "unknown" : l.reached ? "met" : "unmet"}>
      <span aria-hidden="true">{mark(l.reached)}</span>{l.round} 升 {l.level} 级</li>)}</ul>}
    {step.checks.length > 0 && <Checks checks={step.checks} />}
    {notes.map((n) => <details key={n.title} class="say"><summary>{n.title}</summary><p>{n.text}</p></details>)}
    {empty && <p class="muted">攻略没写这一步。</p>}
  </div>;
}

/** The guide's way through the game; the step the game is at is open, the others a tap away. */
export function Roadmap({ advice, guide, byId }: { advice: Advice; guide: GuideView | undefined; byId: ReadonlyMap<string, CatalogUnit> }) {
  const map = advice.roadmap;
  const now = map?.steps.find((s) => s.state === "now")?.key ?? null;
  const [picked, pick] = useState<{ now: StepKey | null; key: StepKey } | null>(null);
  if (!map) return null;
  // A step picked by hand gives way when the game moves on to the next.
  const key = picked?.now === now ? picked.key : now;
  const step = map.steps.find((s) => s.key === key) ?? map.steps[0]!;
  const core = guide?.notes.find((n) => n.title === "核心");
  return <div class="roadmap" aria-label="路线">
    <ol class="steps">{map.steps.map((s) => <li key={s.key} class={`step-${s.state}`}>
      <button aria-pressed={s.key === step.key} aria-label={`${STEPS[s.key].name}，${s.from} 起`} onClick={() => pick({ now, key: s.key })}>
        {STEPS[s.key].name}<small>{s.from}</small>
      </button>
    </li>)}</ol>
    <Step step={step} guide={guide} byId={byId} />
    {map.exits.length > 0 && <ul class="exits" aria-label="退路">{map.exits.map((e, i) => <li key={i} class={e.holds ? "holds" : undefined}>
      {e.holds ? "现在成立：" : "退路："}{e.text}</li>)}</ul>}
    {core && <details class="say"><summary>这套的思路</summary><p>{core.text}</p></details>}
  </div>;
}

const DAMAGE = { ad: "物理", ap: "法系" } as const;

/** The few lineups most worth heading for, side by side, to pick or lock one. */
export function Compare({ advice, guides, byId, locked, disabled, act }: {
  advice: Advice; guides: readonly GuideView[]; byId: ReadonlyMap<string, CatalogUnit>; locked: string | null; disabled: boolean;
  act: (action: ManualAction) => void;
}) {
  if (!advice.compare.length) return null;
  const card = (c: Candidate) => {
    const guide = guides.find((g) => g.id === c.lineupId);
    const name = lineupName(guide?.name ?? c.lineupId).short;
    const target = advice.plan.lineupId === c.lineupId;
    return <li key={c.lineupId} class={target ? "target" : undefined} aria-label={name}>
      <header><Grade grade={guide?.grade ?? null} /><b>{name}</b><span class="score">{c.score}</span></header>
      {guide?.tempo && <p class="muted">{guide.tempo}</p>}
      <p>弈子 {c.have}/{c.total}{c.carries.map((k) => ` · ${unitName(k.unitId, byId.get(k.unitId))} ${Math.min(k.have, k.want)}/${k.want} 张`).join("")}</p>
      {c.damage && <p class={c.damage.agrees === false ? "unmet" : undefined}>{DAMAGE[c.damage.kind]}装{c.damage.agrees === null ? "" : c.damage.agrees ? "，和手上的一致" : "，和手上的不一致"}</p>}
      {c.checks.length > 0 && <Checks checks={c.checks} />}
      {c.reasons.length > 0 && <p class="muted">{c.reasons.join(" · ")}</p>}
      <div class="actions">
        <button disabled={disabled || target} onClick={() => act({ kind: "pickLineup", lineupId: c.lineupId })}>{target ? "目标" : "选这套"}</button>
        <button class="lock" aria-pressed={locked === c.lineupId} disabled={disabled}
          onClick={() => act({ kind: "lockLineup", lineupId: locked === c.lineupId ? null : c.lineupId })}>{locked === c.lineupId ? "已锁" : "锁定"}</button>
      </div>
    </li>;
  };
  return <section class="compare" aria-label="候选阵容">
    <h3>定阵：候选对比</h3>
    <ul>{advice.compare.map(card)}</ul>
  </section>;
}

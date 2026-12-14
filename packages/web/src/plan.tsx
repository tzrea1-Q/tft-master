// The plan for the game and how much each lineup is worth heading for (issues
// 23, 24): the engine's, so it is there before the coach has thought.

import type { Advice, CatalogItem, CatalogUnit, GuideView, ManualAction, RecommendedRoute, StateView } from "@tft-master/core";
import { lineupName } from "./format.ts";
import { Compare, Roadmap } from "./guidance.tsx";

/** Until the big roll the recommendations are what to decide by; after it they fold away. */
const DECIDING_UNTIL = 3;

const DIRECTION = { ad: "物理", ap: "法系" } as const;

export function PlanPanel({ view, advice, guide, guides = [], byId = new Map(), items = [], planning, disabled, act }: {
  /** All of the library's, for the lineups compared. */
  guides?: readonly GuideView[];
  byId?: ReadonlyMap<string, CatalogUnit>;
  view: StateView;
  advice: Advice;
  /** To name what the item bench holds. */
  items?: readonly CatalogItem[];
  /** The plan's. */
  guide: GuideView | undefined;
  /** In a planning phase what the guide says is folded; there is time to read it in combat. */
  planning: boolean;
  disabled: boolean;
  act: (action: ManualAction) => void;
}) {
  const { plan, moments, recommend } = advice;
  const any = recommend.reroll.length + recommend.fast.length > 0;
  if (!view.round || (!plan.lineupId && !any)) return null;
  // The roll card says what the next step would.
  const next = moments.some((m) => m.kind === "roll") ? null : plan.next;
  const stage = Number(view.round.label?.split("-")[0]);
  const say = guide?.notes.filter(({ stages }) => stages && stage >= stages[0] && stage <= stages[1]) ?? [];
  const locked = plan.status === "locked";
  const list = any && <Recommend advice={advice} held={held(view.items, items)} locked={view.lockedLineup} disabled={disabled} act={act} />;
  return <section class="plan" aria-label="计划">
    {plan.name !== null && <>
      <p class="route"><b>{lineupName(plan.name).short}</b>
        <span class="muted">{[plan.tempo, locked ? "已锁定" : "目标"].filter(Boolean).join(" · ")}</span></p>
      {plan.changedFrom !== null && <p class="changed">从{lineupName(plan.changedFrom).short}改走这套</p>}
      {next !== null && <p>下一步：{next}</p>}
      {advice.roadmap ? <Roadmap advice={advice} guide={guide} byId={byId} />
        : say.length > 0 && <details class="say" open={!planning} key={String(planning)}><summary>攻略怎么说</summary>{say.map(({ title, text }) => <p key={title}><b>{title}</b> {text}</p>)}</details>}
    </>}
    {advice.compare.length > 0 && <Compare advice={advice} guides={guides} byId={byId} locked={view.lockedLineup} disabled={disabled} act={act} />}
    {list && (stage <= DECIDING_UNTIL && !locked && !advice.compare.length ? list : <details class="say"><summary>推荐度</summary>{list}</details>)}
  </section>;
}

/** Going for three stars and levelling, each its best few; tap a name to head for it, or lock it. */
function Recommend({ advice, held, locked, disabled, act }: {
  advice: Advice; held: Held[]; locked: string | null; disabled: boolean; act: (action: ManualAction) => void;
}) {
  const { reroll, fast, direction } = advice.recommend;
  const way = direction.kind && DIRECTION[direction.kind];
  const row = (r: RecommendedRoute) => {
    const name = lineupName(r.name).short;
    const target = advice.plan.lineupId === r.lineupId;
    return <li key={r.lineupId} class={target ? "target" : undefined}>
      <button class="pick" disabled={disabled || target} aria-label={`选${name}`} onClick={() => act({ kind: "pickLineup", lineupId: r.lineupId })}>
        <b>{name}</b><span class="score" aria-label={`推荐度 ${r.score}`}>{r.score}</span>
      </button>
      <span class="why muted">{r.reasons.join(" · ")}</span>
      <button class="lock" aria-pressed={locked === r.lineupId} disabled={disabled} aria-label={`${locked === r.lineupId ? "解锁" : "锁定"}${name}`}
        onClick={() => act({ kind: "lockLineup", lineupId: locked === r.lineupId ? null : r.lineupId })}>{locked === r.lineupId ? "已锁" : "锁定"}</button>
    </li>;
  };
  return <div class="recommend">
    {reroll.length > 0 && <><h3>追三星</h3><ul>{reroll.map(row)}</ul></>}
    {fast.length > 0 && <><h3>过渡{way ? ` · ${way}` : ""}{direction.ad + direction.ap > 0 && <span class="muted">（物理装 {direction.ad} · 法系装 {direction.ap}）</span>}</h3>
      {held.length > 0 && <p class="held" aria-label="装备栏"><span class="muted">装备栏</span>{held.map(({ item, count }) =>
        <span key={item.id} class="item" title={item.name}>
          {item.image ? <img src={item.image} alt={item.name} /> : item.name}{count > 1 && <small>×{count}</small>}
        </span>)}</p>}
      <ul>{fast.map(row)}</ul></>}
  </div>;
}

interface Held {
  item: CatalogItem;
  count: number;
}

/** What the screen saw on the item bench, one entry per item with how many. */
function held(ids: readonly string[] | null, items: readonly CatalogItem[]): Held[] {
  const byId = new Map(items.map((i) => [i.id, i]));
  const counts = new Map<string, number>();
  for (const id of ids ?? []) counts.set(id, (counts.get(id) ?? 0) + 1);
  return [...counts].flatMap(([id, count]) => {
    const item = byId.get(id);
    return item ? [{ item, count }] : [];
  });
}

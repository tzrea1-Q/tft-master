// The lineup the plan heads for, always at hand while there is one (issue 30,
// S39): where its units stand, the items they want, and the augments it takes.
// The tab follows the moment: augments in their rounds, items at the carousel,
// the board otherwise; one picked by hand holds until the round is over.

import { useState } from "preact/hooks";
import type { Advice, Catalog, CatalogUnit, GearState, GuideView, ManualAction, StateView } from "@tft-master/core";
import { AugmentPicker } from "./augments.tsx";
import { FORMATION_HINT, FormationMap } from "./formation.tsx";
import { Augments, Items } from "./guide.tsx";
import { WithAugment } from "./lineup.tsx";
import { ItemIcon, Portrait, unitName } from "./unit.tsx";

const TABS = { board: "站位", items: "装备", augments: "海克斯" } as const;
type Tab = keyof typeof TABS;

/** Until the fourth stage the board on the way there is the one to stand by, if the guide says where. */
const EARLY_UNTIL = 4;

const STATES: Record<GearState, string> = { on: "已装上", ready: "现在能合", half: "差一件", none: "还没有" };

export function defaultTab(advice: Advice): Tab {
  if (advice.moments.some((m) => m.kind === "augment")) return "augments";
  if (advice.moments.some((m) => m.kind === "carousel")) return "items";
  return "board";
}

interface Props {
  view: StateView;
  advice: Advice;
  guide: GuideView;
  catalog: Catalog | undefined;
  byId: ReadonlyMap<string, CatalogUnit>;
  disabled: boolean;
  act: (action: ManualAction) => void;
}

export function TargetCard(props: Props) {
  const { view, advice } = props;
  const round = view.round?.label ?? "";
  const [picked, pick] = useState<{ round: string; tab: Tab } | null>(null);
  const tab = picked?.round === round ? picked.tab : defaultTab(advice);
  return <section class="target block" aria-label="目标阵容">
    <header>
      <h2>目标阵容</h2>
      <div class="switch" role="tablist" aria-label="看哪一样">
        {(Object.keys(TABS) as Tab[]).map((t) => <button key={t} role="tab" aria-selected={tab === t} aria-pressed={tab === t}
          onClick={() => pick({ round, tab: t })}>{TABS[t]}</button>)}
      </div>
    </header>
    {tab === "board" ? <Board {...props} /> : tab === "items" ? <Gear {...props} /> : <AugmentsTab {...props} />}
  </section>;
}

/** A longer note is folded to its first words: the card is for a glance. */
const LONG = 60;

function Note({ guide, title }: { guide: GuideView; title: string }) {
  const text = guide.notes.find((n) => n.title === title)?.text;
  if (!text) return null;
  if (text.length <= LONG) return <p class="note"><b>{title}</b> {text}</p>;
  return <details class="note"><summary><b>{title}</b> {text.slice(0, LONG - 20)}…</summary><p>{text}</p></details>;
}

function Board({ view, guide, catalog, byId }: Props) {
  const stage = Number(view.round?.label?.split("-")[0]) || 0;
  const placed = (units: GuideView["late"]) => units.flatMap(({ at, ...u }) => (at ? [{ ...u, ...at }] : []));
  const hasEarly = placed(guide.early).length > 0;
  const [chosen, choose] = useState<"early" | "late" | null>(null);
  const which = chosen ?? (hasEarly && stage < EARLY_UNTIL ? "early" : "late");
  const units = guide[which];
  const fielded = new Set(view.board?.units.map((u) => u.unitId));
  const bench = new Set(view.bench.map((u) => u.unitId));
  const look = (id: string) => (fielded.has(id) ? undefined : bench.has(id) ? "maybe" as const : "missing" as const);
  return <>
    {hasEarly && <div class="switch" role="group" aria-label="阶段">
      {(["early", "late"] as const).map((s) => <button key={s} aria-pressed={which === s} onClick={() => choose(s)}>{s === "early" ? "前期" : "成型"}</button>)}
    </div>}
    {placed(units).length
      ? <FormationMap units={placed(units)} fielded={fielded} bench={bench} byId={byId} catalog={catalog} />
      : <><ul class="units">{units.map((u) => <li key={u.unitId}><Portrait id={u.unitId} unit={byId.get(u.unitId)} look={look(u.unitId)} /></li>)}</ul>
          <p class="muted">攻略没写站位。</p></>}
    <p class="muted">虚线框是还没上场的，淡的是还没有的。{placed(units).length ? FORMATION_HINT : ""}</p>
    <Note guide={guide} title="站位" />
  </>;
}

function Gear({ advice, guide, catalog, byId }: Props) {
  const gear = advice.gear;
  const items = new Map(catalog?.items.map((i) => [i.id, i]));
  const name = (id: string) => items.get(id)?.name ?? id;
  if (!gear) return <><p class="muted">攻略没写装备。</p><Note guide={guide} title="装备" /></>;
  const others = new Map(guide.gear.map((g) => [g.unitId, g]));
  return <>
    {!gear.seen && <p class="muted">还没看到装备栏，先列攻略的方案。</p>}
    <ul class="gear-plan">{gear.units.map((u) => {
      const more = others.get(u.unitId);
      const extra = more && (more.sets.length > 1 || more.artifacts.length + more.radiants.length + more.emblems.length > 0);
      return <li key={u.unitId}>
        <Portrait id={u.unitId} unit={byId.get(u.unitId)} />
        <div>
          <b>{unitName(u.unitId, byId.get(u.unitId))}</b>{u.carry && <span class="tag">主 C</span>}
          <ul class="planned">{u.items.map((i, k) => <li key={k} class={gear.seen || i.state === "on" ? i.state : "planned-only"}>
            <ItemIcon id={i.itemId} item={items.get(i.itemId)} />
            <span>{name(i.itemId)}</span>
            {gear.seen || i.state === "on" ? <span class="state">{STATES[i.state]}{i.missing.length > 0 && i.state !== "none" ? `，缺${i.missing.map(name).join("、")}` : ""}</span> : null}
          </li>)}</ul>
          {extra && <details class="more"><summary>其他方案</summary><ul class="gear"><Items gear={more} catalog={catalog} byId={byId} /></ul></details>}
        </div>
      </li>;
    })}</ul>
    <Note guide={guide} title="装备" />
  </>;
}

function AugmentsTab({ view, advice, guide, catalog, disabled, act }: Props) {
  const take = { taken: view.augments, disabled, act };
  const rows = ([["必须有", guide.needsAugment], ["首选", guide.augments.recommended], ["备选", guide.augments.alternatives]] as const)
    .filter(([, ids]) => ids.length);
  const avoid = guide.augments.avoid ?? [];
  return <>
    {rows.length || avoid.length ? <dl class="picks-by">
      {rows.map(([title, ids]) => <div key={title}><dt>{title}</dt><dd><Augments ids={ids} catalog={catalog} take={take} /></dd></div>)}
      {avoid.length > 0 && <div class="avoid"><dt>避开</dt><dd><Augments ids={avoid} catalog={catalog} /></dd></div>}
    </dl> : <p class="muted">攻略没写海克斯。</p>}
    <Note guide={guide} title="海克斯" />
    <p class="muted">拿了哪个就点一下，推荐度会跟着变。</p>
    <AugmentPicker catalog={catalog} taken={view.augments} disabled={disabled} act={act} />
    <WithAugment advice={advice} augments={catalog?.augments ?? {}} disabled={disabled} act={act} />
  </>;
}

// Cards for the moments of a game (issue 23). The engine's, so they are there as
// planning begins, before the coach has thought.

import type { ComponentChildren } from "preact";
import type { Advice, Catalog, CatalogUnit, ManualAction } from "@tft-master/core";
import { lineupName, oddsText } from "./format.ts";
import { WithAugment } from "./lineup.tsx";
import { ItemIcon, unitName } from "./unit.tsx";

type Moment = Advice["moments"][number];
type MomentOf<K extends Moment["kind"]> = Extract<Moment, { kind: K }>;

interface Names {
  catalog: Catalog | undefined;
  byId: ReadonlyMap<string, CatalogUnit>;
}

function Card({ title, children }: { title: string; children: ComponentChildren }) {
  return <section class="moment" aria-label={title}><h2>{title}</h2>{children}</section>;
}

const TIERS: Record<number, string> = { 1: "银", 2: "金", 3: "彩" };

function Augments({ ids, catalog }: { ids: readonly string[]; catalog: Catalog | undefined }) {
  return <ul class="augments">{ids.map((id) => {
    const augment = catalog?.augments[id];
    return augment && <li key={id} class={`tier${augment.tier}`} title={TIERS[augment.tier]}>{augment.name}</li>;
  })}</ul>;
}

function Augment({ moment, planned, catalog, children }: {
  moment: MomentOf<"augment">; planned: boolean; catalog: Catalog | undefined; children: ComponentChildren;
}) {
  const [plan] = moment.routes;
  // What several of the routes want commits to none of them.
  const all = moment.routes.flatMap((r) => r.first);
  const shared = [...new Set(all.filter((id, i) => all.indexOf(id) !== i))];
  const rows = planned && plan ? [["首选", plan.first], ["备选", plan.others]] as const
    : [["都合适", shared] as const, ...moment.routes.map((r) => [lineupName(r.name).short, r.first.filter((id) => !shared.includes(id))] as const)];
  return <Card title={planned ? "选海克斯，有就拿" : "选海克斯，看想走哪套"}>
    <dl class="picks-by">{rows.filter(([, ids]) => ids.length).map(([name, ids]) => <div key={name}>
      <dt>{name}</dt><dd><Augments ids={ids} catalog={catalog} /></dd>
    </div>)}</dl>
    {children}
  </Card>;
}

function Carousel({ moment, catalog, byId }: { moment: MomentOf<"carousel"> } & Names) {
  const items = new Map(catalog?.items.map((i) => [i.id, i]));
  const name = (id: string) => items.get(id)?.name ?? id;
  return <Card title="选秀先抢">
    <ol class="grab">{moment.components.map(({ itemId, makes }) => <li key={itemId}>
      <ItemIcon id={itemId} item={items.get(itemId)} /><b>{name(itemId)}</b>
      {makes && <span class="muted">{unitName(makes.unitId, byId.get(makes.unitId))}的{name(makes.itemId)}</span>}
    </li>)}</ol>
  </Card>;
}

function Roll({ moment, byId }: { moment: MomentOf<"roll"> } & Names) {
  const { units, level, levelFirst, fallback } = moment;
  const name = (id: string) => unitName(id, byId.get(id));
  return <Card title={levelFirst ? `升 ${level} 级，然后搜牌` : `在 ${level} 级搜牌`}>
    <p>{units.filter((u) => u.unlock === null).map((u) => `${name(u.unitId)} ${u.star}★`).join("、")}就停</p>
    <ul class="needs">{units.map(({ unitId, missing, odds, unlock }) => <li key={unitId}>
      <b>{name(unitId)}</b> 差 {missing} 张<span class="muted">{unlock ? `，要先解锁：${unlock}` : odds ? `，${oddsText(odds, missing)}` : "，这个等级搜不到"}</span>
    </li>)}</ul>
    {fallback !== null && <p class="muted">搜不到，再看{lineupName(fallback).short}</p>}
    <p class="muted">按卡池没被别人拿走估算，实际只会更难搜。</p>
  </Card>;
}

export function Moments({ advice, catalog, byId, disabled, act }: {
  advice: Advice;
  disabled: boolean;
  act: (action: ManualAction) => void;
} & Names) {
  return <>{advice.moments.map((moment) => {
    switch (moment.kind) {
      case "augment":
        return <Augment key="augment" moment={moment} planned={advice.plan.lineupId !== null} catalog={catalog}>
          <WithAugment advice={advice} augments={catalog?.augments ?? {}} disabled={disabled} act={act} />
        </Augment>;
      case "carousel":
        return <Carousel key="carousel" moment={moment} catalog={catalog} byId={byId} />;
      case "roll":
        return <Roll key="roll" moment={moment} catalog={catalog} byId={byId} />;
    }
  })}</>;
}

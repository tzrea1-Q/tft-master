// How close the board is to the lineups the engine matched.

import type { Advice, Catalog, CatalogUnit, ManualAction, StateView } from "@tft-master/core";
import { FormationMap } from "./formation.tsx";
import { lineupName, oddsText } from "./format.ts";
import { Portrait, unitName } from "./unit.tsx";

type Match = Advice["matches"][number];

interface LineupProps {
  match: Match;
  view: StateView;
  byId: ReadonlyMap<string, CatalogUnit>;
  names?: boolean;
}

function Units({ match, view, byId, names }: LineupProps) {
  const star = (id: string) => Math.max(0, ...(view.board?.units ?? []).filter((p) => p.unitId === id).map((p) => p.star));
  const benched = new Set(view.bench.map((unit) => unit.unitId));
  return <ul class={`units${names ? " named" : ""}`}>
    {[...match.have, ...match.missing].map((id) => {
      const have = match.have.includes(id);
      const look = have ? undefined : benched.has(id) ? "maybe" : "missing";
      const name = unitName(id, byId.get(id));
      return <li key={id} aria-label={look === "missing" ? `${name}，还缺` : look === "maybe" ? `${name}，可能在备战席` : name}>
        <Portrait id={id} unit={byId.get(id)} star={star(id) || undefined} look={look} />
        {names && <span class="label">{name}</span>}
      </li>;
    })}
  </ul>;
}

export function LineupProgress(props: LineupProps) {
  const { match } = props;
  const total = match.have.length + match.missing.length;
  return <section class="block">
    <header><h2>{lineupName(match.name).short}{props.view.lockedLineup === match.lineupId && <span class="tag">已锁定</span>}</h2>
      <span class="muted">{match.missing.length ? `${match.have.length} / ${total}，还缺 ${match.missing.length} 个` : "已成型"}</span>
    </header>
    <Units {...props} />
  </section>;
}

function Needs({ advice, level, byId }: { advice: Advice; level: number | undefined; byId: ReadonlyMap<string, CatalogUnit> }) {
  const needs = [...advice.needs].sort((a, b) => a.star - b.star);
  if (!needs.length) return null;
  return <details class="more">
    <summary>还差什么{level !== undefined && `（${level} 级时）`}</summary>
    <ul class="needs">{needs.map(({ unitId, star, missing, odds, unlock }) => <li key={unitId}>
      <b>{unitName(unitId, byId.get(unitId))}</b> {star === 1 ? "还没有" : `差 ${missing} 张到 ${star}★`}
      {unlock ? <span class="muted">，要先解锁：{unlock}</span>
        : odds ? <span class="muted">，{oddsText(odds, missing)}</span>
        : level !== undefined && <span class="muted">，这个等级搜不到</span>}
    </li>)}</ul>
    <p class="muted">按卡池没被别人拿走估算，实际只会更难搜。</p>
  </details>;
}

/** For a player who took an augment that a lineup hangs on: the assistant cannot see that. */
export function WithAugment({ advice, augments, disabled, act }: {
  advice: Advice; augments: Catalog["augments"]; disabled: boolean; act: (action: ManualAction) => void;
}) {
  if (!advice.withAugment.length) return null;
  return <details class="block more">
    <summary>拿到专属海克斯了？</summary>
    <ul class="exclusive">{advice.withAugment.map(({ lineupId, name, augmentIds }) => <li key={lineupId}>
      <span><b>{augmentIds.map((id) => augments[id]?.name ?? id).join(" / ")}</b> <span class="muted">{lineupName(name).short}</span></span>
      <button class="lock" aria-label={`锁定${lineupName(name).short}`} disabled={disabled}
        onClick={() => act({ kind: "lockLineup", lineupId })}>锁定</button>
    </li>)}</ul>
  </details>;
}

export function LineupPage({ view, advice, byId, catalog, disabled, act }: {
  view: StateView | undefined;
  advice: Advice | undefined;
  catalog: Catalog | undefined;
  byId: ReadonlyMap<string, CatalogUnit>;
  disabled: boolean;
  act: (action: ManualAction) => void;
}) {
  const exclusive = view && advice && <WithAugment advice={advice} augments={catalog?.augments ?? {}} disabled={disabled} act={act} />;
  if (!view || !advice?.matches.length) return <><section class="block"><p class="muted">上场弈子后，这里会列出最接近的阵容。</p></section>{exclusive}</>;
  const traits = advice.traits.filter((trait) => trait.active > 0);
  return <>
    {advice.matches.map((match, index) => {
      const { short, detail } = lineupName(match.name);
      const total = match.have.length + match.missing.length;
      const locked = view.lockedLineup === match.lineupId;
      return <section class="block" key={match.lineupId}>
        <header><h2>{short} <span class="muted">{match.have.length} / {total}</span>
            {index === 1 && advice.plan.lineupId !== null && <span class="tag">备选</span>}</h2>
          <button class="lock" aria-pressed={locked} aria-label={`锁定${short}`} disabled={disabled}
            onClick={() => act({ kind: "lockLineup", lineupId: locked ? null : match.lineupId })}>{locked ? "已锁定" : "锁定"}</button>
        </header>
        {detail && <p class="muted">{detail}</p>}
        <div class="meter" aria-hidden="true"><i style={{ width: `${match.ratio * 100}%` }} /></div>
        <Units match={match} view={view} byId={byId} names={index === 0} />
        {index === 0 && <Needs advice={advice} level={view.level?.value} byId={byId} />}
        {index === 0 && advice.formation && <details class="more"><summary>站位</summary>
          <FormationMap advice={advice} byId={byId} catalog={catalog} /></details>}
      </section>;
    })}
    {exclusive}
    {traits.length > 0 && <section class="block">
      <header><h2>已激活羁绊</h2></header>
      <ul class="traits">{traits.map((trait) => {
        const next = trait.tiers.find((tier) => tier > trait.count);
        return <li key={trait.traitId}><b>{trait.count}</b> {trait.name}
          {next !== undefined && <span class="muted"> 下一档 {next}</span>}</li>;
      })}</ul>
    </section>}
  </>;
}

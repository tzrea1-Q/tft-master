// How close the board is to the lineups the engine matched.

import type { Advice, CatalogUnit, StateView } from "@tft-master/core";
import { lineupName } from "./format.ts";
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
    <header><h2>{lineupName(match.name).short}</h2>
      <span class="muted">{match.missing.length ? `${match.have.length} / ${total}，还缺 ${match.missing.length} 个` : "已成型"}</span>
    </header>
    <Units {...props} />
  </section>;
}

export function LineupPage({ view, advice, byId }: {
  view: StateView | undefined;
  advice: Advice | undefined;
  byId: ReadonlyMap<string, CatalogUnit>;
}) {
  if (!view || !advice?.matches.length) return <section class="block"><p class="muted">上场弈子后，这里会列出最接近的阵容。</p></section>;
  const traits = advice.traits.filter((trait) => trait.active > 0);
  return <>
    {advice.matches.map((match, index) => {
      const { short, detail } = lineupName(match.name);
      const total = match.have.length + match.missing.length;
      return <section class="block" key={match.lineupId}>
        <header><h2>{short}</h2><span class="muted">{match.have.length} / {total}</span></header>
        {detail && <p class="muted">{detail}</p>}
        <div class="meter" aria-hidden="true"><i style={{ width: `${match.ratio * 100}%` }} /></div>
        <Units match={match} view={view} byId={byId} names={index === 0} />
      </section>;
    })}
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

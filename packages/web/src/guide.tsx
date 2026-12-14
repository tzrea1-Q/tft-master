// A lineup's guide: the boards with where to stand, the codes to paste into the
// game, augments, items and how to play it.

import { useState } from "preact/hooks";
import type { ComponentChildren } from "preact";
import type { Catalog, CatalogUnit, Gear, GuideView, ManualAction } from "@tft-master/core";
import { FORMATION_HINT, FormationMap } from "./formation.tsx";
import { ItemIcon, Portrait, unitName } from "./unit.tsx";

interface Names {
  catalog: Catalog | undefined;
  byId: ReadonlyMap<string, CatalogUnit>;
}

/** Something to open, whose contents are not there until then. */
export function Fold({ summary, children, className = "more" }: { summary: ComponentChildren; children: () => ComponentChildren; className?: string }) {
  const [open, setOpen] = useState(false);
  return <details class={className} open={open}>
    <summary onClick={(event) => { event.preventDefault(); setOpen(!open); }}>{summary}</summary>
    {open && children()}
  </details>;
}

/** On a phone the page is not a secure context, so there is no clipboard API. */
async function copy(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = document.createElement("textarea");
    area.value = text;
    document.body.append(area);
    area.select();
    const copied = document.execCommand("copy");
    area.remove();
    return copied;
  }
}

function CopyCode({ code }: { code: string }) {
  const [said, setSaid] = useState<string | null>(null);
  return <button class="lock" onClick={() => void copy(code).then((ok) => setSaid(ok ? "已复制" : "复制失败"))}>{said ?? "复制阵容码"}</button>;
}

function Board({ guide, fielded, catalog, byId }: { guide: GuideView; fielded: ReadonlySet<string> | null } & Names) {
  const [stage, setStage] = useState<"late" | "early">("late");
  const units = guide[stage];
  const placed = units.flatMap(({ at, ...u }) => (at ? [{ ...u, ...at }] : []));
  const code = guide.codes[stage];
  return <>
    <div class="boards">
      {guide.early.length > 0 && <div class="switch" role="group" aria-label="阶段">
        {(["late", "early"] as const).map((s) => <button key={s} aria-pressed={stage === s} onClick={() => setStage(s)}>{s === "late" ? "后期" : "前期"}</button>)}
      </div>}
      {code && <CopyCode key={code} code={code} />}
    </div>
    {placed.length ? <>
      <FormationMap units={placed} fielded={stage === "late" ? fielded : null} byId={byId} catalog={catalog} />
      <p class="muted">{FORMATION_HINT}</p>
    </> : <ul class="units">{units.map((u) => <li key={u.unitId}><Portrait id={u.unitId} unit={byId.get(u.unitId)} /></li>)}</ul>}
  </>;
}

export function Items({ gear, catalog, byId }: { gear: Gear } & Names) {
  const items = new Map(catalog?.items.map((i) => [i.id, i]));
  const icons = (ids: readonly string[]) => ids.map((id, i) => <ItemIcon key={i} id={id} item={items.get(id)} />);
  const rows = [
    ...gear.sets.map((set, i) => [i ? "备选" : "首选", set] as const),
    ["神器", gear.artifacts] as const, ["光明", gear.radiants] as const, ["转职", gear.emblems] as const,
  ].filter(([, ids]) => ids.length);
  return <li>
    <Portrait id={gear.unitId} unit={byId.get(gear.unitId)} />
    <dl aria-label={`${unitName(gear.unitId, byId.get(gear.unitId))}的装备`}>{rows.map(([kind, ids], i) => <div key={i}><dt>{kind}</dt><dd>{icons(ids)}</dd></div>)}</dl>
  </li>;
}

const TIERS: Record<number, string> = { 1: "银", 2: "金", 3: "彩" };

/** With `take`, each can be tapped to say it was taken, and tapped again to say it was not. */
export function Augments({ ids, catalog, take }: {
  ids: readonly string[];
  catalog: Catalog | undefined;
  take?: { taken: readonly string[]; disabled: boolean; act: (action: ManualAction) => void } | undefined;
}) {
  return <ul class="augments">{ids.map((id) => {
    const augment = catalog?.augments[id];
    if (!augment) return null;
    if (!take) return <li key={id} class={`tier${augment.tier}`} title={TIERS[augment.tier]}>{augment.name}</li>;
    const taken = take.taken.includes(id);
    return <li key={id} class={`tier${augment.tier}`}>
      <button aria-pressed={taken} disabled={take.disabled} title={taken ? "点一下取消" : "拿了就点一下"}
        onClick={() => take.act({ kind: taken ? "dropAugment" : "takeAugment", augmentId: id })}>{augment.name}</button>
    </li>;
  })}</ul>;
}

export function Guide({ guide, fielded, catalog, byId }: { guide: GuideView; fielded: ReadonlySet<string> | null } & Names) {
  const augments = ([["必须有", guide.needsAugment], ["首选", guide.augments.recommended], ["备选", guide.augments.alternatives]] as const)
    .filter(([, ids]) => ids.length);
  return <div class="guide">
    <Board guide={guide} fielded={fielded} catalog={catalog} byId={byId} />
    {guide.gear.length > 0 && <><h3>装备</h3><ul class="gear">{guide.gear.map((g) => <Items key={g.unitId} gear={g} catalog={catalog} byId={byId} />)}</ul></>}
    {augments.length > 0 && <><h3>海克斯</h3><dl class="picks-by">{augments.map(([name, ids]) => <div key={name}>
      <dt>{name}</dt><dd><Augments ids={ids} catalog={catalog} /></dd></div>)}</dl></>}
    {guide.notes.length > 0 && <><h3>打法</h3><dl class="notes">{guide.notes.map(({ title, text }) => <div key={title}><dt>{title}</dt><dd>{text}</dd></div>)}</dl></>}
    {guide.stale && <p class="muted"><span class="tag">待复核</span> {guide.stale}</p>}
    <p class="muted">{[guide.stats, guide.updatedAt && `更新于 ${guide.updatedAt}`].filter(Boolean).join("；")}</p>
  </div>;
}

export const Grade = ({ grade }: { grade: GuideView["grade"] }) => grade && <span class={`grade g${grade}`} aria-label={`${grade} 级`}>{grade}</span>;

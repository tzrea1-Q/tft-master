// What to buy from the shop on screen, slot by slot (issue 18): a verdict and a
// word for why; the numbers on a tap.

import { useState } from "preact/hooks";
import type { Advice, CatalogUnit, StateView } from "@tft-master/core";
import { oddsText } from "./format.ts";
import { Portrait, unitName } from "./unit.tsx";

type Slot = NonNullable<NonNullable<Advice["shop"]>[number]>;

function Detail({ slot, name }: { slot: Slot; name: string }) {
  return <div class="slot-detail" role="status">
    <p><b>{name}</b>：{slot.missing > 0 ? `有 ${slot.owned} 张，再 ${slot.missing} 张到 ${slot.star}★` : `有 ${slot.owned} 张，够了`}</p>
    {slot.odds && <p>{oddsText(slot.odds, slot.missing)}</p>}
    {slot.interest !== null && slot.interest > 0 && <p>现在买，这回合少 {slot.interest} 金利息</p>}
    {slot.odds && <p class="muted">按卡池没被别人拿走估算，实际只会更难搜。</p>}
  </div>;
}

export function ShopPanel({ view, advice, byId }: {
  view: StateView;
  advice: Advice;
  byId: ReadonlyMap<string, CatalogUnit>;
}) {
  const [open, setOpen] = useState<{ slot: number; unitId: string } | null>(null);
  const { shop, economy } = advice;
  if (!view.shop && !economy) return null;
  const shown = open && shop?.[open.slot];
  return <section class="block" aria-label="商店">
    <header><h2>{view.shop ? "商店" : "运营"}</h2>{view.xp && <span class="muted">经验 {view.xp.have}/{view.xp.need}</span>}</header>
    {economy && <p class={`economy ${economy.action}`}>{economy.text}</p>}
    {view.shop && <ol class="shop">{view.shop.map((slot, i) => {
      if (slot.kind !== "unit") return <li key={i} class="vacant">{slot.kind === "empty" ? "空" : "其他"}</li>;
      const unit = byId.get(slot.unitId);
      const name = unitName(slot.unitId, unit);
      const verdict = shop?.[i];
      const active = open?.slot === i && open.unitId === slot.unitId;
      return <li key={i}>
        <button class={verdict ? (verdict.buy ? "buy" : "skip") : ""} aria-expanded={active} disabled={!verdict}
          aria-label={verdict ? `${name}，${verdict.buy ? "买" : "不买"}，${verdict.word}` : name}
          onClick={() => setOpen(active ? null : { slot: i, unitId: slot.unitId })}>
          <Portrait id={slot.unitId} unit={unit} />
          <span class="label">{name}</span>
          {verdict && <span class="verdict">{verdict.buy ? "✓" : "✗"} {verdict.word}</span>}
        </button>
      </li>;
    })}</ol>}
    {shown && shown.unitId === open.unitId && <Detail slot={shown} name={unitName(shown.unitId, byId.get(shown.unitId))} />}
  </section>;
}

// What to buy from the shop on screen, slot by slot (issue 18): a verdict and a
// word for why; the numbers on a tap.

import { useState } from "preact/hooks";
import type { Advice, CatalogUnit, StateView } from "@tft-master/core";
import { oddsText } from "./format.ts";
import { Portrait, unitName } from "./unit.tsx";

type Slot = NonNullable<NonNullable<Advice["shop"]>[number]>;

/** Three ways a slot can go (S22): what the lineup needs, what may come in handy, and the rest. */
const TIERS = {
  must: { css: "buy must", say: "必买", mark: "必买" },
  may: { css: "buy", say: "可买", mark: "可买" },
  skip: { css: "skip", say: "不买", mark: "✗" },
} as const;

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
  const { shop } = advice;
  if (!view.shop) return null;
  const shown = open && shop?.[open.slot];
  return <section class="block" aria-label="商店">
    <header><h2>商店</h2>{view.xp && <span class="muted">经验 {view.xp.have}/{view.xp.need}</span>}</header>
    <ol class="shop">{view.shop.map((slot, i) => {
      if (slot.kind !== "unit") return <li key={i} class="vacant">{slot.kind === "empty" ? "空" : "其他"}</li>;
      const unit = byId.get(slot.unitId);
      const name = unitName(slot.unitId, unit);
      const verdict = shop?.[i];
      const active = open?.slot === i && open.unitId === slot.unitId;
      const tier = verdict && TIERS[verdict.strong ? "must" : verdict.buy ? "may" : "skip"];
      return <li key={i}>
        <button class={tier?.css ?? ""} aria-expanded={active} disabled={!verdict}
          aria-label={verdict ? `${name}，${tier!.say}，${verdict.word}` : name}
          onClick={() => setOpen(active ? null : { slot: i, unitId: slot.unitId })}>
          <Portrait id={slot.unitId} unit={unit} />
          <span class="label">{name}</span>
          {verdict && <span class="verdict">{tier!.mark} {verdict.word}</span>}
        </button>
      </li>;
    })}</ol>
    {shown && shown.unitId === open.unitId && <Detail slot={shown} name={unitName(shown.unitId, byId.get(shown.unitId))} />}
  </section>;
}

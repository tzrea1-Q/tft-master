// Retrieval (issue 22): from the whole knowledge pack, keep only what the
// situation mentions — its candidate lineups, the units named in it or in those
// lineups, their traits, the completed items it names — plus the engine numbers.
// Port of run_eval.py's build_slice().

import type { Knowledge } from "./knowledge.ts";

const byCodePoint = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

export function slice(situation: string, k: Knowledge): string {
  const ids = [...situation.matchAll(/\[攻略#(\d+)\]/g)].map((m) => m[1]!);
  const text = situation + ids.map((id) => (k.lineups.get(id) ?? []).join("\n")).join("");

  const units = [...k.units.keys()].filter((name) => text.includes(name));
  const traits = new Set<string>();
  for (const name of units) {
    const column = k.units.get(name)!.split("|")[3] ?? "";
    // run_eval.py kept the padding here, so the first and last trait never matched.
    for (const t of column.split(/[/,]/)) if (t.trim()) traits.add(t.trim());
  }
  for (const t of k.traits.keys()) if (situation.includes(t)) traits.add(t);
  const items = [...k.items.keys()].filter((name) => situation.includes(name));

  const out = ["# 资料（按当前局面检索）", "", "## 相关攻略", ""];
  for (const id of new Set(ids)) out.push(...(k.lineups.get(id) ?? []), "");
  out.push(
    "## 相关弈子 [DB-弈子]",
    "| 弈子 | 费用 | 羁绊 | 定位 | 技能简述 |",
    "|---|---|---|---|---|",
    ...units.map((u) => k.units.get(u)!),
    "",
    "## 相关羁绊 [DB-羁绊]",
    ...[...traits].sort(byCodePoint).flatMap((t) => k.traits.get(t) ?? []),
    "",
    "## 相关成装 [DB-装备]",
    "| 成装 | 合成 | 效果 |",
    "|---|---|---|",
    ...items.map((i) => k.items.get(i)!),
    "",
    ...k.assumptions,
  );
  return out.join("\n");
}

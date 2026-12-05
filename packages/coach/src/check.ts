import { validate, type Action, type Holdings, type Problem } from "@tft-master/core";
import type { GameDatabase } from "@tft-master/data";
import type { AdviceCheck, ParsedAdvice } from "./types.ts";

const digits = "零一二三四五六七八九";
const number = "[0-9]+|[零一二三四五六七八九十两]";
const value = (text: string) => text === "两" ? 2 : text === "十" ? 10 : digits.includes(text) ? digits.indexOf(text) : Number(text);
const itemAliases = {
  无尽: "无尽之刃",
  羊刀: "鬼索的狂暴之刃",
  轻语: "最后的轻语",
  眼泪: "女神之泪",
  石像鬼: "石像鬼石板甲",
};

function names(entries: { id: string; name: string }[]) {
  const ids = new Map(entries.filter((entry) => entry.name).map(({ name, id }) => [name.normalize("NFKC"), id]));
  const pattern = [...ids.keys()].sort((a, b) => b.length - a.length).map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
  return { ids, pattern: pattern || "(?!)" };
}

export function checkAdvice(advice: ParsedAdvice, holdings: Holdings, db: GameDatabase): AdviceCheck {
  const units = names(db.units);
  const items = names([...db.items, ...Object.entries(itemAliases).flatMap(([alias, name]) => {
    const item = db.items.find((entry) => entry.name === name);
    return item ? [{ name: alias, id: item.id }] : [];
  })]);
  const unit = `(?<unit>${units.pattern})`;
  const item = `(?<item>${items.pattern})`;
  const rules = [
    ["giveItem", `${item}[,，](?:先|直接|留着|再)?给${unit}换掉(?:${items.pattern})`],
    ["giveItem", `${item}(?:[,，]?(?:先|直接|留着|再)?给|上)${unit}`],
    ["giveItem", `给${unit}换掉${item}`],
    ["giveItem", `(?:给)?${unit}(?<equip>换上|带|拿|装|合成?|做)${item}`],
    ["sell", `卖(?:掉)?${unit}`],
    ["field", `(?:把${unit}放上场|(?<!带|装|换|穿|给|上)上(?<field>${units.pattern}))`],
    ["copiesToStar", `${unit}(?:还)?差(?<missing>${number})张(?:到)?(?<star>${number})[星★]`],
  ] as const;
  const patterns = rules.map(([kind, pattern]) => [kind, new RegExp(pattern, "g")] as const);
  const actions = new Map<string, Action>();
  // ponytail: explicit phrases only; broader coreference needs structured model output.
  for (const [index, line] of [advice.directive ?? "", ...advice.reasons].entries()) {
    const prose = line.normalize("NFKC").replace(/\[[^\]]*\]|\*\*|\s/g, "");
    const replaced = new Set<string>();
    for (const [kind, pattern] of patterns) {
      for (const match of prose.matchAll(pattern)) {
        const groups = match.groups!;
        const unitId = units.ids.get((groups.unit ?? groups.field)!)!;
        const itemId = items.ids.get(groups.item ?? "");
        const preceding = prose.slice(0, match.index);
        if (/(?:不用|不要|别|无需|不能|不建议|不再|不必|不急着|已|已经)$/.test(preceding)) continue;
        if (kind === "field" && [...items.ids.keys()].some((name) => preceding.endsWith(name))) continue;
        if (index > 0 && groups.equip === "带" && !/(?:给|让|建议)$/.test(preceding) && !match[0].startsWith("给")) continue;
        if (match[0].startsWith("给") && match[0].includes("换掉") && replaced.has(unitId)) continue;
        if (match[0].includes("换掉") && !match[0].startsWith("给")) replaced.add(unitId);
        const action: Action = kind === "giveItem" ? { kind, unitId, itemId: itemId! }
          : kind === "copiesToStar" ? { kind, unitId, star: value(groups.star!), missing: value(groups.missing!) }
          : { kind, unitId };
        actions.set(JSON.stringify([kind, unitId, itemId]), action);
      }
    }
  }
  const problems = new Map<string, Problem>();
  for (const action of actions.values()) {
    for (const problem of validate(action, holdings, db).problems) {
      // "上X" may mean buying X and fielding it, so an unowned X is not an error there.
      if (action.kind === "field" && problem.code === "unitNotOwned") continue;
      problems.set(JSON.stringify(problem), problem);
    }
  }
  return { actions: [...actions.values()], problems: [...problems.values()] };
}

/**
 * Problems worth a rewrite. `roleMismatch` comes from a coarse recipe rule (it
 * flags mana items such as 朔极之矛 on casters), so it is only shown, never
 * sent back to the model.
 */
export function mustRewrite(check: AdviceCheck): boolean {
  return check.problems.some((p) => p.code !== "roleMismatch");
}

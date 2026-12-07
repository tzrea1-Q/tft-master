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

// Handing over what a unit wears: "羊刀从德莱文转给奥拉夫", "把蓝霸符拆给吉格斯", "轻语换给薇恩".
const HANDOVER = /(?:转|换|拆|移|挪|让|脱)(?:下来?|出来)?(?:给|交|移|到)|拆下|卸下|换下来|换过去|拆(?=[^,，。;；]*给)/g;
// Plans for later, and ways that do free the item, are fine. So is
// what some guides say to do at the monsters of 3-7 to unlock a unit.
const LATER_OR_LEGAL = /后期|之后|以后|后面|后续|日后|将来|到时|等|来了|[到星场][手位]?后|最终|过渡|先留|若|如果|一到手|卖|拆卸器|重铸|野怪|3-7/;

/** Items the advice takes off a fielded unit right now, with the unit that wears each. */
function takenItems(prose: string, holdings: Holdings, db: GameDatabase): { itemId: string; unitId: string }[] {
  if (LATER_OR_LEGAL.test(prose)) return [];
  const unitName = (id: string) => db.units.find((u) => u.id === id)?.name ?? id;
  const worn = (holdings.board?.units ?? []).flatMap((u) => u.items.map((itemId) => ({ itemId, unitId: u.unitId })));
  /** Where the text names the item, in full or by a nickname or its first two characters ("大天使"); -1 if nowhere. */
  const mention = (text: string, itemId: string) => {
    const name = db.items.find((i) => i.id === itemId)?.name;
    if (!name) return -1;
    const nicknames = Object.entries(itemAliases).flatMap(([alias, full]) => (full === name ? [alias] : []));
    // "巨人腰带" is not "巨人杀手": other items' full names do not count as the first two characters.
    const others = db.items.filter((i) => i.name !== name && i.name.length > 2 && i.name.startsWith(name.slice(0, 2)));
    const masked = others.reduce((t, o) => t.replaceAll(o.name, "＿".repeat(o.name.length)), text);
    return Math.max(...[name.slice(0, 2), ...nicknames].map((n) => masked.lastIndexOf(n)));
  };
  return [...prose.matchAll(HANDOVER)].flatMap((verb) => {
    if (/(?:不用|不要|别|无需|不能|不必|不急着|先别)[^,，。;；]*$/.test(prose.slice(0, verb.index))) return [];
    const end = prose.slice(verb.index).search(/[,，。;；]/);
    const target = end < 0 ? prose.slice(verb.index) : prose.slice(verb.index, verb.index + end);
    const clauseStart = Math.max(...[...",，。;；"].map((c) => prose.lastIndexOf(c, verb.index))) + 1;
    // "拆X给Y" names the item after the verb; otherwise it is in the clause, or further back in the sentence.
    const clause = prose.slice(clauseStart, verb[0] === "拆" ? verb.index + target.length : verb.index);
    const candidates = worn.filter((w) => !target.includes(unitName(w.unitId)) || verb[0] === "拆");
    const inClause = candidates.filter((w) => mention(clause, w.itemId) >= 0);
    if (inClause.length) {
      const named = inClause.filter((w) => clause.includes(unitName(w.unitId)));
      return named.length ? named : inClause;
    }
    // Nothing in this clause says what is moved: the last item named before it, if its wearer is named too.
    const before = prose.slice(0, verb.index);
    const last = candidates.map((w) => ({ w, at: mention(before, w.itemId) }))
      .filter((m) => m.at >= 0 && before.includes(`${unitName(m.w.unitId)}身上`)).sort((a, b) => b.at - a.at)[0];
    if (last) return [last.w];
    // "佐伊三件套转给阿狸": all of it.
    return candidates.filter((w) => new RegExp(`${unitName(w.unitId)}的?(?:身上的?)?[^,，。;；]{0,4}[件装]`).test(clause));
  });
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
    for (const taken of takenItems(prose, holdings, db)) {
      actions.set(JSON.stringify(["takeItem", taken]), { kind: "takeItem", ...taken });
    }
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

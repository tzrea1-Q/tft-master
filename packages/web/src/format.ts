// Turns the coach's plain text into what the page shows.

import type { CatalogUnit } from "@tft-master/core";

export interface Reason {
  text: string;
  /** Where it comes from, e.g. "攻略"; unique, in order of mention. */
  sources: string[];
  /** Rests on an unverified engine parameter, shown as 按估算 (MVP spec 3.3). */
  estimated: boolean;
}

const CITATION = /\s*[[【](攻略#\d+|#\d+|DB-[^\]】]+|对局记录|假设(?:[：:][^\]】]*)?)[\]】]/g;

function sourceLabel(tag: string): string {
  if (tag.startsWith("DB-")) return "官方数据";
  return tag === "对局记录" ? "本局" : "攻略";
}

export function parseReason(reason: string): Reason {
  const sources = new Set<string>();
  let estimated = false;
  const text = reason
    .replace(CITATION, (_, tag: string) => {
      if (tag.startsWith("假设")) estimated = true;
      else sources.add(sourceLabel(tag));
      return "";
    })
    .replace(/^\s*(?:[-•*]\s+|\d+(?:[.)]\s+|、)|[①-⑨]\s*)/, "")
    .replace(/\*\*/g, "")
    .trim();
  return { text, sources: [...sources], estimated };
}

export interface Segment {
  text: string;
  unit: CatalogUnit | null;
}

/** Splits text at unit names so they can be colored by cost. */
export function splitNames(text: string, units: readonly CatalogUnit[]): Segment[] {
  const byName = new Map(units.map((unit) => [unit.name, unit]));
  const names = [...byName.keys()].filter(Boolean).sort((a, b) => b.length - a.length);
  if (names.length === 0) return [{ text, unit: null }];
  const pattern = new RegExp(`(${names.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`);
  return text
    .split(pattern)
    .filter(Boolean)
    .map((part) => ({ text: part, unit: byName.get(part) ?? null }));
}

/** "【花射薇恩】4花式射手4主宰" → its short name and the rest. */
export function lineupName(name: string): { short: string; detail: string } {
  const match = /^【([^】]+)】\s*(.*)$/.exec(name);
  return match ? { short: match[1]!, detail: match[2]! } : { short: name, detail: "" };
}

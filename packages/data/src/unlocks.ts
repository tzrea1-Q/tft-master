// Unlock conditions. chess.js has no such field (research/16). The official
// lineup recommendations list, per lineup, the units that must be unlocked
// (`hero_task_id_list`) and a free-text note on how (`hero_task_info`). We pull
// the clauses that mention each unit out of those notes.
//
// The text belongs to Tencent and the lineup authors: it is fetched at runtime
// and only cached locally (issue 14). Nothing from it is committed.

export interface UnlockMention {
  lineupId: string;
  lineupName: string;
  /** Clauses of the note that name the unit; the whole note if none do. */
  text: string;
  /** "unit": clauses that name this unit. "lineup": the note never names it. */
  scope: "unit" | "lineup";
}

export interface UnitName {
  id: string;
  name: string;
}

interface LineupDetail {
  line_name?: unknown;
  hero_task_id_list?: unknown;
  hero_task_info?: unknown;
}

/** Parses a `detail` string, which may contain raw control characters. */
export function parseLineupDetail(detail: string): LineupDetail {
  // eslint-disable-next-line no-control-regex
  const escaped = detail.replace(/[\u0000-\u001f]/g, (c) => {
    if (c === "\n") return "\\n";
    if (c === "\r") return "\\r";
    if (c === "\t") return "\\t";
    return `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`;
  });
  return JSON.parse(escaped) as LineupDetail;
}

function clauses(text: string): string[] {
  return text
    .split(/[。；;！!？?\n，,]/)
    .map((c) => c.trim())
    .filter((c) => c.length > 0);
}

/**
 * Collects unlock notes per unit id from the raw lineup JSON text
 * (`lineup_detail_total.json`). Units are matched by their display name.
 */
export function extractUnlocks(
  lineupJson: string,
  units: readonly UnitName[],
): Map<string, UnlockMention[]> {
  const root = JSON.parse(lineupJson) as { lineup_list?: unknown };
  const list = Array.isArray(root.lineup_list) ? root.lineup_list : [];
  const nameOf = new Map(units.map((u) => [u.id, u.name]));
  const result = new Map<string, UnlockMention[]>();

  for (const entry of list as { id?: unknown; detail?: unknown }[]) {
    if (typeof entry.detail !== "string") continue;
    const detail = parseLineupDetail(entry.detail);
    const ids = Array.isArray(detail.hero_task_id_list)
      ? detail.hero_task_id_list.filter((x): x is string => typeof x === "string")
      : [];
    const note = typeof detail.hero_task_info === "string" ? detail.hero_task_info.trim() : "";
    if (ids.length === 0 || note === "") continue;

    for (const id of ids) {
      const name = nameOf.get(id);
      const named = name ? clauses(note).filter((c) => c.includes(name)) : [];
      const mention: UnlockMention = {
        lineupId: String(entry.id ?? ""),
        lineupName: typeof detail.line_name === "string" ? detail.line_name : "",
        text: named.length > 0 ? named.join("，") : note,
        scope: named.length > 0 ? "unit" : "lineup",
      };
      const mentions = result.get(id) ?? [];
      if (!mentions.some((m) => m.text === mention.text)) mentions.push(mention);
      result.set(id, mentions);
    }
  }
  return result;
}

// A guide's ways out of its lineup (issue 28, S35): which hold now. During a
// game only what the player can see of their own counts: being contested is told
// by the others' boards, so it is for the review alone.

import type { EngineDb } from "./db.ts";
import type { EngineLineup, Exit, ExitWhen } from "./lineups.ts";
import { orderOf, type EngineSeason } from "./season.ts";
import type { Piece, BenchUnit } from "../state/index.ts";
import { ownedCopies } from "./shop.ts";

/** The rounds of the last augment: after it, an augment the lineup needs will not come. */
const LAST_AUGMENT = "4-2";

export interface ExitPlace {
  label: string | null;
  board: readonly Piece[];
  bench: readonly BenchUnit[];
  health: number | null;
  augments: readonly string[];
  /** Items held, on the bench or on units. */
  items: readonly string[];
  /** Others playing the lineup; unknown during a game. */
  rivals?: number;
}

const COPIES: Record<number, number> = { 1: 1, 2: 3, 3: 9 };

/** Whether the case holds. `null`: it cannot be told now. */
export function holds(when: ExitWhen, lineup: EngineLineup, p: ExitPlace): boolean | null {
  const at = p.label ? orderOf(p.label) : null;
  switch (when.kind) {
    case "short": {
      if (at === null || at < orderOf(when.by)) return false;
      const units = when.units.length ? when.units : lineup.units.filter((u) => u.carry).map((u) => u.unitId);
      if (!units.length) return false;
      const owned = ownedCopies(p.board, p.bench);
      const star = (id: string) => Math.max(0, ...p.board.filter((x) => x.unitId === id).map((x) => x.star), ...p.bench.filter((x) => x.unitId === id).map((x) => x.star));
      return units.some((id) =>
        (when.copies !== undefined && (owned.get(id) ?? 0) < when.copies)
        || (when.star !== undefined && star(id) < when.star && (owned.get(id) ?? 0) < (COPIES[when.star] ?? 9))
        || (when.copies === undefined && when.star === undefined && (owned.get(id) ?? 0) === 0));
    }
    case "contested": return p.rivals === undefined ? null : p.rivals >= when.rivals;
    case "noAugment": {
      const needed = lineup.needsAugment ?? [];
      if (!needed.length || at === null || at <= orderOf(LAST_AUGMENT)) return false;
      return !needed.some((id) => p.augments.includes(id));
    }
    case "health": return p.health === null ? null : p.health < when.below;
    case "got": return when.items.some((id) => p.items.includes(id)) || when.augments.some((id) => p.augments.includes(id));
  }
}

/** The ways out of a lineup that hold now, in the guide's order. */
export function exitsDue(lineup: EngineLineup, p: ExitPlace): Exit[] {
  return (lineup.exits ?? []).filter((e) => holds(e.when, lineup, p) === true);
}

/** What a way out says to do, for the UI and the coach. */
export function exitText(e: Exit, lineups: readonly EngineLineup[], db: EngineDb, season?: EngineSeason | null): string {
  const name = (id: string) => db.units.find((u) => u.id === id)?.name ?? id;
  const why = (() => {
    const w = e.when;
    switch (w.kind) {
      case "short": {
        const units = w.units.length ? w.units.map(name).join("、") : "主C";
        const lack = w.star !== undefined ? `不到 ${w.star} 星` : w.copies !== undefined ? `不到 ${w.copies} 张` : "还没有";
        return `${w.by} 了${units}${lack}`;
      }
      case "contested": return `有 ${w.rivals} 家在玩`;
      case "noAugment": return "没拿到要的海克斯";
      case "health": return `血量低于 ${w.below}`;
      case "got": {
        const named = [...w.items.map((id) => db.items.find((i) => i.id === id)?.name ?? id), ...w.augments.map((id) => db.augments?.find((a) => a.id === id)?.name ?? id)];
        return `拿到了${named.join("或")}`;
      }
    }
  })();
  const to = e.to && lineups.find((l) => l.id === e.to)?.name;
  const tempo = e.tempo && (season?.strategy.tempos[e.tempo]?.name || e.tempo);
  const what = [to && `转${to}`, tempo && `改成${tempo}`, e.stabilize && "停手稳血"].filter(Boolean).join("，");
  return `攻略的退路：${why}${what ? `，${what}` : ""}${e.text ? `（${e.text}）` : ""}`;
}

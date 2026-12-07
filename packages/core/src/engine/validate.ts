// Action legality checks for advice (issue 22): catch suggestions the player
// cannot carry out, e.g. a fourth item on a unit or a unit they do not own.

import type { BenchUnit, Piece } from "../state/index.ts";
import type { EngineDb } from "./db.ts";
import { isComponent, itemById, itemProfile, roleFits } from "./items.ts";

export type Action =
  | { kind: "giveItem"; itemId: string; unitId: string }
  /** Taking an item off a unit to hand it to another. */
  | { kind: "takeItem"; itemId: string; unitId: string }
  | { kind: "sell"; unitId: string }
  | { kind: "field"; unitId: string }
  /** A claim such as "还差 N 张到 3 星". */
  | { kind: "copiesToStar"; unitId: string; star: number; missing: number };

export type ProblemCode = "unitNotOwned" | "itemSlotsFull" | "itemEquipped" | "roleMismatch" | "wrongCopyCount";

export interface Problem {
  code: ProblemCode;
  message: string;
  detail?: Record<string, number>;
}

export interface ValidationResult {
  ok: boolean;
  problems: Problem[];
}

/** What the player owns: the resolved board and bench (see state `view`). */
export interface Holdings {
  board: { units: readonly Piece[] } | null;
  bench: readonly BenchUnit[];
}

const MAX_ITEMS = 3;
const copies = (star: number) => 3 ** (star - 1);

function owned(h: Holdings, unitId: string): { units: (Piece | BenchUnit)[]; onBoard: Piece[] } {
  const onBoard = (h.board?.units ?? []).filter((u) => u.unitId === unitId);
  return { onBoard, units: [...onBoard, ...h.bench.filter((u) => u.unitId === unitId)] };
}

export function validate(action: Action, holdings: Holdings, db: EngineDb): ValidationResult {
  const problems: Problem[] = [];
  const name = (id: string) => db.units.find((u) => u.id === id)?.name ?? id;
  const mine = owned(holdings, action.unitId);
  if (mine.units.length === 0) {
    problems.push({ code: "unitNotOwned", message: `${name(action.unitId)}不在场上或备战席` });
    return { ok: false, problems };
  }

  switch (action.kind) {
    case "giveItem": {
      // Items on bench units are unknown; check the fullest copy on the board.
      const holder = [...mine.onBoard].sort((a, b) => b.items.length - a.items.length)[0];
      const items = holder?.items ?? [];
      const looseComponent = items.some((i) => isComponent(db, i));
      const combines = isComponent(db, action.itemId) && looseComponent;
      if (items.length >= MAX_ITEMS && !combines) {
        problems.push({ code: "itemSlotsFull", message: `${name(action.unitId)}已有 ${items.length} 件装备` });
      }
      const role = db.units.find((u) => u.id === action.unitId)?.role ?? "";
      if (!roleFits(itemProfile(db, action.itemId), role)) {
        const item = itemById(db, action.itemId)?.name ?? action.itemId;
        problems.push({ code: "roleMismatch", message: `${item}不适合${role}${name(action.unitId)}` });
      }
      break;
    }
    case "takeItem": {
      // Items come off only when the unit is sold, or with a remover.
      if (mine.onBoard.some((u) => u.items.includes(action.itemId))) {
        const item = itemById(db, action.itemId)?.name ?? action.itemId;
        problems.push({
          code: "itemEquipped",
          message: `${item}穿在${name(action.unitId)}身上，不能直接转给别人（要卖掉${name(action.unitId)}或用拆卸器）`,
        });
      }
      break;
    }
    case "copiesToStar": {
      const have = mine.units.reduce((n, u) => n + copies(u.star), 0);
      const needed = copies(action.star);
      const missing = Math.max(0, needed - have);
      if (missing !== action.missing) {
        problems.push({
          code: "wrongCopyCount",
          message: `${name(action.unitId)}到 ${action.star} 星还差 ${missing} 张，不是 ${action.missing} 张`,
          detail: { owned: have, needed, missing },
        });
      }
      break;
    }
    case "sell":
    case "field":
      break;
  }
  return { ok: problems.length === 0, problems };
}

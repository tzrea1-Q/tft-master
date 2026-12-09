// Adapter from the game-file source (packages/gamefiles timeline events) to
// state events. Typed structurally so core does not depend on gamefiles.

import type { Piece, StateEvent } from "./state.ts";

export type GameFileEvent =
  | { kind: "phaseEnd"; at: number; phase: "planning" | "combat" | "draft" }
  | { kind: "purchase"; at: number; unitId: string }
  | { kind: "starUp"; at: number; unitId: string; star: number }
  | { kind: "gameEnd"; at: number }
  | { kind: "gameStart"; at: number }
  | {
      kind: "board";
      at: number;
      snapshot: { health: number; standing: number; board: readonly Piece[] };
    };

export function fromGameFiles(event: GameFileEvent): StateEvent[] {
  switch (event.kind) {
    case "phaseEnd":
      return [{ type: "phaseEnd", at: event.at, phase: event.phase }];
    case "purchase":
      return [{ type: "purchase", at: event.at, unitId: event.unitId }];
    case "starUp":
      return [{ type: "starUp", at: event.at, unitId: event.unitId, star: event.star }];
    case "gameEnd":
      return [{ type: "gameEnd", at: event.at }];
    case "gameStart":
      return [{ type: "gameStart", at: event.at }];
    case "board": {
      const { health, standing, board } = event.snapshot;
      return [
        {
          type: "fileBoard",
          at: event.at,
          health,
          standing,
          board: board.map((p) => ({ unitId: p.unitId, star: p.star, items: [...p.items] })),
        },
      ];
    }
  }
}

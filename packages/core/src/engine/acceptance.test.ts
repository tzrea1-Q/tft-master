import { fileURLToPath } from "node:url";
import { loadRecording } from "@tft-master/gamefiles";
import { describe, expect, it } from "vitest";
import { fromGameFiles, initialState, reduce, view, type StateView } from "../state/index.ts";
import type { EngineDb } from "./db.ts";
import { validate } from "./index.ts";

// Hand-written slice of the S19 database: the ids are the game's own, the rest is ours.
const db: EngineDb = {
  units: [{ id: "DA_Vayne19", name: "薇恩", cost: 4, traitIds: [], role: "物理射手" }],
  traits: [],
  items: [
    { id: "DA_Component_SparringGloves", name: "拳套", recipe: [] },
    { id: "DA_GiantSlayer", name: "巨人杀手", recipe: ["DA_Component_RecurveBow", "DA_Component_BFSword"] },
    { id: "DA_JeweledGauntlet", name: "珠光护手", recipe: ["DA_Component_SparringGloves", "DA_Component_NeedlesslyLargeRod"] },
  ],
};

/** State at the snapshot of regression situation 08 (5-2, game 2, 11:20:56 local). */
function situation08(): StateView {
  const dir = fileURLToPath(new URL("../../../gamefiles/fixtures/game2", import.meta.url));
  let state = initialState();
  let at = 0;
  for (const event of loadRecording(dir).events) {
    for (const e of fromGameFiles(event)) state = reduce(state, e);
    at = event.at;
    if (event.kind === "board" && event.file === "112056_TFTEoGStats.json") break;
  }
  return view(state, at);
}

describe("S4 acceptance: the validator catches issue 22's non-thinking-mode errors", () => {
  const s = situation08();

  it("sees Vayne with three items at 5-2", () => {
    expect(s.round?.label).toBe("5-2");
    expect(s.board?.units.find((u) => u.unitId === "DA_Vayne19")?.items).toHaveLength(3);
  });

  it.each([
    ["拳套给薇恩做轻语", "DA_Component_SparringGloves", ["itemSlotsFull"]],
    ["巨人杀手给薇恩", "DA_GiantSlayer", ["itemSlotsFull"]],
    ["珠光护手给薇恩", "DA_JeweledGauntlet", ["itemSlotsFull", "roleMismatch"]],
  ])("rejects %s", (_advice, itemId, expected) => {
    const result = validate({ kind: "giveItem", itemId, unitId: "DA_Vayne19" }, s, db);
    expect(result.ok).toBe(false);
    expect(result.problems.map((p) => p.code)).toEqual(expected);
  });
});

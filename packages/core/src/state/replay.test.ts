import { fileURLToPath } from "node:url";
import { loadRecording } from "@tft-master/gamefiles";
import { describe, expect, it } from "vitest";
import { fromGameFiles, initialState, reduce, view, type GameState } from "./index.ts";

const game2 = fileURLToPath(new URL("../../../gamefiles/fixtures/game2", import.meta.url));

describe("replaying a recorded game through the state model", () => {
  // The real case from issue 21: Draven 2★ vanished from the board in game 2
  // (snapshot 11:18:49) and the log has no sale record.
  it("marks Draven 2★ as whereabouts unknown when it leaves the board", () => {
    let state: GameState = initialState();
    let v: ReturnType<typeof view> | null = null;
    for (const event of loadRecording(game2).events) {
      for (const e of fromGameFiles(event)) state = reduce(state, e);
      if (event.kind === "board" && event.file === "111849_TFTEoGStats.json") v = view(state, event.at);
    }
    if (!v) throw new Error("snapshot 111849 not replayed");
    expect(v.board?.units.some((u) => u.unitId === "DA_Draven19")).toBe(false);
    expect(v.bench).toContainEqual(
      expect.objectContaining({ unitId: "DA_Draven19", star: 2, status: "unknown" }),
    );
    // Hand count from the log: carousel 4-4 at 03:16:16 UTC, then 4-5, 4-6, 4-7 at 03:18:48.
    expect(v.round?.label).toBe("4-7");
  });
});

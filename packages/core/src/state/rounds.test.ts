import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseLog } from "@tft-master/gamefiles";
import { describe, expect, it } from "vitest";
import { fromGameFiles, initialState, nextPlanningLabel, planningSeconds, reduce, view, type StateEvent } from "./index.ts";

// Phase markers and purchases of a real recorded game (anonymized fixture), as state events.
function events(game: string): StateEvent[] {
  const log = readFileSync(
    fileURLToPath(new URL(`../../../gamefiles/fixtures/${game}/final/TFT.log`, import.meta.url)),
    "utf8",
  );
  return parseLog(log).flatMap((e): StateEvent[] => (e.kind === "gameEnd" ? [] : fromGameFiles(e)));
}

/** Every round the game went through, as "label phase". */
function rounds(game: string): string[] {
  let state = initialState();
  return events(game).flatMap((e) => {
    state = reduce(state, e);
    const round = view(state, e.at).round;
    return e.type === "phaseEnd" ? [`${round?.label} ${round?.phase}`] : [];
  });
}
const labels = (game: string, phase: string) =>
  rounds(game).filter((r) => r.endsWith(phase)).map((r) => r.split(" ")[0]);

describe("rounds from the log of a real game", () => {
  it("plans, then fights, under the same label", () => {
    expect(rounds("game2").slice(0, 14)).toEqual([
      "1-2 planning", "1-2 combat", "1-3 planning", "1-3 combat", "1-4 planning", "1-4 combat",
      "2-1 planning", "2-1 combat", "2-2 planning", "2-2 combat", "2-3 planning", "2-3 combat",
      "2-4 draft", "2-5 planning",
    ]);
  });

  it("labels every combat and carousel of both games", () => {
    expect(labels("game2", "combat")).toHaveLength(31);
    expect(labels("game2", "combat").at(-1)).toBe("6-5");
    expect(labels("game2", "draft")).toEqual(["2-4", "3-4", "4-4", "5-4", "6-4"]);
    expect(labels("game1", "combat")).toHaveLength(24);
    expect(labels("game1", "combat").at(-1)).toBe("5-3");
  });

  // Issue 19: the phases were once read the wrong way round. Units are bought while planning.
  it.each(["game1", "game2"])("buys most units of %s while planning", (game) => {
    let state = initialState();
    const bought = events(game).flatMap((e) => {
      state = reduce(state, e);
      return e.type === "purchase" ? [state.phase] : [];
    });
    expect(bought.filter((p) => p === "planning").length / bought.length).toBeGreaterThan(0.75);
  });

  it("gives every planning phase about its usual length", () => {
    let state = initialState();
    for (const e of events("game2")) {
      const { round } = view(state, e.at);
      if (e.type === "phaseEnd" && round?.phase === "planning") {
        expect(Math.abs((e.at - round.phaseAt) / 1000 - planningSeconds(round.label)), round.label!).toBeLessThan(4);
      }
      state = reduce(state, e);
    }
  });

  it.each(["game1", "game2"])("tells the next planning phase of %s in advance", (game) => {
    const planned = labels(game, "planning");
    expect(planned.slice(0, -1).map((l) => nextPlanningLabel(l!))).toEqual(planned.slice(1));
  });

  it("has no label when the game's start was not seen", () => {
    const state = reduce(initialState(), { type: "phaseEnd", at: 1, phase: "planning" });
    expect(view(state, 1).round).toEqual({ index: 1, label: null, phase: "combat", phaseAt: 1 });
  });
});

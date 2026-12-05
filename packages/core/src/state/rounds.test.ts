import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseLog } from "@tft-master/gamefiles";
import { describe, expect, it } from "vitest";
import { initialState, reduce, view, type StateEvent } from "./index.ts";

// Phase markers of a real recorded game (anonymized fixture), as state events.
function phases(game: string): StateEvent[] {
  const log = readFileSync(
    fileURLToPath(new URL(`../../../gamefiles/fixtures/${game}/final/TFT.log`, import.meta.url)),
    "utf8",
  );
  return parseLog(log).flatMap((e): StateEvent[] =>
    e.kind === "phase" ? [{ type: "phase", at: e.at, phase: e.phase }] : [],
  );
}

/** Round label seen at each planning phase. */
function planningLabels(events: StateEvent[]): (string | null)[] {
  const labels: (string | null)[] = [];
  let state = initialState();
  for (const e of events) {
    state = reduce(state, e);
    if (e.type === "phase" && e.phase === "planning") labels.push(view(state, e.at).round?.label ?? null);
  }
  return labels;
}

describe("round labels from phase markers", () => {
  // Stage 1: carousel 1-1, then 1-2..1-4. Later stages: x-1..x-3, carousel x-4, x-5..x-7.
  it("labels every planning phase of game 2 (ends at 6-5)", () => {
    const labels = planningLabels(phases("game2"));
    expect(labels).toHaveLength(31);
    expect(labels.slice(0, 8)).toEqual(["1-2", "1-3", "1-4", "2-1", "2-2", "2-3", "2-5", "2-6"]);
    expect(labels.at(-1)).toBe("6-5");
  });

  it("labels game 1 (ends at 5-3)", () => {
    const labels = planningLabels(phases("game1"));
    expect(labels).toHaveLength(24);
    expect(labels.at(-1)).toBe("5-3");
  });

  it("labels carousels as x-4", () => {
    let state = initialState();
    const drafts: (string | null)[] = [];
    for (const e of phases("game2")) {
      state = reduce(state, e);
      if (e.type === "phase" && e.phase === "draft") drafts.push(view(state, e.at).round?.label ?? null);
    }
    expect(drafts).toEqual(["1-1", "2-4", "3-4", "4-4", "5-4", "6-4"]);
  });

  it("has no label when the game's start was not seen", () => {
    const state = reduce(initialState(), { type: "phase", at: 1, phase: "planning" });
    expect(view(state, 1).round).toMatchObject({ label: null, phase: "planning" });
  });
});

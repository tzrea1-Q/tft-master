import { describe, expect, it } from "vitest";
import { initialState, reduce, view, type StateEvent } from "./index.ts";

const run = (events: StateEvent[]) => events.reduce(reduce, initialState());

const piece = (unitId: string, star = 1, items: string[] = []) => ({ unitId, star, items });
const planning = (at: number): StateEvent => ({ type: "phase", at, phase: "planning" });
const fileBoard = (at: number, ...board: ReturnType<typeof piece>[]): StateEvent => ({
  type: "fileBoard",
  at,
  health: 100,
  standing: 1,
  board,
});

describe("bench: purchases from the log", () => {
  it("adds a purchased unit to the bench as inferred", () => {
    const state = run([{ type: "purchase", at: 1000, unitId: "DA_Varus19" }]);
    expect(view(state, 1000).bench).toMatchObject([
      { unitId: "DA_Varus19", star: 1, status: "inferred" },
    ]);
  });
});

describe("bench: nine slots", () => {
  const buy = (n: number, from = 1): StateEvent[] =>
    Array.from({ length: n }, (_, i) => ({ type: "purchase", at: 1000 + i, unitId: `DA_U${from + i}` }));
  const ids = (events: StateEvent[]) => view(run(events), 99_000).bench.map((u) => u.unitId);

  // The log never records sales, so units past the ninth must have gone somewhere.
  it("forgets the oldest unconfirmed unit when a tenth arrives", () => {
    expect(ids(buy(11))).toEqual(["DA_U3", "DA_U4", "DA_U5", "DA_U6", "DA_U7", "DA_U8", "DA_U9", "DA_U10", "DA_U11"]);
  });

  it("never forgets a unit the user confirmed or entered", () => {
    expect(ids([
      ...buy(2),
      { type: "manual", at: 2000, action: { kind: "confirm", key: "b1" } },
      { type: "manual", at: 2001, action: { kind: "addBench", unitId: "DA_Mine", star: 2 } },
      ...buy(9, 3),
    ])).toEqual(["DA_U1", "DA_Mine", "DA_U5", "DA_U6", "DA_U7", "DA_U8", "DA_U9", "DA_U10", "DA_U11"]);
    const entered: StateEvent[] = Array.from({ length: 10 }, (_, i) => (
      { type: "manual", at: i, action: { kind: "addBench", unitId: `DA_M${i}`, star: 1 } }));
    expect(ids(entered)).toHaveLength(10);
  });

  it("counts units that left the board too, as the newest", () => {
    const bench = ids([planning(1), fileBoard(2, piece("DA_Left")), ...buy(9), planning(2000), fileBoard(2001)]);
    expect(bench).toHaveLength(9);
    expect(bench[0]).toBe("DA_U2");
    expect(bench.at(-1)).toBe("DA_Left");
  });
});

describe("bench: manual entry", () => {
  const bought = (): StateEvent[] => [
    { type: "purchase", at: 1000, unitId: "DA_Varus19" },
    { type: "purchase", at: 1100, unitId: "DA_Gnar19" },
  ];

  it("confirms a purchase hint (✓) and drops a rejected one (✗)", () => {
    const state = run([
      ...bought(),
      { type: "manual", at: 2000, action: { kind: "confirm", key: "b1" } },
      { type: "manual", at: 2100, action: { kind: "remove", key: "b2" } },
    ]);
    expect(view(state, 2100).bench).toMatchObject([{ unitId: "DA_Varus19", status: "confirmed" }]);
  });

  it("confirms every purchase hint at once, leaving units of unknown whereabouts alone", () => {
    const state = run([
      planning(500),
      fileBoard(600, piece("DA_Draven19", 2)),
      planning(700),
      fileBoard(800),
      ...bought(),
      { type: "manual", at: 2000, action: { kind: "confirmAll" } },
    ]);
    expect(view(state, 2000).bench.map((u) => [u.unitId, u.status])).toEqual([
      ["DA_Draven19", "unknown"],
      ["DA_Varus19", "confirmed"],
      ["DA_Gnar19", "confirmed"],
    ]);
  });

  it("adds units the user enters as confirmed, with the star they give", () => {
    const state = run([
      { type: "manual", at: 1000, action: { kind: "addBench", unitId: "DA_Draven19", star: 2 } },
    ]);
    expect(view(state, 1000).bench).toMatchObject([
      { unitId: "DA_Draven19", star: 2, status: "confirmed" },
    ]);
  });

  it("removes a sold unit in one action", () => {
    const state = run([
      { type: "manual", at: 1000, action: { kind: "addBench", unitId: "DA_Draven19", star: 2 } },
      { type: "manual", at: 1500, action: { kind: "remove", key: "b1" } },
    ]);
    expect(view(state, 1500).bench).toEqual([]);
  });

  it("corrects the star of a bench unit in place and marks it confirmed", () => {
    const state = run([
      { type: "purchase", at: 1000, unitId: "DA_Varus19" },
      { type: "purchase", at: 1100, unitId: "DA_Gnar19" },
      { type: "manual", at: 2000, action: { kind: "setStar", key: "b1", star: 2 } },
    ]);
    expect(view(state, 2000).bench).toEqual([
      { key: "b1", unitId: "DA_Varus19", star: 2, status: "confirmed" },
      { key: "b2", unitId: "DA_Gnar19", star: 1, status: "inferred" },
    ]);
  });
});

describe("board from the game file", () => {
  it("is current within the planning phase it was written in", () => {
    const state = run([planning(1000), fileBoard(2000, piece("DA_Varus19", 2))]);
    expect(view(state, 2500).board).toMatchObject({
      units: [{ unitId: "DA_Varus19", star: 2 }],
      source: "file",
      current: true,
    });
  });

  it("goes stale when the next planning phase starts without a new file", () => {
    const state = run([
      planning(1000),
      fileBoard(2000, piece("DA_Varus19", 2)),
      { type: "phase", at: 30_000, phase: "combat" },
      planning(60_000),
    ]);
    expect(view(state, 61_000).board).toMatchObject({ source: "file", current: false });
  });
});

describe("source priority", () => {
  const manualBoard = (at: number, ...units: ReturnType<typeof piece>[]): StateEvent => ({
    type: "manual",
    at,
    action: { kind: "setBoard", units },
  });

  it("keeps the user's board over the file within the same planning phase", () => {
    const state = run([
      planning(1000),
      manualBoard(1500, piece("DA_Draven19", 2)),
      fileBoard(2000, piece("DA_Varus19", 2)),
    ]);
    expect(view(state, 2500).board).toMatchObject({
      source: "manual",
      units: [{ unitId: "DA_Draven19" }],
    });
  });

  it("switches back to the file once it recovers in a later phase", () => {
    // The file failed in round 1, so the user entered the board; it is back in round 2.
    const state = run([
      planning(1000),
      manualBoard(1500, piece("DA_Draven19", 2)),
      planning(60_000),
      fileBoard(61_000, piece("DA_Draven19", 2), piece("DA_Varus19", 1)),
    ]);
    expect(view(state, 61_500).board).toMatchObject({ source: "file", current: true });
    expect(view(state, 61_500).board?.units).toHaveLength(2);
  });
});

describe("gold and level", () => {
  const screen = (at: number, gold: number, level?: number): StateEvent => ({
    type: "screen",
    at,
    gold,
    ...(level === undefined ? {} : { level }),
  });
  const setGold = (at: number, value: number): StateEvent => ({
    type: "manual",
    at,
    action: { kind: "setGold", value },
  });

  it("uses a screen reading for about 5 seconds, then reports unknown", () => {
    const state = run([planning(1000), screen(2000, 34, 6)]);
    expect(view(state, 6999)).toMatchObject({
      gold: { value: 34, source: "screen" },
      level: { value: 6, source: "screen" },
    });
    expect(view(state, 7001)).toMatchObject({ gold: null, level: null });
  });

  it("prefers manual gold over the screen within the same phase", () => {
    const state = run([planning(1000), setGold(1500, 50), screen(2000, 34)]);
    expect(view(state, 2500).gold).toEqual({ value: 50, source: "manual" });
  });

  it("forgets manual gold when the next planning phase starts", () => {
    const state = run([planning(1000), setGold(1500, 50), planning(60_000)]);
    expect(view(state, 60_500).gold).toBeNull();
  });
});

describe("bench reconciliation against the board", () => {
  it("keeps the bench across planning phases", () => {
    const state = run([
      planning(1000),
      { type: "manual", at: 1500, action: { kind: "addBench", unitId: "DA_Kaisa19", star: 1 } },
      planning(60_000),
      planning(120_000),
    ]);
    expect(view(state, 120_500).bench).toMatchObject([{ unitId: "DA_Kaisa19", status: "confirmed" }]);
  });

  it("marks a unit that left the board, with no sale on record, as whereabouts unknown", () => {
    const state = run([
      planning(1000),
      fileBoard(2000, piece("DA_Draven19", 2), piece("DA_Vayne19", 1)),
      planning(60_000),
      fileBoard(61_000, piece("DA_Vayne19", 1)),
    ]);
    expect(view(state, 61_500).bench).toMatchObject([
      { unitId: "DA_Draven19", star: 2, status: "unknown" },
    ]);
  });

  it("takes a unit off the bench when it shows up on the board", () => {
    const state = run([
      planning(1000),
      fileBoard(2000, piece("DA_Vayne19", 1)),
      { type: "purchase", at: 3000, unitId: "DA_Pyke19" },
      planning(60_000),
      fileBoard(61_000, piece("DA_Vayne19", 1), piece("DA_Pyke19", 1)),
    ]);
    expect(view(state, 61_500).bench).toEqual([]);
  });

  it("brings back an unknown unit when it returns to the board", () => {
    const state = run([
      planning(1000),
      fileBoard(2000, piece("DA_Draven19", 2)),
      planning(60_000),
      fileBoard(61_000),
      planning(120_000),
      fileBoard(121_000, piece("DA_Draven19", 2)),
    ]);
    expect(view(state, 121_500).bench).toEqual([]);
  });
});

describe("star-ups", () => {
  it("consumes bench copies when a board unit combines, without marking anything unknown", () => {
    const state = run([
      planning(1000),
      fileBoard(2000, piece("DA_Vayne19", 1), piece("DA_Kaisa19", 1)),
      { type: "purchase", at: 3000, unitId: "DA_Vayne19" },
      { type: "purchase", at: 3100, unitId: "DA_Vayne19" },
      planning(60_000),
      fileBoard(61_000, piece("DA_Vayne19", 2), piece("DA_Kaisa19", 1)),
    ]);
    expect(view(state, 61_500).bench).toEqual([]);
  });

  it("combines three bench copies into one higher-star unit when the log reports a star-up", () => {
    const state = run([
      planning(1000),
      fileBoard(2000, piece("DA_Kaisa19", 1)),
      { type: "purchase", at: 3000, unitId: "DA_Olaf19" },
      { type: "purchase", at: 3100, unitId: "DA_Olaf19" },
      { type: "purchase", at: 3200, unitId: "DA_Olaf19" },
      { type: "starUp", at: 3201, unitId: "DA_Olaf19", star: 2 },
    ]);
    expect(view(state, 3500).bench).toMatchObject([
      { unitId: "DA_Olaf19", star: 2, status: "inferred" },
    ]);
  });

  it("leaves the combined unit on the board when one copy was already there", () => {
    const state = run([
      planning(1000),
      fileBoard(2000, piece("DA_Olaf19", 1)),
      { type: "purchase", at: 3000, unitId: "DA_Olaf19" },
      { type: "purchase", at: 3100, unitId: "DA_Olaf19" },
      { type: "starUp", at: 3101, unitId: "DA_Olaf19", star: 2 },
    ]);
    expect(view(state, 3500).bench).toEqual([]);
  });
});

describe("game boundaries", () => {
  it("starts from a clean state at the first carousel after a game ended", () => {
    const state = run([
      { type: "phase", at: 1000, phase: "draft" },
      planning(2000),
      fileBoard(3000, piece("DA_Varus19", 2)),
      { type: "purchase", at: 4000, unitId: "DA_Gnar19" },
      { type: "gameEnd", at: 5000 },
      { type: "gameEnd", at: 5001 },
      { type: "phase", at: 9000, phase: "draft" },
    ]);
    expect(view(state, 9000)).toMatchObject({
      round: { index: 0, label: "1-1", phase: "draft" },
      board: null,
      bench: [],
    });
  });
});

describe("health and standing", () => {
  it("come from the latest game file and are unknown before it", () => {
    expect(view(run([planning(1000)]), 1000)).toMatchObject({ health: null, standing: null });
    const state = run([
      planning(1000),
      { type: "fileBoard", at: 2000, health: 66, standing: 4, board: [] },
    ]);
    expect(view(state, 2000)).toMatchObject({ health: 66, standing: 4 });
  });
});

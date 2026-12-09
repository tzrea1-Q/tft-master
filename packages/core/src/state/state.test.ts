import { describe, expect, it } from "vitest";
import { initialState, reduce, view, type ManualAction, type StateEvent } from "./index.ts";

const run = (events: StateEvent[]) => events.reduce(reduce, initialState());

const piece = (unitId: string, star = 1, items: string[] = []) => ({ unitId, star, items });
// The log only says which phase ended: planning starts when combat ends, and the other way round.
const planning = (at: number): StateEvent => ({ type: "phaseEnd", at, phase: "combat" });
const combat = (at: number): StateEvent => ({ type: "phaseEnd", at, phase: "planning" });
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
    const bench = ids([combat(1), fileBoard(2, piece("DA_Left")), ...buy(9), combat(2000), fileBoard(2001)]);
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
      combat(500),
      fileBoard(600, piece("DA_Draven19", 2)),
      combat(700),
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

describe("rounds and phases", () => {
  const start: StateEvent = { type: "phaseEnd", at: 0, phase: "draft" };

  it("plans from the end of a combat to the next, then fights", () => {
    const at = (...events: StateEvent[]) => view(run([start, ...events]), 99_000).round;
    expect(at()).toEqual({ index: 1, label: "1-2", phase: "planning", phaseAt: 0 });
    expect(at(combat(10))).toEqual({ index: 1, label: "1-2", phase: "combat", phaseAt: 10 });
    expect(at(combat(10), planning(20))).toEqual({ index: 2, label: "1-3", phase: "planning", phaseAt: 20 });
  });

  it("goes to the carousel after x-3, which is no planning phase", () => {
    const rounds = (n: number, from: number) => Array.from({ length: n }, (_, i) => [combat(from + i), planning(from + i + 0.5)]).flat();
    const toCarousel = [start, ...rounds(6, 1)];
    expect(view(run(toCarousel), 99).round).toMatchObject({ index: 6, label: "2-4", phase: "draft" });
    expect(view(run([...toCarousel, { type: "phaseEnd", at: 50, phase: "draft" }]), 99).round)
      .toMatchObject({ index: 7, label: "2-5", phase: "planning" });
  });

  it("counts one planning phase around a carousel when the game's start was not seen", () => {
    const state = run([combat(1), planning(2), { type: "phaseEnd", at: 30, phase: "draft" }]);
    expect(view(state, 40).round).toEqual({ index: 2, label: null, phase: "planning", phaseAt: 30 });
  });
});

describe("board from the game file", () => {
  it("is what the player took into combat, and still the latest in the next planning phase", () => {
    const events = [planning(1000), combat(30_000), fileBoard(31_000, piece("DA_Varus19", 2))];
    const board = { units: [{ unitId: "DA_Varus19", star: 2 }], source: "file", round: 1, current: true };
    expect(view(run(events), 32_000).board).toMatchObject(board);
    expect(view(run([...events, planning(60_000)]), 61_000).board).toMatchObject(board);
  });

  it("goes stale when a planning phase ends without a new file", () => {
    const state = run([planning(1000), combat(30_000), fileBoard(31_000, piece("DA_Varus19", 2)), planning(60_000), combat(90_000)]);
    expect(view(state, 95_000).board).toMatchObject({ source: "file", current: false });
  });
});

describe("source priority", () => {
  const manualBoard = (at: number, ...units: ReturnType<typeof piece>[]): StateEvent => ({
    type: "manual",
    at,
    action: { kind: "setBoard", units },
  });
  const entered = [
    planning(1000), combat(30_000), fileBoard(31_000, piece("DA_Varus19", 2)),
    planning(60_000), manualBoard(65_000, piece("DA_Draven19", 2)),
  ];

  it("prefers the user's board while planning, also over the file written when somebody is knocked out", () => {
    const state = run([...entered, fileBoard(66_000, piece("DA_Varus19", 2))]);
    expect(view(state, 67_000)).toMatchObject({
      board: { source: "manual", current: true, units: [{ unitId: "DA_Draven19" }] },
      health: 100,
    });
  });

  it("takes the board the player went into combat with over the one they entered before", () => {
    const state = run([...entered, combat(90_000), fileBoard(91_000, piece("DA_Draven19", 2), piece("DA_Varus19", 1))]);
    expect(view(state, 91_500).board).toMatchObject({ source: "file", round: 2, current: true });
    expect(view(state, 91_500).board?.units).toHaveLength(2);
  });

  it("keeps a correction made during combat over a later file of the same combat", () => {
    const state = run([
      ...entered, combat(90_000), fileBoard(91_000, piece("DA_Varus19", 2)),
      manualBoard(95_000, piece("DA_Draven19", 3)), fileBoard(110_000, piece("DA_Varus19", 2)),
    ]);
    expect(view(state, 111_000).board).toMatchObject({ source: "manual", units: [{ unitId: "DA_Draven19", star: 3 }] });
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

  it("keeps manual gold through the combat, and forgets it when the next planning phase starts", () => {
    const events = [planning(1000), setGold(1500, 50), combat(30_000)];
    expect(view(run(events), 40_000).gold?.value).toBe(50);
    expect(view(run([...events, planning(60_000)]), 60_500).gold).toBeNull();
  });
});

describe("screen readings", () => {
  const reading = (at: number, stage: string | null): StateEvent => ({
    type: "screen", at, stage, gold: 34, level: 6, xp: { have: 12, need: 36 },
    shop: [{ kind: "unit", unitId: "DA_Kaisa19" }, { kind: "empty" }, { kind: "other" }, { kind: "empty" }, { kind: "empty" }],
  });
  const start: StateEvent = { type: "phaseEnd", at: 1000, phase: "draft" }; // into 1-2

  it("gives the XP and the shop", () => {
    const v = view(run([start, reading(2000, "1-2")]), 3000);
    expect(v.xp).toEqual({ have: 12, need: 36 });
    expect(v.shop?.[0]).toEqual({ kind: "unit", unitId: "DA_Kaisa19" });
    expect(view(run([start, reading(2000, "1-2")]), 7001)).toMatchObject({ xp: null, shop: null });
  });

  it("ignores a reading of another round, but not one whose round could not be read", () => {
    expect(view(run([start, reading(2000, "2-1")]), 3000).gold).toBeNull();
    expect(view(run([start, reading(2000, null)]), 3000).gold?.value).toBe(34);
  });

  it("holds into combat, but not past the income at the start of planning", () => {
    const inCombat = [start, reading(2000, "1-2"), combat(2500)];
    expect(view(run(inCombat), 3000).gold?.value).toBe(34);
    expect(view(run([...inCombat, planning(3000)]), 3100)).toMatchObject({ gold: null, shop: null });
  });

  it("empties the slot a purchase came from before the screen is read again", () => {
    const v = view(run([start, reading(2000, "1-2"), { type: "purchase", at: 2100, unitId: "DA_Kaisa19" }]), 3000);
    expect(v.shop?.[0]).toEqual({ kind: "empty" });
    expect(v.bench).toMatchObject([{ unitId: "DA_Kaisa19" }]);
  });

  it("keeps a locked lineup for the game", () => {
    const lock: StateEvent = { type: "manual", at: 1500, action: { kind: "lockLineup", lineupId: "7" } };
    expect(view(run([start, lock, combat(2000), planning(3000)]), 3100).lockedLineup).toBe("7");
    expect(view(run([start, lock, { type: "gameEnd", at: 4000 }, { ...start, at: 5000 }]), 5100).lockedLineup).toBeNull();
  });

  it("keeps the augments taken and the lineup picked for the game, three augments at most", () => {
    const act = (at: number, action: ManualAction): StateEvent => ({ type: "manual", at, action });
    const events = [start, act(1500, { kind: "pickLineup", lineupId: "8" }),
      ...["A", "B", "B", "C", "D"].map((id, i) => act(1600 + i, { kind: "takeAugment", augmentId: `DA_${id}` })),
      act(1700, { kind: "dropAugment", augmentId: "DA_C" })];
    expect(view(run(events), 1800)).toMatchObject({ pickedLineup: "8", augments: ["DA_B", "DA_D"] });
    expect(view(run([...events, { type: "gameEnd", at: 4000 }, { ...start, at: 5000 }]), 5100)).toMatchObject({ pickedLineup: null, augments: [] });
  });

  it("keeps nothing of a game that is over but where it ended, and starts over with a new log", () => {
    const act = (at: number, action: ManualAction): StateEvent => ({ type: "manual", at, action });
    const played = [start, reading(2000, "1-2"), act(2100, { kind: "lockLineup", lineupId: "7" }), act(2200, { kind: "takeAugment", augmentId: "DA_A" }),
      { type: "fileBoard", at: 2300, health: 40, standing: 4, board: [{ unitId: "DA_Kaisa19", star: 2, items: [] }] } satisfies StateEvent];
    const over = run([...played, { type: "gameEnd", at: 3000 }]);
    expect(view(over, 3100)).toMatchObject({
      ended: true, round: null, board: null, bench: [], gold: null, shop: null, lockedLineup: null, augments: [], items: null, health: 40, standing: 4,
    });
    // The final write has the placement; the screen and the user change nothing any more.
    const later = run([...played, { type: "gameEnd", at: 3000 }, { type: "fileBoard", at: 3200, health: 0, standing: 5, board: [] },
      reading(3300, null), act(3400, { kind: "lockLineup", lineupId: "8" })]);
    expect(view(later, 3500)).toMatchObject({ ended: true, board: null, standing: 5, gold: null, lockedLineup: null });
    expect(view(run([...played, { type: "gameStart", at: 4000 }]), 4100)).toMatchObject({ ended: false, round: null, board: null, standing: null, augments: [] });
  });

  it("keeps the items last seen on the item bench until it is seen again, for the game", () => {
    const bench = (at: number, items: string[] | null): StateEvent => ({ type: "screen", at, stage: "1-2", gold: 34, level: 6, items });
    expect(view(run([start]), 1500).items).toBeNull();
    const seen = [start, bench(2000, ["DA_Tear", "DA_Tear"])];
    expect(view(run(seen), 60_000).items).toEqual(["DA_Tear", "DA_Tear"]);
    expect(view(run([...seen, bench(3000, null), reading(3500, "1-2")]), 4000).items).toEqual(["DA_Tear", "DA_Tear"]);
    expect(view(run([...seen, bench(3000, [])]), 4000).items).toEqual([]);
    expect(view(run([...seen, { type: "gameEnd", at: 4000 }, { ...start, at: 5000 }]), 5100).items).toBeNull();
  });

  it("gives no XP for a level the user corrected", () => {
    const v = view(run([start, reading(2000, "1-2"), { type: "manual", at: 2100, action: { kind: "setLevel", value: 7 } }]), 3000);
    expect(v).toMatchObject({ level: { value: 7, source: "manual" }, xp: null });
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
      combat(1000),
      fileBoard(2000, piece("DA_Draven19", 2), piece("DA_Vayne19", 1)),
      combat(60_000),
      fileBoard(61_000, piece("DA_Vayne19", 1)),
    ]);
    expect(view(state, 61_500).bench).toMatchObject([
      { unitId: "DA_Draven19", star: 2, status: "unknown" },
    ]);
  });

  it("takes a unit off the bench when it shows up on the board", () => {
    const state = run([
      combat(1000),
      fileBoard(2000, piece("DA_Vayne19", 1)),
      { type: "purchase", at: 3000, unitId: "DA_Pyke19" },
      combat(60_000),
      fileBoard(61_000, piece("DA_Vayne19", 1), piece("DA_Pyke19", 1)),
    ]);
    expect(view(state, 61_500).bench).toEqual([]);
  });

  it("brings back an unknown unit when it returns to the board", () => {
    const state = run([
      combat(1000),
      fileBoard(2000, piece("DA_Draven19", 2)),
      combat(60_000),
      fileBoard(61_000),
      combat(120_000),
      fileBoard(121_000, piece("DA_Draven19", 2)),
    ]);
    expect(view(state, 121_500).bench).toEqual([]);
  });
});

describe("star-ups", () => {
  it("consumes bench copies when a board unit combines, without marking anything unknown", () => {
    const state = run([
      combat(1000),
      fileBoard(2000, piece("DA_Vayne19", 1), piece("DA_Kaisa19", 1)),
      { type: "purchase", at: 3000, unitId: "DA_Vayne19" },
      { type: "purchase", at: 3100, unitId: "DA_Vayne19" },
      combat(60_000),
      fileBoard(61_000, piece("DA_Vayne19", 2), piece("DA_Kaisa19", 1)),
    ]);
    expect(view(state, 61_500).bench).toEqual([]);
  });

  it("combines three bench copies into one higher-star unit when the log reports a star-up", () => {
    const state = run([
      combat(1000),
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
      combat(1000),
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
      { type: "phaseEnd", at: 1000, phase: "draft" },
      combat(2000),
      fileBoard(3000, piece("DA_Varus19", 2)),
      { type: "purchase", at: 4000, unitId: "DA_Gnar19" },
      { type: "gameEnd", at: 5000 },
      { type: "gameEnd", at: 5001 },
      { type: "phaseEnd", at: 9000, phase: "draft" },
    ]);
    expect(view(state, 9000)).toMatchObject({
      round: { index: 1, label: "1-2", phase: "planning" },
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

describe("the gold and level last seen", () => {
  const shown: StateEvent = { type: "screen", at: 2000, gold: 34, level: 6, xp: { have: 2, need: 36 } };

  it("are kept when planning begins and when the reading has expired", () => {
    const state = run([planning(1000), shown]);
    expect(view(state, 2000).seen).toEqual({ gold: 34, level: 6, xp: { have: 2, need: 36 }, rounds: 0 });
    const next = [combat(3000), planning(4000)].reduce(reduce, state);
    expect(view(next, 4000)).toMatchObject({ gold: null, level: null, seen: { gold: 34, level: 6 } });
    expect(view(state, 60_000)).toMatchObject({ gold: null, seen: { gold: 34, rounds: 0 } });
  });

  it("are the ones entered by hand, if that was later", () => {
    const state = run([planning(1000), shown, { type: "manual", at: 3000, action: { kind: "setLevel", value: 7 } }]);
    expect(view(state, 3000).seen).toEqual({ gold: 34, level: 7, xp: null, rounds: 0 });
  });
});

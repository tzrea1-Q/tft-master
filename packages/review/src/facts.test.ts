import { NO_ADVICE, type Advice, type EngineDb, type EngineLineup, type EngineSeason, type Piece, type StateView } from "@tft-master/core";
import type { Frame, GameRow, RecordedEvent } from "@tft-master/record";
import { describe, expect, it } from "vitest";
import { reviewFacts } from "./facts.ts";
import { frameView, gameView, reviewable } from "./views.ts";
import { renderFacts, renderFrame } from "./render.ts";

const db: EngineDb = {
  units: [
    { id: "A", name: "阿", cost: 4, traitIds: [], role: "物理射手" },
    { id: "B", name: "贝", cost: 1, traitIds: [], role: "物理坦克" },
    { id: "C", name: "西", cost: 4, traitIds: [], role: "魔法术师" },
    { id: "D", name: "迪", cost: 2, traitIds: [], role: "魔法坦克" },
    { id: "E", name: "伊", cost: 1, traitIds: [], role: "物理战士" },
  ],
  traits: [],
  items: [],
};

const season: EngineSeason = {
  shopOdds: { byLevel: {} },
  poolCopies: { byCost: { 1: { copies: 30 }, 2: { copies: 25 }, 4: { copies: 10 } } },
  xpToNextLevel: { byLevel: {} },
  economy: { rerollCost: 2, shopSlots: 5, xpPerPurchase: { gold: 4, xp: 4 }, interest: { perGold: 10, max: 5 } },
  unlocks: { units: [] },
  strategy: {
    shop: { rules: [], otherwise: "", tooExpensive: "", costsInterest: "", keepsGold: "" },
    stapleShare: 0.3, lowHealth: 30, levels: [],
    tempos: {
      reroll5: { name: "", rollAt: 5, slow: true, levels: [] },
      reroll6: { name: "", rollAt: 6, slow: true, levels: [] },
      reroll7: { name: "", rollAt: 7, slow: true, levels: [] },
      fast8: { name: "", rollAt: 8, levels: [] },
      fast9: { name: "", rollAt: 9, levels: [] },
    },
  },
};

const unit = (unitId: string, carry = false) => ({ unitId, star: 2, items: [], carry });
/** Fast lineup on A; the other on C, rated higher by its guide. */
const lineups: EngineLineup[] = [
  { id: "LA", name: "阿体系", tempo: "fast8", grade: "D", units: [unit("A", true), unit("B"), unit("D")] },
  { id: "LC", name: "西体系", tempo: "fast8", grade: "S", units: [unit("C", true), unit("D"), unit("E")] },
];

const LABELS = ["1-2", "1-3", "1-4", "2-1", "2-2", "2-3", "2-5", "2-6", "2-7", "3-1", "3-2", "3-3", "3-5"];

interface Round {
  /** Instead of the usual order of rounds. */
  label?: string;
  health?: number;
  board?: Piece[];
  level?: number;
  plan?: string | null;
  status?: "open" | "leaning" | "settled" | "locked";
  todo?: string[];
  coach?: string[];
  /** Opponents' boards, by puuid. */
  others?: Record<string, Piece[]>;
}

const p = (unitId: string, star = 1): Piece => ({ unitId, star, items: [] });

function state(r: Round, label: string, index: number): StateView {
  return {
    ended: false, health: r.health ?? 100, standing: 4,
    round: { index, label, phase: "combat", phaseAt: 0 },
    gold: null, level: r.level === undefined ? null : { value: r.level, source: "screen" }, xp: null, shop: null,
    board: { units: r.board ?? [], source: "file", round: index, current: true },
    bench: [], lockedLineup: null, pickedLineup: null, augments: [], items: null, seen: null,
  };
}

function raw(me: Round, others: Record<string, Piece[]>): string {
  const player = (puuid: string, board: Piece[]) => ({
    PUUID: puuid, riotIdGameName: `name-${puuid}`, health: 100, ffaStanding: 1,
    boardPieces: board.map((b) => ({ championName: b.unitId, starLevel: b.star, itemNames: [], price: 1 })),
  });
  return JSON.stringify({
    gameId: 1, queueId: 1100,
    statsBlock: { gameLengthSeconds: 1, setCoreName: "x", players: [player("me", me.board ?? []), ...Object.entries(others).map(([id, b]) => player(id, b))] },
  });
}

function record(rounds: Round[]): { frames: Frame[]; game: GameRow } {
  let others: Record<string, Piece[]> = { o1: [], o2: [] };
  const frames = rounds.map((r, i): Frame => {
    others = r.others ?? others;
    const label = r.label ?? LABELS[i]!;
    const advice: Advice = {
      ...NO_ADVICE,
      plan: { ...NO_ADVICE.plan, lineupId: r.plan ?? null, status: r.status ?? (r.plan ? "leaning" : "open") },
      todo: (r.todo ?? []).map((text) => ({ kind: "level", text })),
    };
    return {
      gameId: 1, roundIndex: i + 1, label, at: i, state: state(r, label, i + 1), advice, raw: raw(r, others),
      coach: (r.coach ?? []).map((directive, id) => ({ id, question: "", status: "done", directive, reasons: [], expand: null, problems: [], rewritten: false, error: null })),
    };
  });
  const game: GameRow = { id: 1, source: "replay", startedAt: 0, endedAt: 1, placement: 5, lastLabel: LABELS[rounds.length - 1]!, dataVersion: null, selfPuuid: "me", library: null };
  return { frames, game };
}

const review = (rounds: Round[], events: RecordedEvent[] = []) => reviewFacts({ ...record(rounds), events, lineups, season, db });

describe("reviewFacts", () => {
  it("numbers opponents by first appearance and leaves the player out", () => {
    const facts = review([{ others: { x: [], y: [] } }]);
    expect(facts.opponents).toEqual([{ n: 1, name: "name-x" }, { n: 2, name: "name-y" }]);
  });

  it("tells the health lost in each combat, and wins from losses only against players", () => {
    const facts = review([{ health: 100 }, { health: 100 }, { health: 100 }, { health: 100 }, { health: 92 }, { health: 92 }]);
    expect(facts.rounds.map((r) => [r.at.label, r.lost, r.result])).toEqual([
      ["1-2", 0, null], ["1-3", 0, null], ["1-4", 0, null], ["2-1", 8, "loss"], ["2-2", 0, "win"], ["2-3", null, null],
    ]);
  });

  it("counts no more than what was left for the blow that knocks the player out", () => {
    const facts = review([{}, {}, {}, { health: 33 }, { health: -99 }]);
    expect(facts.rounds.map((r) => [r.health, r.lost])).toEqual([[100, 0], [100, 0], [100, 67], [33, 33], [0, null]]);
  });

  it("finds the round where the played lineup was first seen to be contested, and what was there instead", () => {
    const mine = [p("A"), p("B"), p("D")];
    const rival = [p("A"), p("B"), p("D")];
    const facts = review([
      {}, {}, {},
      { board: mine, plan: "LA" },
      { board: mine, plan: "LA", others: { o1: rival, o2: [] } },
      { board: mine, plan: "LA", others: { o1: rival, o2: [p("A", 2)] } },
      { board: mine, plan: "LA", status: "settled", others: { o1: rival, o2: [p("A", 2)] } },
    ]);
    expect(facts.lineup.played).toBe("LA");
    expect(facts.lineup.since?.label).toBe("2-1");
    expect(facts.lineup.signal?.at.label).toBe("2-3");
    expect(facts.lineup.signal?.rivals).toEqual([1, 2]);
    expect(facts.lineup.signal?.keys).toEqual([{ unitId: "A", pool: 10, mine: 1, others: [{ n: 1, copies: 1 }, { n: 2, copies: 3 }] }]);
    expect(facts.lineup.better).toMatchObject({ lineupId: "LC", keep: ["D"], drop: ["A", "B"] });
  });

  it("takes no single round of somebody holding a pair for a signal", () => {
    const mine = [p("A"), p("B"), p("D")];
    const facts = review([
      {}, {}, {},
      { board: mine, plan: "LA", others: { o1: [p("A", 2)], o2: [p("A", 2)] } },
      { board: mine, plan: "LA", others: { o1: [p("C")], o2: [] } },
    ]);
    expect(facts.lineup.signal).toBeNull();
  });

  it("leaves a contest once the lineup is built to hindsight", () => {
    const mine = [p("A"), p("B"), p("D")];
    const rival = [p("A", 2), p("B"), p("D")];
    const late = { board: mine, plan: "LA", others: { o1: rival, o2: rival } };
    const facts = review([{}, {}, {}, { board: mine, plan: "LA" }, { ...late, label: "5-1" }, { ...late, label: "5-2" }]);
    expect(facts.lineup.signal).toBeNull();
    expect(facts.lineup.later?.at.label).toBe("5-2");
  });

  it("tells when the guide's ways out first held, contested ones too, and whether the plan left (issue 28)", () => {
    const mine = [p("A"), p("B"), p("D")];
    const rival = [p("A"), p("B"), p("D")];
    const withExits = lineups.map((l) => (l.id !== "LA" ? l : {
      ...l, exits: [{ when: { kind: "contested" as const, rivals: 1 }, to: "LC" }, { when: { kind: "health" as const, below: 50 }, stabilize: true }],
    }));
    const facts = reviewFacts({ ...record([
      {}, {}, {},
      { board: mine, plan: "LA" },
      { board: mine, plan: "LA", others: { o1: rival, o2: [] } },
      { board: mine, plan: "LC", health: 40, others: { o1: rival, o2: [] } },
    ]), events: [], lineups: withExits, season, db });
    expect(facts.lineup.exits).toEqual([
      { at: { roundIndex: 5, label: "2-2" }, lineupId: "LA", text: "攻略的退路：有 1 家在玩，转西体系", taken: true },
    ]);
    expect(renderFacts(facts, db, withExits)).toContain("[2-2] 「阿体系」的攻略写的退路：有 1 家在玩，转西体系；当时转了");
  });

  it("has no signal when nobody else goes for it", () => {
    const mine = [p("A"), p("B"), p("D")];
    const facts = review([{}, {}, {}, { board: mine, plan: "LA" }, { board: mine, plan: "LA", others: { o1: [p("C", 2)], o2: [] } }]);
    expect(facts.lineup.signal).toBeNull();
    expect(facts.lineup.better).toBeNull();
  });

  it("tells hindsight apart: rivals that came after the signal", () => {
    const mine = [p("A"), p("B"), p("D")];
    const rival = [p("A"), p("B"), p("D")];
    const facts = review([
      {}, {}, {},
      { board: mine, plan: "LA", others: { o1: rival, o2: [p("A", 2)], o3: [] } },
      { board: mine, plan: "LA", others: { o1: rival, o2: [p("A", 2)], o3: rival } },
    ]);
    expect(facts.lineup.signal?.at.label).toBe("2-1");
    expect(facts.lineup.later?.at.label).toBe("2-2");
    expect(facts.lineup.later?.rivals).toEqual([1, 2, 3]);
  });

  it("follows changes of the plan and dates the played lineup from the last change", () => {
    const facts = review([{}, {}, {}, { plan: "LC" }, { plan: "LC" }, { plan: "LA" }, { plan: "LA" }]);
    expect(facts.lineup.changes.map((c) => [c.at.label, c.from, c.to])).toEqual([["2-1", null, "LC"], ["2-3", "LC", "LA"]]);
    expect(facts.lineup.since?.label).toBe("2-3");
  });

  it("picks at most three key rounds, the heaviest losses and changes first, in order of play", () => {
    const facts = review([
      {}, {}, {},
      { health: 100, plan: "LC" }, { health: 100, plan: "LC" }, { health: 100, plan: "LC" }, { health: 100, plan: "LA" },
      { health: 80, plan: "LA" }, { health: 80, plan: "LA" }, { health: 78, plan: "LA" }, { health: 60, plan: "LA" }, { health: 60, plan: "LA" },
    ]);
    // 2-5 changes the lineup and loses 20 after three wins; 3-1 loses 18; 2-1 and 3-2 are windows, the earlier first.
    expect(facts.keyRounds.map((k) => [k.at.label, k.why])).toEqual([
      ["2-1", ["window"]], ["2-5", ["loss", "change", "streak"]], ["3-1", ["loss"]],
    ]);
  });

  it("says what the player did in a key round and what the assistant said", () => {
    const facts = review([
      {}, {}, {},
      { health: 100, level: 4, board: [p("A"), p("B")] },
      { health: 100, level: 5, board: [p("A", 2), p("D")], todo: ["升 5 级"], coach: ["升 5 级，留金克丝对子"] },
      { health: 70, level: 5 },
    ], [{ gameId: 1, at: 0, roundIndex: 5, kind: "purchase", data: { unitId: "D" } }]);
    const key = facts.keyRounds.find((k) => k.at.label === "2-2")!;
    expect(key.did).toEqual({
      bought: ["D"], skipped: [], added: ["D"], removed: ["B"], starred: ["A"], level: [4, 5], gold: [null, null], lineup: [null, null],
    });
    expect(key.said).toEqual({ todo: ["升 5 级"], mustBuy: [], coach: ["升 5 级，留金克丝对子"] });
  });

  it("goes by what was shown during the round where the record has it, and finds the musts not bought", () => {
    const shown = (at: number, todo: string[], mustBuy: string[]): RecordedEvent =>
      ({ gameId: 1, at, roundIndex: 5, kind: "shown", data: { lineupId: null, status: "open", todo, mustBuy } });
    const facts = review([{}, {}, {}, { health: 100 }, { health: 100, todo: ["存钱"] }, { health: 70 }], [
      shown(1, ["升 5 级"], ["A"]),
      shown(2, ["升 5 级"], ["A", "B"]),
      { gameId: 1, at: 3, roundIndex: 5, kind: "purchase", data: { unitId: "B" } },
    ]);
    const key = facts.keyRounds.find((k) => k.at.label === "2-2")!;
    expect(key.said).toMatchObject({ todo: ["升 5 级"], mustBuy: ["A", "B"] });
    expect(key.did.skipped).toEqual(["A"]);
  });

  it("takes the opening from 2-1", () => {
    const facts = review([{}, {}, {}, { board: [p("A", 2), p("B"), p("B")] }]);
    expect(facts.opening?.at.label).toBe("2-1");
    expect(facts.opening?.pairs).toEqual([{ unitId: "A", copies: 3 }, { unitId: "B", copies: 2 }]);
  });

  it("names what the record lacks", () => {
    expect(review([{}]).missing).toEqual(["screen", "augments"]);
    expect(review([{ level: 3 }]).missing).toEqual(["augments"]);
    expect(review([{ level: 3, others: {} }]).missing).toEqual(["augments", "opponents"]);
  });
});

describe("review views", () => {
  it("opens one round with everyone's board, opponents numbered as in the facts", () => {
    const { frames } = record([{ board: [p("A")], others: { y: [p("C", 2)], x: [] } }, { others: { x: [p("B")], y: [] } }]);
    const view = frameView(frames, 2, "me")!;
    expect(view.at.label).toBe("1-3");
    expect(view.opponents).toEqual([
      { n: 1, health: 100, standing: 1, board: [] },
      { n: 2, health: 100, standing: 1, board: [p("B")] },
    ]);
    expect(frameView(frames, 9, "me")).toBeNull();
    expect(frameView(frames, 1, null)?.opponents).toBeNull();
  });

  it("lists a game with the plan's lineup of its last round", () => {
    const { frames, game } = record([{ plan: "LC" }, { plan: "LA" }]);
    expect(gameView(game, frames.at(-1)!, lineups)).toMatchObject({ id: 1, placement: 5, lineupId: "LA", lineupName: "阿体系" });
    expect(gameView(game, null, lineups).lineupId).toBeNull();
  });

  it("does not review records from before S11, nor frames without the plan and recommendations", () => {
    const { frames } = record([{}, {}]);
    expect(reviewable([{ gameId: 1, at: 0, roundIndex: 1, kind: "phaseEnd", data: {} }], frames)).toBe(true);
    expect(reviewable([{ gameId: 1, at: 0, roundIndex: 1, kind: "phase", data: {} }], frames)).toBe(false);
    const old = frames.map((f) => ({ ...f, advice: { ...f.advice, plan: undefined, recommend: undefined } })) as unknown as Frame[];
    expect(reviewable([], old)).toBe(false);
    expect(gameView(record([{}]).game, old[0]!, lineups).lineupId).toBeNull();
    expect(frameView(old, 1, "me")?.lineupId).toBeNull();
  });
});

describe("renderFrame", () => {
  it("writes one round with opponents as 对手 n", () => {
    const { frames } = record([{ board: [p("A", 2)], level: 6, plan: "LA", todo: ["升 7 级"], others: { y: [p("C")] } }]);
    const text = renderFrame(frameView(frames, 1, "me")!, db, lineups);
    expect(text).toBe("## [1-2] 这回合的详情\n我：100 血，6 级，目标「阿体系」\n  场上：阿2★\n  引擎当时说：升 7 级\n对手 1：100 血，场上：西1★");
    expect(text).not.toContain("name-y");
  });
});

// The facts of a game's review (issue 26), worked out from its record: what
// the player had, what the others went for, where the lineup was contested and
// what was there instead, and the rounds that mattered. Judged on what could
// be seen in the game at the time; what came later is kept apart.

import {
  exitText, holds, matchLineups, recommend, stageOf,
  type BenchUnit, type EngineDb, type EngineLineup, type EngineSeason, type Piece,
} from "@tft-master/core";
import { GameFileFormatError, parseEogStats, type EogPlayer } from "@tft-master/gamefiles";
import type { Frame, GameRow, RecordedEvent } from "@tft-master/record";
import type {
  Alternative, At, Contest, Copies, ExitFact, KeyReason, KeyRound, LineupReview, Missing, OpeningFacts, Opponent, ReviewFacts, RoundFacts,
} from "@tft-master/core";

export interface ReviewInput {
  game: GameRow;
  frames: readonly Frame[];
  events: readonly RecordedEvent[];
  lineups: readonly EngineLineup[];
  season: EngineSeason;
  db: EngineDb;
}

/** An opponent whose board is this much of a lineup is playing it. */
const RIVAL_MATCH = 0.5;
/** Or who holds this many copies of one of its keys (two stars). */
const RIVAL_COPIES = 3;
/** One rival makes a lineup on levelling contested when others hold this share of a key's pool. */
const CONTESTED_SHARE = 0.3;
/** Lineups looked at for another way to go, best first. */
const ALTERNATIVES = 3;
/** Nor is a way to go one scored much below the lineup played. */
const WORTH = 0.6;
/** Where everyone ended is told by a board this much of a lineup. */
const LOBBY_MATCH = 0.4;
/** A loss this heavy makes a round worth a look. */
const BIG_LOSS = 10;
/** Wins or losses in a row that make the next result a break. */
const STREAK = 3;
const KEY_ROUNDS = 3;
const WINDOWS = ["2-1", "3-2", "4-1", "4-2"];
const WEIGHT = { change: 15, streak: 10, window: 8 };
/** After stage 4 the lineup is built: being contested then is no reason to change it, only an outcome. */
const LAST_STAGE_TO_CHANGE = 4;

const unique = <T>(xs: readonly T[]) => [...new Set(xs)];
const copiesOf = (star: number) => 3 ** (Math.max(1, star) - 1);

function count(units: readonly { unitId: string; star: number }[]): Map<string, number> {
  const owned = new Map<string, number>();
  for (const u of units) owned.set(u.unitId, (owned.get(u.unitId) ?? 0) + copiesOf(u.star));
  return owned;
}

function readPlayers(raw: string | null): EogPlayer[] | null {
  if (raw === null) return null;
  try {
    return parseEogStats(raw).players;
  } catch (error) {
    if (error instanceof GameFileFormatError) return null;
    throw error;
  }
}

const atOf = (f: Frame): At => ({ roundIndex: f.roundIndex, label: f.label });
const boardOf = (f: Frame): readonly Piece[] => f.state.board?.units ?? [];
const benchOf = (f: Frame): readonly BenchUnit[] => f.state.bench;

/** Against another player: not stage 1, not the creeps at x-7. */
function againstPlayer(label: string | null): boolean {
  if (!label) return false;
  const stage = stageOf(label) ?? 1;
  return stage >= 2 && !label.endsWith("-7") && !label.endsWith("-4");
}

export function reviewFacts(input: ReviewInput): ReviewFacts {
  const { game, lineups, season, db } = input;
  const frames = [...input.frames].sort((a, b) => a.roundIndex - b.roundIndex);
  const self = game.selfPuuid;

  // Opponents, numbered by first appearance as in an export.
  const opponents: Opponent[] = [];
  const numberOf = new Map<string, number>();
  const players = frames.map((f) => {
    const all = self === null ? null : readPlayers(f.raw);
    if (!all) return null;
    return all.filter((p) => p.puuid !== self).map((p) => {
      let n = numberOf.get(p.puuid);
      if (n === undefined) {
        n = numberOf.size + 1;
        numberOf.set(p.puuid, n);
        opponents.push({ n, name: p.gameName });
      }
      return { n, board: p.board, owned: count(p.board) };
    });
  });

  const byId = new Map(lineups.map((l) => [l.id, l]));
  const reroll = (l: EngineLineup) => !!l.tempo && !!season.strategy.tempos[l.tempo].slow;
  const poolOf = (unitId: string) => {
    const cost = Math.min(5, db.units.find((u) => u.id === unitId)?.cost ?? 0);
    return season.poolCopies.byCost[String(cost)]?.copies ?? 0;
  };
  /** A carry to three stars: any other player after it is one too many. */
  const wantsThree = (l: EngineLineup) => l.units.some((u) => u.carry && u.star === 3);
  /** The units a lineup cannot do without: what it goes for three stars of, or its carries. */
  const keysOf = (l: EngineLineup) => {
    const carries = l.units.filter((u) => u.carry);
    const three = carries.filter((u) => u.star === 3);
    return unique((three.length ? three : carries).map((u) => u.unitId));
  };

  const contest = (l: EngineLineup, i: number): Contest | null => {
    const others = players[i];
    if (!others) return null;
    const f = frames[i]!;
    const mine = count([...boardOf(f), ...benchOf(f)]);
    const keys: Copies[] = keysOf(l).map((unitId) => ({
      unitId,
      pool: poolOf(unitId),
      mine: mine.get(unitId) ?? 0,
      others: others.flatMap((o) => (o.owned.get(unitId) ? [{ n: o.n, copies: o.owned.get(unitId)! }] : [])),
    }));
    const rivals = others.filter((o) => {
      const best = matchLineups(o.board.map((b) => b.unitId), lineups, 1)[0];
      return (best?.lineupId === l.id && best.ratio >= RIVAL_MATCH) || keys.some((k) => (o.owned.get(k.unitId) ?? 0) >= RIVAL_COPIES);
    }).map((o) => o.n);
    const taken = (k: Copies) => k.others.reduce((s, o) => s + o.copies, 0);
    const contested = reroll(l) || wantsThree(l)
      ? rivals.length >= 1
      : rivals.length >= 2 || (rivals.length === 1 && keys.some((k) => k.pool > 0 && taken(k) >= CONTESTED_SHARE * k.pool));
    return { at: atOf(f), lineupId: l.id, keys, rivals, contested };
  };

  const rounds: RoundFacts[] = frames.map((f, i) => {
    const next = frames[i + 1];
    // The game file goes below zero for the blow that knocks a player out.
    const hp = (x: Frame | undefined) => (x?.state.health === null || x?.state.health === undefined ? null : Math.max(0, x.state.health));
    const health = hp(f);
    const after = hp(next);
    const lost = health !== null && after !== null ? health - after : null;
    return {
      at: atOf(f),
      health,
      standing: f.state.standing,
      level: f.state.level?.value ?? null,
      gold: f.state.gold?.value ?? null,
      lineupId: f.advice.plan.lineupId,
      lost,
      result: lost === null || !againstPlayer(f.label) ? null : lost > 0 ? "loss" : "win",
    };
  });

  return {
    gameId: game.id,
    placement: game.placement,
    lastLabel: game.lastLabel,
    opponents,
    rounds,
    opening: openingOf(frames),
    lineup: lineupReview(),
    keyRounds: keyRounds(),
    missing: missing(),
  };

  function lineupReview(): LineupReview {
    const changes: LineupReview["changes"] = [];
    let previous: string | null = null;
    for (const f of frames) {
      const id = f.advice.plan.lineupId;
      if (id && id !== previous) changes.push({ at: atOf(f), from: previous, to: id });
      if (id) previous = id;
    }
    const last = frames.at(-1);
    const finalMatch = last ? matchLineups(boardOf(last).map((u) => u.unitId), lineups, 1)[0] : undefined;
    const played = previous ?? (finalMatch && finalMatch.ratio >= RIVAL_MATCH ? finalMatch.lineupId : null);
    const lineup = played ? byId.get(played) : undefined;
    const start = played ? frames.findIndex((f) => f.roundIndex >= (changes.findLast((c) => c.to === played)?.at.roundIndex ?? 0)) : -1;
    const since = start >= 0 ? atOf(frames[start]!) : null;

    let signal: Contest | null = null;
    let signalIndex = -1;
    if (lineup && start >= 0) {
      for (let i = start; i < frames.length && (stageOf(frames[i]!.label) ?? 0) <= LAST_STAGE_TO_CHANGE; i++) {
        const c = contest(lineup, i);
        // One round of somebody holding a pair is no signal: it has to hold in the next round seen too.
        const next = players.findIndex((p, j) => j > i && p !== null);
        if (c?.contested && (next < 0 || contest(lineup, next)?.contested)) {
          signal = c;
          signalIndex = i;
          break;
        }
      }
    }
    const better = lineup && signal ? alternative(lineup, signalIndex) : null;

    // Hindsight: the last round with the others' boards.
    const lastSeen = players.findLastIndex((p) => p !== null);
    const end = lineup && lastSeen >= 0 ? contest(lineup, lastSeen) : null;
    const later = end && end.contested && lastSeen !== signalIndex && end.rivals.length > (signal?.rivals.length ?? 0) ? end : null;

    const lobby: LineupReview["lobby"] = [];
    const finalPlayers = lastSeen >= 0 ? readPlayers(frames[lastSeen]!.raw) : null;
    for (const p of finalPlayers ?? []) {
      const m = matchLineups(p.board.map((b) => b.unitId), lineups, 1)[0];
      lobby.push({
        n: p.puuid === self ? 0 : numberOf.get(p.puuid) ?? -1,
        standing: p.puuid === self && game.placement !== null ? game.placement : p.standing,
        lineupId: m && m.ratio >= LOBBY_MATCH ? m.lineupId : null,
        ratio: m ? Math.round(m.ratio * 100) / 100 : 0,
      });
    }
    lobby.sort((a, b) => a.standing - b.standing);
    return { played, changes, since, signal, better, later, lobby, exits: exitFacts() };
  }

  /**
   * The first round each way out of the plan's lineup held (issue 28). Unlike
   * during the game, being contested counts: the others' boards could be seen.
   */
  function exitFacts(): ExitFact[] {
    const out: ExitFact[] = [];
    const seen = new Set<string>();
    frames.forEach((f, i) => {
      const id = f.advice.plan.lineupId;
      const l = id ? byId.get(id) : undefined;
      if (!l?.exits?.length) return;
      const c = contest(l, i);
      const place = {
        label: f.label, board: boardOf(f), bench: benchOf(f), health: f.state.health, augments: f.state.augments,
        items: [...(f.state.items ?? []), ...boardOf(f).flatMap((u) => u.items)],
        ...(c && { rivals: c.rivals.length }),
      };
      l.exits.forEach((e, k) => {
        const key = `${l.id}#${k}`;
        if (seen.has(key) || holds(e.when, l, place) !== true) return;
        seen.add(key);
        const left = [frames[i + 1], frames[i + 2]].some((x) => x && x.advice.plan.lineupId !== l.id);
        out.push({ at: atOf(f), lineupId: l.id, text: exitText(e, lineups, db, season), taken: left });
      });
    });
    return out;
  }

  /** The best of the top routes then that nobody was after. */
  function alternative(played: EngineLineup, i: number): Alternative | null {
    const f = frames[i]!;
    const { routes } = recommend({
      label: f.label, board: boardOf(f), bench: benchOf(f), augments: f.state.augments, ...(f.state.items ? { held: f.state.items } : {}),
    }, lineups, season, db);
    const playedScore = routes.find((r) => r.lineupId === played.id)?.score ?? 0;
    const mine = unique([...boardOf(f), ...benchOf(f)].map((u) => u.unitId));
    for (const r of routes.filter((r) => r.lineupId !== played.id).slice(0, ALTERNATIVES)) {
      const l = byId.get(r.lineupId);
      if (!l || r.score < WORTH * playedScore || contest(l, i)?.contested) continue;
      const uses = new Set([...l.units.map((u) => u.unitId), ...(l.boards?.early ?? []), ...(l.boards?.middle ?? [])]);
      return {
        at: atOf(f), lineupId: l.id, score: r.score, playedScore,
        keep: mine.filter((id) => uses.has(id)), drop: mine.filter((id) => !uses.has(id)),
      };
    }
    return null;
  }

  function keyRounds(): KeyRound[] {
    const scored = rounds.map((r, i) => {
      const why: KeyReason[] = [];
      let score = 0;
      if (r.lost !== null && r.lost >= BIG_LOSS) {
        why.push("loss");
        score += r.lost;
      }
      const before = rounds.slice(0, i).findLast((x) => x.lineupId !== null)?.lineupId ?? null;
      if (r.lineupId && before && r.lineupId !== before) {
        why.push("change");
        score += WEIGHT.change;
      }
      if (r.result && broke(i, r.result)) {
        why.push("streak");
        score += WEIGHT.streak;
      }
      if (r.at.label && WINDOWS.includes(r.at.label)) {
        why.push("window");
        score += WEIGHT.window;
      }
      return { i, why, score };
    });
    return scored
      .filter((s) => s.score > 0)
      .sort((a, b) => b.score - a.score || a.i - b.i)
      .slice(0, KEY_ROUNDS)
      .sort((a, b) => a.i - b.i)
      .map(({ i, why }) => keyRound(i, why));
  }

  /** The result ends a run of the other kind this long. */
  function broke(i: number, result: "win" | "loss"): boolean {
    let run = 0;
    for (let j = i - 1; j >= 0; j--) {
      const r = rounds[j]!.result;
      if (r === null) continue;
      if (r === result) break;
      run++;
    }
    return run >= STREAK;
  }

  function keyRound(i: number, why: KeyReason[]): KeyRound {
    const f = frames[i]!;
    const prev = frames[i - 1];
    const now = count(boardOf(f));
    const was = prev ? count(boardOf(prev)) : new Map<string, number>();
    const stars = (b: readonly Piece[]) => new Map(b.map((u) => [u.unitId, u.star]));
    const starNow = stars(boardOf(f));
    const starWas = prev ? stars(boardOf(prev)) : new Map<string, number>();
    const order = (why: KeyReason) => ["loss", "change", "streak", "window"].indexOf(why);
    const inRound = input.events.filter((e) => e.roundIndex === f.roundIndex);
    const shown = inRound.filter((e) => e.kind === "shown").map((e) => e.data as { todo?: string[]; mustBuy?: string[] });
    const bought = inRound.filter((e) => e.kind === "purchase").map((e) => (e.data as { unitId: string }).unitId);
    const mustBuy = unique(shown.flatMap((x) => x.mustBuy ?? []));
    return {
      at: atOf(f),
      why: [...why].sort((a, b) => order(a) - order(b)),
      lost: rounds[i]!.lost,
      did: {
        bought,
        skipped: mustBuy.filter((id) => !bought.includes(id)),
        added: [...now.keys()].filter((id) => !was.has(id)),
        removed: [...was.keys()].filter((id) => !now.has(id)),
        starred: [...now.keys()].filter((id) => was.has(id) && (starNow.get(id) ?? 0) > (starWas.get(id) ?? 0)),
        level: [prev ? rounds[i - 1]!.level : null, rounds[i]!.level],
        gold: [prev ? rounds[i - 1]!.gold : null, rounds[i]!.gold],
        lineup: [prev ? rounds[i - 1]!.lineupId : null, rounds[i]!.lineupId],
      },
      said: {
        todo: shown.length ? unique(shown.flatMap((x) => x.todo ?? [])) : f.advice.todo.map((t) => t.text),
        mustBuy,
        coach: f.coach.flatMap((c) => (c.directive ? [c.directive] : [])),
      },
    };
  }

  function missing(): Missing[] {
    const out: Missing[] = [];
    if (!frames.some((f) => f.state.level !== null)) out.push("screen");
    if (!frames.some((f) => f.state.augments.length > 0)) out.push("augments");
    if (!players.some((p) => p !== null && p.length > 0)) out.push("opponents");
    return out;
  }
}

/** What the player had when the lineups were open: 2-1, or the first round of stage 2. */
function openingOf(frames: readonly Frame[]): OpeningFacts | null {
  const f = frames.find((x) => x.label === "2-1") ?? frames.find((x) => stageOf(x.label) === 2);
  if (!f) return null;
  const owned = count([...boardOf(f), ...benchOf(f)]);
  const { reroll, fast } = f.advice.recommend;
  return {
    at: atOf(f),
    pairs: [...owned].filter(([, n]) => n >= 2).map(([unitId, copies]) => ({ unitId, copies })).sort((a, b) => b.copies - a.copies),
    items: [...boardOf(f).flatMap((u) => u.items), ...(f.state.items ?? [])],
    augments: [...f.state.augments],
    routes: [...reroll, ...fast].sort((a, b) => b.score - a.score).slice(0, 3)
      .map(({ lineupId, kind, score, reasons }) => ({ lineupId, kind, score, reasons })),
  };
}

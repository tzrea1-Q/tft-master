// What the review page asks for besides the facts: the list of games, and one
// planning phase opened from a fact, with everyone's board.

import type { Advice, EngineLineup, ReviewFrameView, ReviewGameView } from "@tft-master/core";
import { GameFileFormatError, parseEogStats, type EogPlayer } from "@tft-master/gamefiles";
import type { Frame, GameRow, RecordedEvent } from "@tft-master/record";

function players(raw: string | null): EogPlayer[] | null {
  if (raw === null) return null;
  try {
    return parseEogStats(raw).players;
  } catch (error) {
    if (error instanceof GameFileFormatError) return null;
    throw error;
  }
}

/** Opponents numbered by first appearance, as in an export and in the facts. */
export function opponentNumbers(frames: readonly Frame[], self: string | null): Map<string, number> {
  const numbers = new Map<string, number>();
  if (self === null) return numbers;
  for (const f of [...frames].sort((a, b) => a.roundIndex - b.roundIndex)) {
    for (const p of players(f.raw) ?? []) if (p.puuid !== self && !numbers.has(p.puuid)) numbers.set(p.puuid, numbers.size + 1);
  }
  return numbers;
}

export function gameView(game: GameRow, last: Frame | null, lineups: readonly EngineLineup[]): ReviewGameView {
  // Frames from before S15 have no plan.
  const lineupId = (last?.advice as Partial<Advice> | undefined)?.plan?.lineupId ?? null;
  return {
    id: game.id, source: game.source, startedAt: game.startedAt, endedAt: game.endedAt,
    placement: game.placement, lastLabel: game.lastLabel,
    lineupId, lineupName: lineups.find((l) => l.id === lineupId)?.name ?? null,
  };
}

/**
 * Records from before S11 named the phase that had ended "phase" and opened their
 * frames at the start of combat: the facts would be a round off. Frames from before
 * S20 lack the plan or the recommendations the facts go by. Both are listed only.
 */
export function reviewable(events: readonly RecordedEvent[], frames: readonly Frame[]): boolean {
  if (events.some((e) => e.kind === "phase")) return false;
  return frames.every((f) => {
    const advice = f.advice as Partial<Advice>;
    return !!advice.plan && !!advice.recommend && Array.isArray(advice.todo) && Array.isArray(f.state.augments);
  });
}

export function frameView(frames: readonly Frame[], roundIndex: number, self: string | null): ReviewFrameView | null {
  const f = frames.find((x) => x.roundIndex === roundIndex);
  if (!f) return null;
  const numbers = opponentNumbers(frames, self);
  const all = self === null ? null : players(f.raw);
  return {
    at: { roundIndex: f.roundIndex, label: f.label },
    health: f.state.health,
    standing: f.state.standing,
    level: f.state.level?.value ?? null,
    gold: f.state.gold?.value ?? null,
    board: f.state.board?.units ?? [],
    bench: f.state.bench,
    lineupId: (f.advice as Partial<Advice>).plan?.lineupId ?? null,
    todo: ((f.advice as Partial<Advice>).todo ?? []).map((t) => t.text),
    coach: f.coach.map((c) => ({ question: c.question, directive: c.directive, reasons: c.reasons })),
    opponents: all?.filter((p) => p.puuid !== self).map((p) => ({
      n: numbers.get(p.puuid) ?? 0, health: p.health, standing: p.standing,
      board: p.board.map(({ unitId, star, items }) => ({ unitId, star, items })),
    })).sort((a, b) => a.n - b.n) ?? null,
  };
}

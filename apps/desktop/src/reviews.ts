// Answers the review page (issue 26, S25): the recorded games, the facts of one,
// and one of its rounds. Worked out when asked, from the game record; only the
// page that asked gets the answer.

import type { ClientMessage } from "@tft-master/core";
import type { GameRecordStore } from "@tft-master/record";
import { frameView, gameView, reviewable, reviewFacts } from "@tft-master/review";
import type { ClientContext } from "./server.ts";
import type { Session } from "./session.ts";

/** A broken record answers with an error; it never takes the app down. */
export function answerReview(
  message: Extract<ClientMessage, { type: "review" }>, ctx: ClientContext, store: GameRecordStore | null, session: Session,
  log: (line: string) => void = () => {},
): void {
  try {
    answer(message, ctx, store, session);
  } catch (error) {
    log(`Review failed: ${String(error)}`);
    if (message.action === "list") ctx.reply({ type: "reviewList", games: [] });
    else if (message.action === "frame") ctx.reply({ type: "reviewFrame", gameId: message.gameId, frame: null });
    else ctx.reply({ type: "review", gameId: message.gameId, facts: null, reason: "这局的记录读不了" });
  }
}

function answer(
  message: Extract<ClientMessage, { type: "review" }>, ctx: ClientContext, store: GameRecordStore | null, session: Session,
): void {
  const data = session.engineData;
  if (message.action === "list") {
    const games = store?.games().flatMap((game) => {
      const last = store.lastFrame(game.id);
      // A game the app saw nothing of but its start has nothing to review.
      return last ? [gameView(game, last, data?.lineups ?? [])] : [];
    }) ?? [];
    ctx.reply({ type: "reviewList", games });
    return;
  }
  const { gameId } = message;
  const game = store?.game(gameId) ?? null;
  if (message.action === "frame") {
    const frame = game && store ? frameView(store.frames(gameId), message.roundIndex, game.selfPuuid) : null;
    ctx.reply({ type: "reviewFrame", gameId, frame });
    return;
  }
  const fail = (reason: string) => ctx.reply({ type: "review", gameId, facts: null, reason });
  if (!game || !store) return fail("找不到这局的记录");
  if (!data) return fail("游戏数据还没加载，稍后再试");
  const events = store.events(gameId);
  const frames = store.frames(gameId);
  if (!reviewable(events, frames)) return fail("这局是旧版本记录的，缺复盘要用的数据");
  const facts = reviewFacts({ game, frames, events, lineups: data.lineups, season: data.season, db: data.db });
  ctx.reply({ type: "review", gameId, facts, reason: null });
}

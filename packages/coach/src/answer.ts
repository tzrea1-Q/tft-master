// One coach answer (issue 22, S6): slice the knowledge for the situation, stream
// the model's answer, check it against the engine, and if the engine finds a
// hard problem, show the first answer flagged while the model rewrites once.
// Used by the desktop app and by `pnpm eval`, so both measure the same thing.
//
// Deadlines keep one slow answer from eating a planning phase (20, 30 or 50 s).
// Thinking usually starts answering within 14 s but has taken 66 s. If no
// answer text has come by `quickAfterMs`, the same question is also sent without
// thinking (about 2 s); whichever starts answering first is shown and the other is
// cancelled, so the shown answer never changes under the player.

import { planningSeconds, type Holdings } from "@tft-master/core";
import type { GameDatabase } from "@tft-master/data";
import { checkFormat, parseAdvice, rewriteRequest } from "./advice.ts";
import { checkAdvice, mustRewrite } from "./check.ts";
import type { Knowledge } from "./knowledge.ts";
import { LlmError, streamChat, type ChatResult, type LlmConfig } from "./llm.ts";
import { buildMessages, type ChatMessage } from "./prompt.ts";
import { slice } from "./slice.ts";
import type { AdviceCheck, FormatCheck, ParsedAdvice } from "./types.ts";

export interface Deadlines {
  /** Also ask without thinking if no answer text has come by then. */
  quickAfterMs: number;
  /** Cancel everything then; a first answer waiting for its rewrite is kept. */
  giveUpAfterMs: number;
}

/**
 * Deadlines for an answer the player can act on for `ms`. Thinking gets 40% of
 * it, which leaves about half to act even when the quick answer (2–4 s) is needed.
 */
export function deadlinesFor(ms: number): Deadlines {
  const giveUpAfterMs = Math.floor(ms / 1000) * 1000;
  return { quickAfterMs: giveUpAfterMs * 0.4, giveUpAfterMs };
}

/** For an ordinary planning phase. */
export const DEADLINES: Deadlines = deadlinesFor(planningSeconds(null) * 1000);

export class CoachTimeoutError extends Error {
  override name = "CoachTimeoutError";
}

/** The model ended without answering, e.g. it spent the whole answer thinking. */
export class EmptyAnswerError extends LlmError {
  constructor() {
    super("模型没有给出回答", null);
  }
}

export interface AnswerRun {
  chat: ChatResult;
  parsed: ParsedAdvice;
  format: FormatCheck;
  check: AdviceCheck;
}

export interface Answer {
  first: AnswerRun;
  /** The first answer came from the request without thinking, sent because thinking was slow. */
  quick: boolean;
  /** Present when the first answer had a hard problem and the rewrite arrived. */
  rewrite: AnswerRun | null;
  /** The run to show: the rewrite if it has no hard problem left, else the first. */
  shown: AnswerRun;
  /** Characters of retrieved knowledge plus situation sent with the question. */
  contextChars: number;
}

export interface AnswerInput {
  config: LlmConfig;
  knowledge: Knowledge;
  db: GameDatabase;
  /** Situation text (`renderSituation`, or a 07 pack in the eval). */
  situation: string;
  holdings: Holdings;
  fetch?: typeof fetch;
  signal?: AbortSignal;
  /** None: wait for the model as long as it takes. */
  deadlines?: Deadlines;
  /** Answer text streamed so far for the given stage. */
  onText?: (stage: "first" | "rewrite", textSoFar: string) => void;
  /** The first answer is complete and checked; a rewrite may follow. */
  onFirst?: (run: AnswerRun, willRewrite: boolean, quick: boolean) => void;
}

async function run(input: AnswerInput, messages: ChatMessage[], stage: "first" | "rewrite"): Promise<AnswerRun> {
  let text = "";
  const chat = await streamChat(input.config, messages, {
    ...(input.fetch ? { fetch: input.fetch } : {}),
    ...(input.signal ? { signal: input.signal } : {}),
    onText: (delta) => {
      text += delta;
      input.onText?.(stage, text);
    },
  });
  if (!chat.text.trim()) throw new EmptyAnswerError();
  const parsed = parseAdvice(chat.text);
  return { chat, parsed, format: checkFormat(chat.text), check: checkAdvice(parsed, input.holdings, input.db) };
}

const anySignal = (...signals: (AbortSignal | undefined)[]) =>
  AbortSignal.any(signals.filter((s) => s !== undefined));

/** The first answer, hedged with a request without thinking once `quickAfterMs` has passed. */
function runFirst(input: AnswerInput, messages: ChatMessage[]): Promise<{ first: AnswerRun; quick: boolean }> {
  const { deadlines } = input;
  if (!deadlines || !input.config.thinking) {
    return run(input, messages, "first").then((first) => ({ first, quick: false }));
  }
  return new Promise((resolve, reject) => {
    const attempts: { quick: boolean; cancel: AbortController }[] = [];
    let winner: (typeof attempts)[number] | null = null;
    let running = 0;

    const start = (quick: boolean) => {
      const attempt = { quick, cancel: new AbortController() };
      attempts.push(attempt);
      running++;
      const onText: AnswerInput["onText"] = (stage, text) => {
        if (!winner) {
          winner = attempt;
          clearTimeout(timer);
          for (const other of attempts) if (other !== attempt) other.cancel.abort();
        }
        if (winner === attempt) input.onText?.(stage, text);
      };
      const config = quick ? { ...input.config, thinking: false } : input.config;
      run({ ...input, config, signal: anySignal(input.signal, attempt.cancel.signal), onText }, messages, "first").then(
        (first) => {
          if (winner === attempt) resolve({ first, quick });
        },
        (error: unknown) => {
          running--;
          // Thinking ended with no answer before the deadline: ask without thinking now.
          if (!quick && !winner && error instanceof EmptyAnswerError && !attempts.some((a) => a.quick)) {
            clearTimeout(timer);
            start(true);
            return;
          }
          // The loser's cancellation is not news; a failure matters once nothing else can answer.
          if (winner ? winner !== attempt : running > 0) return;
          clearTimeout(timer);
          reject(error);
        },
      );
    };

    const timer = setTimeout(() => start(true), deadlines.quickAfterMs);
    start(false);
  });
}

export async function answer(input: AnswerInput): Promise<Answer> {
  const { deadlines } = input;
  if (!deadlines) return ask(input, input.signal);
  const giveUp = new AbortController();
  const timer = setTimeout(() => giveUp.abort(), deadlines.giveUpAfterMs);
  try {
    return await ask({ ...input, signal: anySignal(input.signal, giveUp.signal) }, input.signal);
  } catch (error) {
    if (giveUp.signal.aborted && !input.signal?.aborted) {
      throw new CoachTimeoutError(`${deadlines.giveUpAfterMs / 1000} 秒内没有答完`);
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

/** `cancelled`: the caller's own signal, as opposed to the final deadline. */
async function ask(input: AnswerInput, cancelled: AbortSignal | undefined): Promise<Answer> {
  const sliceText = slice(input.situation, input.knowledge);
  const messages = buildMessages(sliceText, input.situation);
  const { first, quick } = await runFirst(input, messages);
  const willRewrite = mustRewrite(first.check);
  input.onFirst?.(first, willRewrite, quick);
  let rewrite: AnswerRun | null = null;
  if (willRewrite) {
    try {
      rewrite = await run(
        quick ? { ...input, config: { ...input.config, thinking: false } } : input,
        [
          ...messages,
          { role: "assistant", content: first.chat.text },
          { role: "user", content: rewriteRequest(first.check.problems) },
        ],
        "rewrite",
      );
    } catch (error) {
      // The first answer, flagged with its problems, is still worth showing.
      if (cancelled?.aborted) throw error;
    }
  }
  const shown = rewrite && !mustRewrite(rewrite.check) ? rewrite : first;
  return { first, quick, rewrite, shown, contextChars: sliceText.length + input.situation.length };
}

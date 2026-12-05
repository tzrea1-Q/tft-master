// One coach answer (issue 22, S6): slice the knowledge for the situation, stream
// the model's answer, check it against the engine, and if the engine finds a
// hard problem, show the first answer flagged while the model rewrites once.
// Used by the desktop app and by `pnpm eval`, so both measure the same thing.

import type { Holdings } from "@tft-master/core";
import type { GameDatabase } from "@tft-master/data";
import { checkFormat, parseAdvice, rewriteRequest } from "./advice.ts";
import { checkAdvice, mustRewrite } from "./check.ts";
import type { Knowledge } from "./knowledge.ts";
import { streamChat, type ChatResult, type LlmConfig } from "./llm.ts";
import { buildMessages, type ChatMessage } from "./prompt.ts";
import { slice } from "./slice.ts";
import type { AdviceCheck, FormatCheck, ParsedAdvice } from "./types.ts";

export interface AnswerRun {
  chat: ChatResult;
  parsed: ParsedAdvice;
  format: FormatCheck;
  check: AdviceCheck;
}

export interface Answer {
  first: AnswerRun;
  /** Present when the first answer had a hard problem. */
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
  /** Answer text streamed so far for the given stage. */
  onText?: (stage: "first" | "rewrite", textSoFar: string) => void;
  /** The first answer is complete and checked; a rewrite may follow. */
  onFirst?: (run: AnswerRun, willRewrite: boolean) => void;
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
  const parsed = parseAdvice(chat.text);
  return { chat, parsed, format: checkFormat(chat.text), check: checkAdvice(parsed, input.holdings, input.db) };
}

export async function answer(input: AnswerInput): Promise<Answer> {
  const sliceText = slice(input.situation, input.knowledge);
  const messages = buildMessages(sliceText, input.situation);
  const first = await run(input, messages, "first");
  const willRewrite = mustRewrite(first.check);
  input.onFirst?.(first, willRewrite);
  let rewrite: AnswerRun | null = null;
  if (willRewrite) {
    rewrite = await run(
      input,
      [
        ...messages,
        { role: "assistant", content: first.chat.text },
        { role: "user", content: rewriteRequest(first.check.problems) },
      ],
      "rewrite",
    );
  }
  const shown = rewrite && !mustRewrite(rewrite.check) ? rewrite : first;
  return { first, rewrite, shown, contextChars: sliceText.length + input.situation.length };
}

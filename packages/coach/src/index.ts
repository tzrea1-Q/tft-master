// LLM coach (S6): knowledge retrieval, prompting, streaming, answer checks.
export type * from "./types.ts";
export { mayChange, taskOf } from "./focus.ts";
export { renderSituation } from "./situation.ts";
export { parseAdvice, checkFormat, rewriteRequest } from "./advice.ts";
export { checkAdvice, mustRewrite } from "./check.ts";
export { buildKnowledge, renderKnowledge, stripHtml, type Knowledge } from "./knowledge.ts";
export { slice } from "./slice.ts";
export { buildMessages, SYSTEM_PROMPT, type ChatMessage, type ContentPart } from "./prompt.ts";
export { LlmError, parseLlmEnv, streamChat, type ChatResult, type LlmConfig, type StreamOptions, type Usage } from "./llm.ts";
export { answer, CoachTimeoutError, DEADLINES, deadlinesFor, type Answer, type AnswerInput, type AnswerRun, type Deadlines } from "./answer.ts";
export { askReview, checkReview, parseReview, REVIEW_CHAT_PROMPT, REVIEW_PROMPT, writeReview, type ReviewQuestionInput, type ReviewReply, type ReviewAnswer, type ReviewInput, type ReviewNotes, type ReviewProblem, type ReviewRun } from "./review.ts";
export { costOf, DEEPSEEK_FLASH_PEAK, metered, totalCost, type Meter, type Price } from "./cost.ts";

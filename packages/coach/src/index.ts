// LLM coach (S6): knowledge retrieval, prompting, streaming, answer checks.
export type * from "./types.ts";
export { renderSituation } from "./situation.ts";
export { parseAdvice, checkFormat, rewriteRequest } from "./advice.ts";
export { checkAdvice } from "./check.ts";

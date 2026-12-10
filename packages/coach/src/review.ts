// The review coach (issue 26, S26): writes the diagnosis and one or two lessons
// of a finished game from the facts the engine worked out (review package,
// `renderFacts`), and from nothing else. What it writes is checked against the
// facts: every round it cites must be in the game, every opponent, unit and
// lineup it names must be in the facts. Anything off is sent back once to rewrite.

import type { EngineDb, ReviewFacts } from "@tft-master/core";
import { LlmError, streamChat, type ChatResult, type LlmConfig } from "./llm.ts";
import type { ChatMessage } from "./prompt.ts";

export const REVIEW_PROMPT = `你是「TFT Master」的复盘教练：云顶之弈（PC 国服，S19）一局打完后，你根据引擎整理的事实，告诉玩家这局哪里做对、哪里走偏，以及下一局该怎么做。

原则：
1. 只用给你的事实。事实里没有的（站位、战斗过程、海克斯、别人的备战席）不提，不猜。
2. 以「当时看得到的」为准：评判一个决定，只用那一刻游戏里看得到的信息（包括当时点开对手棋盘能看到的）。「事后才知道的」只能作补充，要明确写「事后看」。
3. 一局的名次有运气成分。不要把名次都归到某一个决定上；按建议走了也可能输。
4. 定阵：有撞车信号时，说清哪一回合、看到什么信号就该转、转过去能留下什么、要卖掉什么；没有信号时，说定阵本身有没有问题。
5. 关键回合：对照「做了」和「引擎当时说 / 教练当时说」，说当时应该怎么做。数字（掉血、金币、等级）照事实写，不要自己算新的数。
6. 每条诊断都要引用回合，写成 [3-2] 这样；对手写成「对手 n」。

输出格式（严格）：
【诊断】
- 一句话，≤60 字，带 [回合]
（2–4 条，第一条讲定阵）
【教训】
1. 一句话，≤40 字，下一局能照着做
（1–2 条）`;

export interface ReviewProblem {
  code: "format" | "uncited" | "round" | "opponent" | "unit" | "lineup";
  message: string;
}

export interface ReviewNotes {
  diagnosis: string[];
  lessons: string[];
}

export interface ReviewRun {
  chat: ChatResult;
  notes: ReviewNotes;
  problems: ReviewProblem[];
}

export interface ReviewAnswer {
  first: ReviewRun;
  rewrite: ReviewRun | null;
  /** The rewrite if it has fewer problems, else the first. */
  shown: ReviewRun;
}

export interface ReviewInput {
  config: LlmConfig;
  facts: ReviewFacts;
  /** `renderFacts(facts, …)`: the facts as the model reads them. */
  factsText: string;
  db: EngineDb;
  fetch?: typeof fetch;
  signal?: AbortSignal;
  /** Answer text streamed so far. */
  onText?: (stage: "first" | "rewrite", textSoFar: string) => void;
}

const line = (s: string) => s.replace(/^\s*(?:[-*•]|\d+[.、)])\s*/, "").trim();

export function parseReview(text: string): ReviewNotes {
  const section = (name: string) => {
    const m = new RegExp(`【${name}】([\\s\\S]*?)(?=【|$)`).exec(text);
    return m ? m[1]!.split("\n").map(line).filter((s) => s && !/^（.*）$/.test(s)) : [];
  };
  return { diagnosis: section("诊断"), lessons: section("教训") };
}

/** A cited round, "[4-2]", also with a note after it such as "[5-3 事后看]" (S29). */
const ROUND = /\[(\d-\d)(?:\s[^[\]\n]{1,10})?\]/g;

/** What in the notes the facts do not bear out. */
export function checkReview(notes: ReviewNotes, facts: ReviewFacts, factsText: string, db: EngineDb): ReviewProblem[] {
  const problems: ReviewProblem[] = [];
  const add = (code: ReviewProblem["code"], message: string) => {
    if (!problems.some((p) => p.message === message)) problems.push({ code, message });
  };
  if (notes.diagnosis.length < 2 || notes.diagnosis.length > 4) add("format", `【诊断】要 2–4 条，现在 ${notes.diagnosis.length} 条`);
  if (notes.lessons.length < 1 || notes.lessons.length > 2) add("format", `【教训】要 1–2 条，现在 ${notes.lessons.length} 条`);

  for (const d of notes.diagnosis) {
    const cited = [...d.matchAll(ROUND)].map((m) => m[1]!);
    if (!cited.length) add("uncited", `这条诊断没有引用回合：「${d.slice(0, 20)}…」`);
  }
  checkGrounded([...notes.diagnosis, ...notes.lessons].join("\n"), facts, factsText, db, add);
  return problems;
}

/** Rounds, opponents, units and lineups named in `text` that are not in the game or in `given`, the text the model was given. */
function checkGrounded(
  text: string, facts: ReviewFacts, given: string, db: EngineDb, add: (code: ReviewProblem["code"], message: string) => void,
): void {
  const labels = new Set(facts.rounds.map((r) => r.at.label));
  for (const m of text.matchAll(ROUND)) if (!labels.has(m[1]!)) add("round", `这局没有 ${m[1]} 这个回合`);
  const opponents = new Set(facts.opponents.map((o) => o.n));
  for (const m of text.matchAll(/对手\s*(\d+)/g)) if (!opponents.has(Number(m[1]))) add("opponent", `这局没有对手 ${m[1]}`);
  // A name the facts do not have is one the model made up; the longest names first, so 卡莎 does not hide in 卡莎（变体）.
  const names = [...new Set(db.units.map((u) => u.name).filter((n) => n.length >= 2))].sort((a, b) => b.length - a.length);
  let rest = text;
  for (const name of names) {
    if (!rest.includes(name)) continue;
    if (!given.includes(name)) add("unit", `事实里没有「${name}」`);
    rest = rest.split(name).join("");
  }
  // Lineup names come with spaces the model leaves out: 「4主宰 薇恩」 is 「4主宰薇恩」.
  const bare = (t: string) => t.replace(/\s+/g, "");
  const known = bare(given);
  for (const m of text.matchAll(/「([^」]+)」/g)) if (!known.includes(bare(m[1]!))) add("lineup", `事实里没有阵容「${m[1]}」`);
}

function rewriteRequest(problems: readonly ReviewProblem[]): string {
  return `上面的复盘有和事实对不上的地方：\n${problems.map((p) => `- ${p.message}`).join("\n")}\n请只用给你的事实重写，格式不变。`;
}

async function run(input: ReviewInput, messages: ChatMessage[], stage: "first" | "rewrite"): Promise<ReviewRun> {
  let text = "";
  const chat = await streamChat(input.config, messages, {
    ...(input.fetch ? { fetch: input.fetch } : {}),
    ...(input.signal ? { signal: input.signal } : {}),
    onText: (delta) => {
      text += delta;
      input.onText?.(stage, text);
    },
  });
  if (!chat.text.trim()) throw new LlmError("模型没有给出回答", null);
  const notes = parseReview(chat.text);
  return { chat, notes, problems: checkReview(notes, input.facts, input.factsText, input.db) };
}

export async function writeReview(input: ReviewInput): Promise<ReviewAnswer> {
  const messages: ChatMessage[] = [
    { role: "system", content: REVIEW_PROMPT },
    { role: "user", content: `${input.factsText}\n\n---\n\n请复盘这一局。` },
  ];
  const first = await run(input, messages, "first");
  if (!first.problems.length) return { first, rewrite: null, shown: first };
  let rewrite: ReviewRun | null = null;
  try {
    rewrite = await run(input, [
      ...messages,
      { role: "assistant", content: first.chat.text },
      { role: "user", content: rewriteRequest(first.problems) },
    ], "rewrite");
  } catch (error) {
    // The first, with its problems shown, is still a review.
    if (input.signal?.aborted) throw error;
  }
  const shown = rewrite && rewrite.problems.length < first.problems.length ? rewrite : first;
  return { first, rewrite, shown };
}

export const REVIEW_CHAT_PROMPT = `你是「TFT Master」的复盘教练，正在和玩家一起回看一局云顶之弈（PC 国服，S19）。玩家会就这局追问，你根据给你的事实回答。

原则：
1. 只用给你的事实、诊断和回合详情。事实里没有的（站位、战斗过程、别人的备战席），直接说「记录里没有」，不猜。
2. 评判当时的决定，以那一刻游戏里看得到的为准；用到事后才知道的，写明「事后看」。
3. 问「如果当时……会怎样」时，说清依据和不确定在哪，不要给出确定的结果。
4. 引用回合写成 [3-2]，对手写成「对手 n」。数字照事实写，不自己算新的数。
5. 简短：≤150 字，直接回答问题。
6. 对玩家说「你」；纯文本，不用 Markdown 的加粗、标题或列表符号。`;

export interface ReviewQuestionInput {
  config: LlmConfig;
  facts: ReviewFacts;
  /** The facts as text, the diagnosis if any, and the rounds the question is about: everything the model may go by. */
  given: string;
  question: string;
  /** Earlier questions and answers about this game, oldest first. */
  history?: readonly { question: string; answer: string }[];
  db: EngineDb;
  fetch?: typeof fetch;
  signal?: AbortSignal;
  onText?: (stage: "first" | "rewrite", textSoFar: string) => void;
}

export interface ReviewReply {
  text: string;
  problems: ReviewProblem[];
  runs: ChatResult[];
}

/** Answers a question about a reviewed game from what it is given, checked like the review and rewritten once if off. */
export async function askReview(input: ReviewQuestionInput): Promise<ReviewReply> {
  const messages: ChatMessage[] = [
    { role: "system", content: REVIEW_CHAT_PROMPT },
    { role: "user", content: `${input.given}\n\n---\n\n${input.history?.length ? "" : input.question}` },
  ];
  if (input.history?.length) {
    messages[1] = { role: "user", content: `${input.given}\n\n---\n\n${input.history[0]!.question}` };
    input.history.forEach((h, i) => {
      messages.push({ role: "assistant", content: h.answer });
      messages.push({ role: "user", content: input.history![i + 1]?.question ?? input.question });
    });
  }
  const check = (text: string) => {
    const problems: ReviewProblem[] = [];
    const add = (code: ReviewProblem["code"], message: string) => {
      if (!problems.some((p) => p.message === message)) problems.push({ code, message });
    };
    checkGrounded(text, input.facts, input.given, input.db, add);
    return problems;
  };
  const ask = async (msgs: ChatMessage[], stage: "first" | "rewrite") => {
    let text = "";
    const chat = await streamChat(input.config, msgs, {
      ...(input.fetch ? { fetch: input.fetch } : {}),
      ...(input.signal ? { signal: input.signal } : {}),
      onText: (delta) => {
        text += delta;
        input.onText?.(stage, text);
      },
    });
    if (!chat.text.trim()) throw new LlmError("模型没有给出回答", null);
    return { chat, problems: check(chat.text) };
  };
  // Shown as plain text: bold marks would show as asterisks.
  const plain = (text: string) => text.replace(/\*\*([^*]+)\*\*/g, "$1").trim();
  const first = await ask(messages, "first");
  if (!first.problems.length) return { text: plain(first.chat.text), problems: [], runs: [first.chat] };
  try {
    const again = await ask([
      ...messages,
      { role: "assistant", content: first.chat.text },
      { role: "user", content: `上面的回答有和事实对不上的地方：\n${first.problems.map((p) => `- ${p.message}`).join("\n")}\n请只用给你的事实重新回答。` },
    ], "rewrite");
    const better = again.problems.length < first.problems.length ? again : first;
    return { text: plain(better.chat.text), problems: better.problems, runs: [first.chat, again.chat] };
  } catch (error) {
    if (input.signal?.aborted) throw error;
    return { text: plain(first.chat.text), problems: first.problems, runs: [first.chat] };
  }
}

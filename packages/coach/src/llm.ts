// Streaming client for OpenAI-compatible chat completions (BYOK). Plain fetch
// rather than an SDK: the provider extras we rely on (DeepSeek's `thinking`
// switch and `reasoning_content` deltas) sit outside the SDK types, and an
// injected fetch keeps it testable. The key is only ever put in the header.

import type { ChatMessage } from "./prompt.ts";

export interface LlmConfig {
  /** e.g. https://api.deepseek.com */
  baseUrl: string;
  apiKey: string;
  model: string;
  /** False sends `thinking: {type: "disabled"}` (DeepSeek); true leaves the provider default. */
  thinking: boolean;
}

export interface Usage {
  promptTokens: number | null;
  completionTokens: number | null;
  /** DeepSeek's prompt cache hits. */
  cacheHitTokens: number | null;
}

export interface ChatResult {
  text: string;
  reasoningChars: number;
  /** Time to the first answer (not reasoning) token, ms; null if none came. */
  ttftMs: number | null;
  totalMs: number;
  usage: Usage | null;
}

export interface StreamOptions {
  fetch?: typeof fetch;
  signal?: AbortSignal;
  now?: () => number;
  /** Ask for a JSON object as the answer. */
  json?: boolean;
  /** Called for every piece of answer text as it arrives. */
  onText?: (delta: string) => void;
  /** Called for every piece of reasoning as it arrives (thinking mode). */
  onReasoning?: (delta: string) => void;
}

export class LlmError extends Error {
  override name = "LlmError";
  readonly status: number | null;
  constructor(message: string, status: number | null) {
    super(message);
    this.status = status;
  }
}

interface Chunk {
  usage?: { prompt_tokens?: number; completion_tokens?: number; prompt_cache_hit_tokens?: number } | null;
  choices?: { delta?: { content?: string | null; reasoning_content?: string | null } }[];
  error?: { message?: string };
}

const num = (v: unknown) => (typeof v === "number" ? v : null);

export async function streamChat(
  config: LlmConfig,
  messages: ChatMessage[],
  opts: StreamOptions = {},
): Promise<ChatResult> {
  const fetcher = opts.fetch ?? fetch;
  const now = opts.now ?? (() => performance.now());
  const body: Record<string, unknown> = {
    model: config.model,
    messages,
    stream: true,
    temperature: 0.3,
    stream_options: { include_usage: true },
  };
  if (opts.json) body.response_format = { type: "json_object" };
  if (!config.thinking) body.thinking = { type: "disabled" };

  const t0 = now();
  const response = await fetcher(`${config.baseUrl.replace(/\/+$/, "")}/chat/completions`, {
    method: "POST",
    headers: { Authorization: `Bearer ${config.apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
    ...(opts.signal ? { signal: opts.signal } : {}),
  });
  if (!response.ok || !response.body) {
    const detail = (await response.text().catch(() => "")).slice(0, 300);
    throw new LlmError(`HTTP ${response.status}${detail ? `: ${detail}` : ""}`, response.status);
  }

  let text = "";
  let reasoningChars = 0;
  let ttftMs: number | null = null;
  let usage: Usage | null = null;
  const decoder = new TextDecoder();
  let buffer = "";

  const handle = (line: string): boolean => {
    if (!line.startsWith("data:")) return false;
    const data = line.slice(5).trim();
    if (data === "[DONE]") return true;
    let chunk: Chunk;
    try {
      chunk = JSON.parse(data) as Chunk;
    } catch {
      return false;
    }
    if (chunk.error) throw new LlmError(chunk.error.message ?? "stream error", null);
    if (chunk.usage) {
      usage = {
        promptTokens: num(chunk.usage.prompt_tokens),
        completionTokens: num(chunk.usage.completion_tokens),
        cacheHitTokens: num(chunk.usage.prompt_cache_hit_tokens),
      };
    }
    for (const choice of chunk.choices ?? []) {
      const reasoning = choice.delta?.reasoning_content;
      if (reasoning) {
        reasoningChars += reasoning.length;
        opts.onReasoning?.(reasoning);
      }
      const content = choice.delta?.content;
      if (content) {
        ttftMs ??= now() - t0;
        text += content;
        opts.onText?.(content);
      }
    }
    return false;
  };

  const reader = response.body.getReader();
  let done = false;
  while (!done) {
    const { value, done: end } = await reader.read();
    buffer += decoder.decode(value, { stream: !end });
    const lines = buffer.split("\n");
    buffer = end ? "" : lines.pop()!;
    for (const line of lines) {
      if (handle(line.trim())) {
        done = true;
        break;
      }
    }
    if (end) done = true;
  }
  if (!done) await reader.cancel();
  else void reader.cancel().catch(() => undefined);

  return { text, reasoningChars, ttftMs, totalMs: now() - t0, usage };
}

/** Reads `TFTM_LLM_BASE_URL` / `TFTM_LLM_MODEL` / `TFTM_LLM_API_KEY` from env-file text. */
export function parseLlmEnv(text: string): Partial<Omit<LlmConfig, "thinking">> {
  const env = new Map<string, string>();
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const i = line.indexOf("=");
    if (i < 0) continue;
    env.set(line.slice(0, i).trim(), line.slice(i + 1).trim().replace(/^(['"])(.*)\1$/, "$2"));
  }
  const out: Partial<Omit<LlmConfig, "thinking">> = {};
  const base = env.get("TFTM_LLM_BASE_URL");
  const model = env.get("TFTM_LLM_MODEL");
  const key = env.get("TFTM_LLM_API_KEY");
  if (base) out.baseUrl = base;
  if (model) out.model = model;
  if (key) out.apiKey = key;
  return out;
}

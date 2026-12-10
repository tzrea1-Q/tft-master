// What the LLM calls cost (S29). Prices are per million tokens in yuan; the
// eval scripts meter every request through `metered` so that runs abandoned
// by the deadlines (thinking cut off for a quick answer) still count when the
// server reported their usage.

import type { Usage } from "./llm.ts";

export interface Price {
  label: string;
  /** Yuan per million input tokens served from DeepSeek's prompt cache. */
  cacheHit: number;
  cacheMiss: number;
  output: number;
}

/**
 * deepseek-flash at peak hours (weekdays 9–12 and 14–18 Beijing time); the
 * rest of the time costs half. api-docs.deepseek.com/zh-cn/quick_start/pricing,
 * read 2026-12-09.
 */
export const DEEPSEEK_FLASH_PEAK: Price = { label: "deepseek-flash 高峰价", cacheHit: 0.04, cacheMiss: 2, output: 8 };

/** Yuan for one request; unknown counts are taken as zero. */
export function costOf(usage: Usage | null, price: Price): number {
  if (!usage) return 0;
  const prompt = usage.promptTokens ?? 0;
  const hit = Math.min(usage.cacheHitTokens ?? 0, prompt);
  return ((prompt - hit) * price.cacheMiss + hit * price.cacheHit + (usage.completionTokens ?? 0) * price.output) / 1e6;
}

export interface Meter {
  fetch: typeof fetch;
  /** Usage of every request that reported it, in the order they finished. */
  usages: Usage[];
  /** Requests sent, including ones that ended before the server reported usage. */
  requests: number;
}

/**
 * Wraps fetch so that the usage chunk of every streamed chat completion is
 * also collected here; the caller reads the response as before.
 */
export function metered(inner: typeof fetch = fetch): Meter {
  const meter: Meter = { fetch: undefined as unknown as typeof fetch, usages: [], requests: 0 };
  meter.fetch = (async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
    meter.requests += 1;
    const response = await inner(input, init);
    if (!response.body) return response;
    const [mine, theirs] = response.body.tee();
    void collect(mine, meter.usages);
    return new Response(theirs, { status: response.status, statusText: response.statusText, headers: response.headers });
  }) as typeof fetch;
  return meter;
}

async function collect(body: ReadableStream<Uint8Array>, usages: Usage[]): Promise<void> {
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    for await (const bytes of body as unknown as AsyncIterable<Uint8Array>) {
      buffer += decoder.decode(bytes, { stream: true });
      let nl: number;
      while ((nl = buffer.indexOf("\n")) >= 0) {
        const line = buffer.slice(0, nl).trim();
        buffer = buffer.slice(nl + 1);
        if (!line.startsWith("data:") || !line.includes('"usage"')) continue;
        try {
          const u = (JSON.parse(line.slice(5)) as { usage?: Record<string, unknown> | null }).usage;
          if (!u) continue;
          const n = (v: unknown) => (typeof v === "number" ? v : null);
          usages.push({ promptTokens: n(u.prompt_tokens), completionTokens: n(u.completion_tokens), cacheHitTokens: n(u.prompt_cache_hit_tokens) });
        } catch {
          // Not JSON: not a usage chunk.
        }
      }
    }
  } catch {
    // The caller aborted the request; whatever usage came before stays counted.
  }
}

/** Sum of the usages, and their cost. */
export function totalCost(usages: Usage[], price: Price): { prompt: number; cacheHit: number; output: number; yuan: number } {
  return usages.reduce(
    (s, u) => ({
      prompt: s.prompt + (u.promptTokens ?? 0),
      cacheHit: s.cacheHit + (u.cacheHitTokens ?? 0),
      output: s.output + (u.completionTokens ?? 0),
      yuan: s.yuan + costOf(u, price),
    }),
    { prompt: 0, cacheHit: 0, output: 0, yuan: 0 },
  );
}

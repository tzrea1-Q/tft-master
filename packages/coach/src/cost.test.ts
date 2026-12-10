import { describe, expect, it } from "vitest";
import { costOf, DEEPSEEK_FLASH_PEAK, metered, totalCost } from "./cost.ts";
import { streamChat } from "./llm.ts";

const sse = (chunks: unknown[]) =>
  new Response(chunks.map((c) => `data: ${typeof c === "string" ? c : JSON.stringify(c)}\n\n`).join(""), {
    headers: { "content-type": "text/event-stream" },
  });

describe("costOf", () => {
  it("prices cache hits, misses and output separately", () => {
    // 1M prompt tokens of which 400k hit the cache, 100k output.
    const yuan = costOf({ promptTokens: 1_000_000, cacheHitTokens: 400_000, completionTokens: 100_000 }, DEEPSEEK_FLASH_PEAK);
    expect(yuan).toBeCloseTo(0.6 * 2 + 0.4 * 0.04 + 0.1 * 8);
  });

  it("counts nothing when usage is unknown", () => {
    expect(costOf(null, DEEPSEEK_FLASH_PEAK)).toBe(0);
    expect(costOf({ promptTokens: null, cacheHitTokens: null, completionTokens: null }, DEEPSEEK_FLASH_PEAK)).toBe(0);
  });
});

describe("metered", () => {
  it("collects the usage of a streamed answer and leaves the stream to the caller", async () => {
    const meter = metered(async () =>
      sse([
        { choices: [{ delta: { content: "上九级" } }] },
        { choices: [], usage: { prompt_tokens: 7000, completion_tokens: 1400, prompt_cache_hit_tokens: 640 } },
        "[DONE]",
      ]),
    );
    const result = await streamChat({ baseUrl: "https://llm.example/v1", apiKey: "k", model: "m", thinking: true }, [], { fetch: meter.fetch });
    await new Promise((r) => setTimeout(r, 0));
    expect(result.text).toBe("上九级");
    expect(meter.requests).toBe(1);
    expect(meter.usages).toEqual([{ promptTokens: 7000, completionTokens: 1400, cacheHitTokens: 640 }]);
    expect(totalCost(meter.usages, DEEPSEEK_FLASH_PEAK)).toMatchObject({ prompt: 7000, cacheHit: 640, output: 1400 });
  });

  it("counts a request that ended without usage", async () => {
    const meter = metered(async () => new Response("bad", { status: 401 }));
    await meter.fetch("https://llm.example/v1/chat/completions").then((r) => r.text());
    expect(meter.requests).toBe(1);
    expect(meter.usages).toEqual([]);
  });
});

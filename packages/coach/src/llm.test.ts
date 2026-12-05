import { describe, expect, it } from "vitest";
import { LlmError, parseLlmEnv, streamChat, type LlmConfig } from "./llm.ts";

const config: LlmConfig = { baseUrl: "https://llm.example/v1/", apiKey: "secret", model: "m", thinking: true };

function sse(events: unknown[], split = 7): Response {
  const text = events.map((e) => `data: ${typeof e === "string" ? e : JSON.stringify(e)}\n\n`).join("");
  const bytes = new TextEncoder().encode(text);
  // Deliver in small pieces so lines and multi-byte characters are cut mid-way.
  const body = new ReadableStream<Uint8Array>({
    start(c) {
      for (let i = 0; i < bytes.length; i += split) c.enqueue(bytes.slice(i, i + split));
      c.close();
    },
  });
  return new Response(body, { status: 200 });
}

function fakeFetch(response: Response) {
  const calls: { url: string; init: RequestInit }[] = [];
  const f = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return response;
  }) as unknown as typeof fetch;
  return { f, calls };
}

describe("streamChat", () => {
  it("streams answer and reasoning, measuring time to first answer token", async () => {
    const { f, calls } = fakeFetch(
      sse([
        { choices: [{ delta: { reasoning_content: "想一想" } }] },
        { choices: [{ delta: { content: "【指令】" } }] },
        { choices: [{ delta: { content: "上九级" } }] },
        { choices: [], usage: { prompt_tokens: 7000, completion_tokens: 1400, prompt_cache_hit_tokens: 640 } },
        "[DONE]",
      ]),
    );
    let t = 0;
    const pieces: string[] = [];
    const result = await streamChat(config, [{ role: "user", content: "q" }], {
      fetch: f,
      now: () => (t += 100),
      onText: (d) => pieces.push(d),
    });

    expect(result.text).toBe("【指令】上九级");
    expect(pieces.join("")).toBe("【指令】上九级");
    expect(result.reasoningChars).toBe(3);
    expect(result.ttftMs).toBeGreaterThan(0);
    expect(result.totalMs).toBeGreaterThanOrEqual(result.ttftMs!);
    expect(result.usage).toEqual({ promptTokens: 7000, completionTokens: 1400, cacheHitTokens: 640 });

    expect(calls[0]!.url).toBe("https://llm.example/v1/chat/completions");
    expect((calls[0]!.init.headers as Record<string, string>).Authorization).toBe("Bearer secret");
    const body = JSON.parse(String(calls[0]!.init.body));
    expect(body).toMatchObject({ model: "m", stream: true, stream_options: { include_usage: true } });
    expect(body.thinking).toBeUndefined();
  });

  it("switches thinking off when asked", async () => {
    const { f, calls } = fakeFetch(sse(["[DONE]"]));
    await streamChat({ ...config, thinking: false }, [], { fetch: f });
    expect(JSON.parse(String(calls[0]!.init.body)).thinking).toEqual({ type: "disabled" });
  });

  it("reports HTTP errors without the key", async () => {
    const { f } = fakeFetch(new Response("bad key", { status: 401 }));
    const error = await streamChat(config, [], { fetch: f }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(LlmError);
    expect((error as LlmError).status).toBe(401);
    expect(String(error)).not.toContain("secret");
  });

  it("surfaces an error sent inside the stream", async () => {
    const { f } = fakeFetch(sse([{ error: { message: "overloaded" } }]));
    await expect(streamChat(config, [], { fetch: f })).rejects.toThrow("overloaded");
  });
});

describe("parseLlmEnv", () => {
  it("reads the three settings, ignoring comments and quotes", () => {
    expect(
      parseLlmEnv('# llm\nTFTM_LLM_BASE_URL=https://api.example\nTFTM_LLM_MODEL="flash"\nTFTM_LLM_API_KEY = k\nOTHER=1\n'),
    ).toEqual({ baseUrl: "https://api.example", model: "flash", apiKey: "k" });
  });
});

// Speech to text with the model provider's own recognition (S38). DeepSeek's:
// pieces of at most 120 seconds, 8 MiB, 16 bit PCM WAV; it takes fifty at once.

import { LlmError, type LlmConfig } from "@tft-master/coach";

/** Yuan for an hour of sound: DeepSeek's list price, read 2026-12-10 (half of it for now). */
export const SPEECH_YUAN_PER_HOUR = 0.78;
const AT_ONCE = 8;
const PIECE_MS = 60_000;

export async function transcribe(input: {
  config: LlmConfig; pieces: readonly { from: number; wav: Uint8Array }[]; fetch?: typeof fetch; signal?: AbortSignal; on?: (done: number) => void;
}): Promise<{ from: number; text: string }[]> {
  const url = new URL("/v1/tools/asr", input.config.baseUrl).href;
  const ask = input.fetch ?? fetch;
  const one = async (wav: Uint8Array): Promise<string> => {
    for (let attempt = 1; ; attempt++) {
      const body = new FormData();
      body.append("file", new Blob([wav as Uint8Array<ArrayBuffer>], { type: "audio/wav" }), "speech.wav");
      const timeout = AbortSignal.timeout(PIECE_MS);
      const response = await ask(url, {
        method: "POST", headers: { Authorization: `Bearer ${input.config.apiKey}` }, body,
        signal: input.signal ? AbortSignal.any([input.signal, timeout]) : timeout,
      }).catch((error: unknown) => {
        if (attempt === 2 || input.signal?.aborted) throw error;
        return null;
      });
      if (response?.ok) return ((await response.json()) as { text?: string }).text?.trim() ?? "";
      await response?.body?.cancel();
      if (response && (attempt === 2 || ![408, 429, 503, 504].includes(response.status))) {
        throw new LlmError([404, 405].includes(response.status) ? "你配的模型服务没有语音识别" : `语音识别没有成功（${response.status}）`, response.status);
      }
    }
  };
  const out: { from: number; text: string }[] = input.pieces.map((p) => ({ from: p.from, text: "" }));
  let next = 0;
  let done = 0;
  await Promise.all(Array.from({ length: Math.min(AT_ONCE, input.pieces.length) }, async () => {
    while (next < input.pieces.length) {
      const i = next++;
      out[i]!.text = await one(input.pieces[i]!.wav);
      input.on?.(++done);
    }
  }));
  return out.filter((l) => l.text);
}

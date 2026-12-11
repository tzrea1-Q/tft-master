import { expect, it } from "vitest";
import { transcribe } from "./speech.ts";

const config = { baseUrl: "https://api.example.com/v1", apiKey: "k", model: "m", thinking: false };
const pieces = [{ from: 0, wav: new Uint8Array([1]) }, { from: 40, wav: new Uint8Array([2]) }, { from: 80, wav: new Uint8Array([3]) }];

it("keeps the pieces in order, leaves out the silent ones, and asks again when the service is busy", async () => {
  const asked: number[] = [];
  const done: number[] = [];
  const lines = await transcribe({ config, pieces, on: (n) => done.push(n), fetch: async (url, init) => {
    expect(url).toBe("https://api.example.com/v1/tools/asr");
    const [byte] = new Uint8Array(await ((init!.body as FormData).get("file") as Blob).arrayBuffer());
    asked.push(byte!);
    if (byte === 1 && asked.filter((b) => b === 1).length === 1) return new Response("", { status: 503 });
    return Response.json({ text: byte === 2 ? " " : `第 ${byte} 段` });
  } });
  expect(lines).toEqual([{ from: 0, text: "第 1 段" }, { from: 80, text: "第 3 段" }]);
  expect(asked).toHaveLength(4);
  expect(done).toEqual([1, 2, 3]);
});

it("says so when the provider has no speech recognition", async () => {
  await expect(transcribe({ config, pieces, fetch: async () => new Response("", { status: 404 }) })).rejects.toThrow("没有语音识别");
});

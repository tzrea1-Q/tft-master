import type { GameDatabase } from "@tft-master/data";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { GuideImporter } from "./importer.ts";
import type { FromImporter, ImportProcess, ToImporter } from "./messages.ts";

const db = {
  version: { version: "1.0", season: "2099.S99", time: "" },
  units: [{ id: "DA_U1", name: "弈子1", cost: 4, chessId: "1", inShop: true, traitIds: [] }],
  traits: [], items: [], augments: [],
} as unknown as GameDatabase;

let dir: string;
let sent: ToImporter[];
let killed: number;
let answer: (m: Extract<ToImporter, { type: "read" }>) => FromImporter | null;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "tftm-import-"));
  sent = [];
  killed = 0;
  answer = ({ id }) => ({ type: "read", id, picture: {
    image: "data:image/jpeg;base64,AA==",
    facts: { width: 1, height: 1, icons: [], codes: [], lines: [{ text: "弈子1", score: 1, box: { left: 0, top: 0, width: 1, height: 1 } }] },
  } });
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const start = (): ImportProcess => {
  const listeners: ((m: FromImporter) => void)[] = [];
  const exits: (() => void)[] = [];
  return {
    send: (m) => {
      sent.push(m);
      if (m.type !== "read") return;
      const said = answer(m);
      if (said) queueMicrotask(() => listeners.forEach((l) => l(said)));
      else queueMicrotask(() => exits.forEach((e) => e()));
    },
    onMessage: (l) => void listeners.push(l),
    onExit: (l) => void exits.push(l),
    kill: () => void killed++,
  };
};
const importer = (llm = true) => {
  const made = new GuideImporter({
    start, dir, icons: async () => [],
    llm: () => (llm ? { baseUrl: "https://x", apiKey: "k", model: "m", thinking: false } : null),
    fetch: async () => new Response(`data: ${JSON.stringify({ choices: [{ delta: { content: JSON.stringify({ lineups: [{ name: "阵容", units: ["弈子1"] }] }) } }] })}\n\ndata: [DONE]\n\n`),
  });
  return made;
};
const png = new Uint8Array([1, 2, 3]);

it("reads each picture, has the model put them together, and keeps them next to the libraries", async () => {
  const i = importer();
  i.setData(db, null);
  const result = await i.pictures([{ name: "一.png", png }, { name: "二.png", png: new Uint8Array([4]) }]);
  expect(sent.map((m) => m.type)).toEqual(["season", "read", "read"]);
  expect(result).toMatchObject({ problems: [], drafts: [{ guide: { name: "阵容", units: [{ unit: "弈子1" }] } }] });
  const [source] = result.drafts[0]!.guide.sources as { title: string; files: string[]; fetchedAt: string }[];
  expect(source!.title).toBe("一.png、二.png");
  expect(source!.files).toHaveLength(2);
  expect(source!.files.every((f) => existsSync(join(dir, f)))).toBe(true);
  i.stop();
  expect(killed).toBe(1);
});

it("says what is missing before reading anything", async () => {
  await expect(importer().pictures([{ name: "a", png }])).rejects.toThrow("游戏数据还没准备好");
  const keyless = importer(false);
  keyless.setData(db, null);
  await expect(keyless.pictures([{ name: "a", png }])).rejects.toThrow("API Key");
  expect(sent).toEqual([]);
});

it("says so when a picture cannot be read, when the process ends, and when it is cancelled", async () => {
  const i = importer();
  i.setData(db, null);
  answer = ({ id }) => ({ type: "error", id, message: "not a PNG" });
  await expect(i.pictures([{ name: "a", png }])).rejects.toThrow("图片读不了：not a PNG");
  answer = () => null;
  await expect(i.pictures([{ name: "a", png }])).rejects.toThrow("识别中断了");
  const gone = new AbortController();
  gone.abort(new Error("已取消"));
  await expect(i.pictures([{ name: "a", png }], gone.signal)).rejects.toThrow("已取消");
  i.stop();
});

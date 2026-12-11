import type { ImportDraft } from "@tft-master/core";
import type { GameDatabase } from "@tft-master/data";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import type { ArticlePage, OpenArticle } from "./article.ts";
import { GuideImporter, type Tell } from "./importer.ts";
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
const answerOf = (value: unknown) => new Response(`data: ${JSON.stringify({ choices: [{ delta: { content: JSON.stringify(value) } }] })}\n\ndata: [DONE]\n\n`);
const importer = (llm = true, over: { openArticle?: OpenArticle; fetch?: typeof fetch } = {}) => {
  const made = new GuideImporter({
    start, dir, icons: async () => [],
    llm: () => (llm ? { baseUrl: "https://x", apiKey: "k", model: "m", thinking: false } : null),
    fetch: async () => answerOf({ lineups: [{ name: "阵容", units: ["弈子1"] }] }),
    ...over,
  });
  return made;
};
const png = new Uint8Array([1, 2, 3]);
let said: string[];
let drafts: ImportDraft[];
const tell: Tell = (e) => void ("say" in e ? said.push(e.say) : drafts.push(...e.drafts));
beforeEach(() => {
  said = [];
  drafts = [];
});

it("reads each picture, has the model put them together, and keeps them next to the libraries", async () => {
  const i = importer();
  i.setData(db, null);
  const result = await i.pictures([{ name: "一.png", png }, { name: "二.png", png: new Uint8Array([4]) }], tell);
  expect(sent.map((m) => m.type)).toEqual(["season", "read", "read"]);
  expect(result.problems).toEqual([]);
  expect(drafts).toMatchObject([{ guide: { name: "阵容", units: [{ unit: "弈子1" }] } }]);
  const [source] = drafts[0]!.guide.sources as { title: string; files: string[]; fetchedAt: string }[];
  expect(source!.title).toBe("一.png、二.png");
  expect(source!.files).toHaveLength(2);
  expect(source!.files.every((f) => existsSync(join(dir, f)))).toBe(true);
  i.stop();
  expect(killed).toBe(1);
});

it("says what is missing before reading anything", async () => {
  await expect(importer().pictures([{ name: "a", png }], tell)).rejects.toThrow("游戏数据还没准备好");
  const keyless = importer(false);
  keyless.setData(db, null);
  await expect(keyless.pictures([{ name: "a", png }], tell)).rejects.toThrow("API Key");
  expect(sent).toEqual([]);
});

it("says so when a picture cannot be read, when the process ends, and when it is cancelled", async () => {
  const i = importer();
  i.setData(db, null);
  answer = ({ id }) => ({ type: "error", id, message: "not a PNG" });
  await expect(i.pictures([{ name: "a", png }], tell)).rejects.toThrow("图片读不了：not a PNG");
  answer = () => null;
  await expect(i.pictures([{ name: "a", png }], tell)).rejects.toThrow("识别中断了");
  const gone = new AbortController();
  gone.abort(new Error("已取消"));
  await expect(i.pictures([{ name: "a", png }], tell, gone.signal)).rejects.toThrow("已取消");
  i.stop();
});

const article = (over: Partial<ArticlePage> = {}): ArticlePage => ({
  title: "周报", author: "某人", published: "2026-12-09 06:36",
  markdown: "开头\n\n![](https://x/cover)\n\n![](https://x/a)\n\n![](https://x/b)\n\n![](https://x/c)", images: ["cover", "a", "b", "c", "gone"].map((n) => `https://x/${n}`),
  picture: async (url) => (url.endsWith("gone") ? null : { png: new TextEncoder().encode(url), small: new Uint8Array([1]) }),
  close: () => void closed++,
  ...over,
});
let closed: number;
beforeEach(() => void (closed = 0));
type Body = { messages: { content: string | { type: string; text?: string }[] }[] };
const textOf = (init: RequestInit | undefined) => (JSON.parse(init!.body as string) as Body).messages
  .flatMap((m) => (typeof m.content === "string" ? [m.content] : m.content.map((c) => c.text ?? `[${c.type}]`))).join("\n");

it("sorts an article's pictures, then reads one lineup at a time and tells each when it is ready", async () => {
  const asked: string[] = [];
  const i = importer(true, {
    openArticle: async () => article(),
    fetch: async (_url, init) => {
      const text = textOf(init);
      asked.push(text);
      if (asked.length === 1) return answerOf({ lineups: [{ name: "甲", pictures: [2, 3] }, { name: "乙", pictures: [4] }] });
      return answerOf({ lineups: [{ name: text.includes("「甲」") ? "甲" : "乙", units: ["弈子1"] }] });
    },
  });
  i.setData(db, null);
  const result = await i.article("看看这个 https://mp.weixin.qq.com/s/abc?scene=1#rd", tell);
  expect(result.problems).toEqual([]);
  expect(closed).toBe(1);
  // The cover is in no lineup: it is not read.
  expect(sent.filter((m) => m.type === "read")).toHaveLength(3);
  expect(asked[0]).toContain("（第 4 张图）");
  const first = asked.find((t) => t.includes("「甲」这一套"))!;
  expect(first).toContain("（第 1 张图）\n\n（第 2 张图）");
  expect(first).not.toContain("（第 3 张图）");
  expect(drafts.map((d) => [d.guide.name, d.pictures?.length])).toEqual([["甲", 2], ["乙", 1]]);
  const [source] = drafts[0]!.guide.sources as { files: string[] }[];
  expect(source).toMatchObject({ kind: "article", title: "周报", author: "某人", publishedAt: "2026-12-09 06:36", url: "https://mp.weixin.qq.com/s/abc?scene=1#rd" });
  expect(source!.files.map((f) => f.split(".").at(-1))).toEqual(["png", "png", "md"]);
  expect(source!.files.every((f) => existsSync(join(dir, f)))).toBe(true);
  expect(said).toContain("共 2 套阵容，正在读第 1 套「甲」（图 1 / 2）…");
  // Imported again in another order, each keeps its id.
  const ids = new Map(drafts.map((d) => [d.guide.name, d.guide.id]));
  drafts = [];
  let n = 0;
  const again = importer(true, {
    openArticle: async () => article(),
    fetch: async (_url, init) => (n++ ? answerOf({ lineups: [{ name: textOf(init).includes("「甲」") ? "甲" : "乙", units: ["弈子1"] }] })
      : answerOf({ lineups: [{ name: "乙", pictures: [4] }, { name: "甲", pictures: [2, 3] }] })),
  });
  again.setData(db, null);
  await again.article("https://mp.weixin.qq.com/s/abc", tell);
  expect(new Map(drafts.map((d) => [d.guide.name, d.guide.id]))).toEqual(ids);
  i.stop();
  again.stop();
});

it("goes on with the others when one lineup cannot be read, and says so", async () => {
  let n = 0;
  const i = importer(true, {
    openArticle: async () => article(),
    fetch: async () => answerOf(n++ ? { lineups: [{ name: "乙", units: ["弈子1"] }] } : { lineups: [{ name: "甲", pictures: [2] }, { name: "乙", pictures: [4] }] }),
  });
  i.setData(db, null);
  const read = answer;
  answer = (m) => (new TextDecoder().decode(m.png).endsWith("/a") ? { type: "error", id: m.id, message: "坏的" } : read(m));
  expect((await i.article("https://x.example/1", tell)).problems).toEqual(["「甲」没有导入：图片读不了：坏的"]);
  expect(drafts.map((d) => d.guide.name)).toEqual(["乙"]);
  i.stop();
});

it("says what is wrong with an article before paying for it", async () => {
  const fetch = async (): Promise<Response> => { throw new Error("asked"); };
  const i = importer(true, { openArticle: async () => article({ images: [], markdown: "今天天气不错" }), fetch });
  i.setData(db, null);
  await expect(i.article("没有链接", tell)).rejects.toThrow("没有看到链接");
  await expect(i.article("https://x.example/1", tell)).rejects.toThrow("没有看到阵容攻略");
  expect(closed).toBe(1);
  const windowless = importer(true);
  windowless.setData(db, null);
  await expect(windowless.article("https://x.example/1", tell)).rejects.toThrow("桌面程序");
});

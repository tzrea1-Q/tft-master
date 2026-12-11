// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/preact";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Catalog, ClientMessage, ImportDraft, ImportEvent, LibraryListing } from "@tft-master/core";
import { ImportPanel } from "./import.tsx";

const mine: LibraryListing = { id: "mine", name: "冲分", kind: "custom", active: true, guides: [] };
const catalog = {
  version: "1", augments: {}, library: null, libraries: [mine], guides: [],
  units: [{ name: "阿狸" }, { name: "盖伦" }, { name: "蕾欧娜" }], items: [{ name: "无尽之刃" }, { name: "最后的轻语" }],
} as unknown as Catalog;
const done: ImportEvent = { done: { problems: ["「双C」里这些名字本赛季没有，没有写进去：德莱厄斯"], seconds: 20, yuan: 0.01 } };
const drafts: ImportDraft[] = [{
    guide: { id: "7000000001", name: "双C", units: [{ unit: "阿狸", items: ["无尽之刃"], carry: true, at: [4, 1] }, { unit: "盖伦" }], notes: { core: "速八" } },
    doubts: [{ unit: "盖伦", text: "本机没有读到这个弈子，只有模型这么看" }, { text: "阵容码里还有：蕾欧娜" }],
}];
const lines = (...events: ImportEvent[]) => new Response(events.map((e) => `${JSON.stringify(e)}\n`).join(""));

let answer: () => Response;
beforeEach(() => {
  vi.stubGlobal("createImageBitmap", async () => ({ width: 1, height: 1, close() {} }));
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ drawImage() {} } as never);
  vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue("data:image/png;base64,AA==");
  vi.stubGlobal("fetch", vi.fn(async () => answer()));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const open = () => {
  const sent: ClientMessage[] = [];
  render(<ImportPanel catalog={catalog} own={[mine]} into={mine} disabled={false} send={(m) => sent.push(m)} />);
  return sent;
};
const pick = () => fireEvent.change(screen.getByLabelText("导入一图流"), { target: { files: [new File(["x"], "图.png", { type: "image/png" })] } });

test("shows what was read with what to doubt, and saves it as the user changed it", async () => {
  answer = () => lines({ say: "正在识别…" }, { drafts }, done);
  const sent = open();
  pick();
  expect(await screen.findByText("阵容码里还有：蕾欧娜")).toBeTruthy();
  expect(JSON.parse((vi.mocked(fetch).mock.calls[0]![1] as { body: string }).body)).toEqual({ pictures: [{ name: "图.png", png: "AA==" }] });
  expect(await screen.findByText(/德莱厄斯/)).toBeTruthy();
  expect(screen.getByText("本机没有读到这个弈子，只有模型这么看")).toBeTruthy();
  fireEvent.input(screen.getByLabelText("名字"), { target: { value: "阿狸双C" } });
  fireEvent.click(screen.getByLabelText("去掉盖伦"));
  fireEvent.change(screen.getByLabelText("阿狸的第 2 件装备"), { target: { value: "最后的轻语" } });
  fireEvent.change(screen.getByLabelText("加一个弈子"), { target: { value: "蕾欧娜" } });
  fireEvent.change(screen.getByLabelText("节奏"), { target: { value: "fast8" } });
  fireEvent.click(screen.getByText("存入「冲分」"));
  expect(sent).toEqual([{ type: "library", action: "put", id: "mine", guide: {
    id: "7000000001", name: "阿狸双C", tempo: "fast8", notes: { core: "速八" },
    units: [{ unit: "阿狸", items: ["无尽之刃", "最后的轻语"], carry: true, at: [4, 1] }, { unit: "蕾欧娜" }],
  } }]);
  expect(screen.getByText("「阿狸双C」已存入「冲分」")).toBeTruthy();
  fireEvent.click(screen.getByText("关闭"));
});

test("says why an import failed", async () => {
  answer = () => lines({ error: "先在「设置」里填好教练的 API Key" });
  open();
  pick();
  await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("API Key"));
  fireEvent.click(screen.getByText("知道了"));
  expect(screen.queryByRole("alert")).toBeNull();
});

test("shows an article's lineups as they are ready, each next to its pictures", async () => {
  const body = new TransformStream<Uint8Array, Uint8Array>();
  const writer = body.writable.getWriter();
  const tell = (e: ImportEvent) => writer.write(new TextEncoder().encode(`${JSON.stringify(e)}\n`));
  answer = () => new Response(body.readable);
  const sent = open();
  fireEvent.input(screen.getByLabelText("文章或视频链接"), { target: { value: "https://mp.weixin.qq.com/s/abc" } });
  fireEvent.click(screen.getByText("导入"));
  void tell({ say: "共 2 套阵容，正在读第 1 套…" });
  expect(await screen.findByText("共 2 套阵容，正在读第 1 套…")).toBeTruthy();
  expect(JSON.parse((vi.mocked(fetch).mock.calls[0]![1] as { body: string }).body)).toEqual({ url: "https://mp.weixin.qq.com/s/abc" });
  const sources = [{ kind: "article", title: "周报", author: "某人", publishedAt: "2026-12-09 06:36" }];
  void tell({ drafts: [{ ...drafts[0]!, guide: { ...drafts[0]!.guide, sources }, pictures: ["data:image/jpeg;base64,AA=="] }] });
  expect(await screen.findByText("来自《周报》 · 某人 · 2026-12-09 06:36")).toBeTruthy();
  expect(screen.getByAltText("第 1 张图").getAttribute("src")).toMatch(/^blob:/);
  // What the user does meanwhile is kept when the next one comes.
  fireEvent.click(screen.getByText("存入「冲分」"));
  expect(sent).toHaveLength(1);
  void tell({ drafts: [{ ...drafts[0]!, guide: { ...drafts[0]!.guide, id: "7000000002", name: "第二套" } }] });
  expect(await screen.findByLabelText("第二套")).toBeTruthy();
  expect(screen.queryByLabelText("双C")).toBeNull();
  fireEvent.click(screen.getByText("不等后面的了"));
  expect(screen.queryByText("不等后面的了")).toBeNull();
  expect(screen.getByLabelText("第二套")).toBeTruthy();
  fireEvent.click(screen.getByText("不要这套"));
  fireEvent.click(screen.getByText("关闭"));
});

test("has nowhere to import to without a library of one's own", () => {
  render(<ImportPanel catalog={catalog} own={[]} into={null} disabled={false} send={() => {}} />);
  expect(screen.getByText(/新建一个自己的库/)).toBeTruthy();
});

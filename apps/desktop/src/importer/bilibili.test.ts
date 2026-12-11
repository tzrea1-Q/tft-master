import { expect, it } from "vitest";
import { inPage, needsCheck, pickAudio, pickVideo, streams, subtitleLines, subtitleUrl, videoFacts, videoUrl } from "./bilibili.ts";
import { transcript } from "./video.ts";

it("knows a video's link, also in an app's sharing text", () => {
  expect(videoUrl("https://www.bilibili.com/video/BV16skkz5Eez/?spm_id_from=333.1&vd_source=x")).toBe("https://www.bilibili.com/video/BV16skkz5Eez/");
  expect(videoUrl("【标题-哔哩哔哩】 https://www.bilibili.com/video/BV16skkz5Eez?p=3")).toBe("https://www.bilibili.com/video/BV16skkz5Eez/?p=3");
  expect(videoUrl("【标题】 http://b23.tv/AbC123 看看")).toBe("https://b23.tv/AbC123");
  expect(videoUrl("BV16skkz5Eez")).toBe("https://www.bilibili.com/video/BV16skkz5Eez/");
  expect(videoUrl("https://mp.weixin.qq.com/s/abc")).toBeNull();
});

it("reads what the player is told about a video", () => {
  const view = { bvid: "BV1", title: "阵容", pubdate: 1796278969, duration: 401, desc: " 简介 ", owner: { name: "某人" } };
  const facts = { bvid: "BV1", title: "阵容", author: "某人", published: "2026-12-03 14:22", description: "简介", seconds: 401 };
  expect(videoFacts({ code: 0, data: { View: view } })).toEqual(facts);
  expect(videoFacts({ code: 0, data: view })).toEqual(facts);
  expect(videoFacts(view)).toEqual(facts);
  expect(videoFacts({ code: 0, data: { ...view, pages: [{ part: "上", duration: 200 }, { part: "下", duration: 201 }] } }, 2)).toMatchObject({ title: "阵容 · 下", seconds: 201 });
  expect(videoFacts({ code: -404, message: "啥都木有" })).toBeNull();
});

const playing = { code: 0, data: { timelength: 400_000, dash: {
  video: [
    { baseUrl: "https://a/1080", backupUrl: ["https://b/1080", "https://a/1080"], codecs: "avc1.640032", bandwidth: 2_000_000, height: 1080 },
    { base_url: "https://a/1080h", codecs: "hvc1.1", bandwidth: 1_000_000, height: 1080 },
    { baseUrl: "https://a/720", codecs: "avc1.64001F", bandwidth: 1_000_000, height: 720 },
  ],
  audio: [{ baseUrl: "https://a/a2", codecs: "mp4a.40.2", bandwidth: 170_000 }, { baseUrl: "https://a/a1", codecs: "mp4a.40.2", bandwidth: 65_000 }],
} } };

it("picks the sharpest picture that is not too much, and the smallest sound", () => {
  const s = streams(playing)!;
  expect(s.video[0]!.urls).toEqual(["https://a/1080", "https://b/1080"]);
  expect(pickVideo(s, 200_000_000)!.height).toBe(1080);
  expect(pickVideo(s, 60_000_000)!.height).toBe(720);
  expect(pickAudio(s)!.urls).toEqual(["https://a/a1"]);
  expect(streams({ code: 0, data: { v_voucher: "voucher_1" } })).toBeNull();
  expect(needsCheck({ code: 0, data: { v_voucher: "voucher_1" } })).toBe(true);
  expect(needsCheck(playing)).toBe(false);
});

it("takes the Chinese subtitles, those by people first", () => {
  const told = (subtitles: unknown[]) => ({ code: 0, data: { subtitle: { subtitles } } });
  expect(subtitleUrl(told([]))).toBeNull();
  expect(subtitleUrl(told([{ lan: "ai-zh", subtitle_url: "//s.com/ai?k=1" }]))).toBe("https://s.com/ai?k=1");
  expect(subtitleUrl(told([{ lan: "en", subtitle_url: "//s.com/en" }, { lan: "ai-zh", subtitle_url: "//s.com/ai" }, { lan: "zh-CN", subtitle_url: "//s.com/zh" }]))).toBe("https://s.com/zh");
  const lines = subtitleLines({ body: [{ from: 0.5, to: 2, content: "第一套" }, { from: 2, to: 4, content: "爵士金克丝" }, { from: 20, to: 22, content: "第二套" }, { from: 22, content: " " }] });
  expect(transcript(lines)).toBe("[0:00] 第一套，爵士金克丝\n[0:20] 第二套");
});

it("finds what the page itself has in it", () => {
  const html = `<script>window.__playinfo__=${JSON.stringify(playing)}</script><script>window.__INITIAL_STATE__={"videoData":{"bvid":"BV1","title":"a;b"}};(function(){var s;}());</script>`;
  expect(streams(inPage(html, "__playinfo__"))!.seconds).toBe(400);
  expect(inPage(html, "__INITIAL_STATE__")).toEqual({ videoData: { bvid: "BV1", title: "a;b" } });
  expect(inPage("<html></html>", "__playinfo__")).toBeNull();
});

import { expect, it } from "vitest";
import { articleKey, articleText, articleUrl } from "./article.ts";

it("finds the link in what was pasted", () => {
  expect(articleUrl("http://mp.weixin.qq.com/s/AbC-1_2")).toBe("https://mp.weixin.qq.com/s/AbC-1_2");
  expect(articleUrl("这篇写得好：https://mp.weixin.qq.com/s?__biz=A==&mid=1&idx=2&sn=f，快看")).toBe("https://mp.weixin.qq.com/s?__biz=A==&mid=1&idx=2&sn=f");
  expect(() => articleUrl("file:///etc/passwd")).toThrow("没有看到链接");
  expect(() => articleUrl("https://www.bilibili.com/video/BV1")).toThrow("B 站");
});

it("knows the same article however it was shared", () => {
  const long = "https://mp.weixin.qq.com/s?__biz=A==&mid=1&idx=2&sn=f";
  expect(articleKey(`${long}&chksm=x&scene=27#wechat_redirect`)).toBe(articleKey(long));
  expect(articleKey("https://mp.weixin.qq.com/s/abc?scene=1#rd")).toBe("https://mp.weixin.qq.com/s/abc");
  expect(articleKey("https://lol.qq.com/news/detail.shtml?docid=1")).not.toBe(articleKey("https://lol.qq.com/news/detail.shtml?docid=2"));
});

it("keeps the text, and says where the pictures sent along were", () => {
  const md = "## 甲  \n\n![图](https://x/a \"t\")\n\n\n\n看[这里](https://x/l)\n\n![](https://x/ad)\n\n![](https://x/b)";
  expect(articleText(md, ["https://x/b", "https://x/a"])).toBe("## 甲\n\n（第 2 张图）\n\n看这里\n\n（第 1 张图）");
});

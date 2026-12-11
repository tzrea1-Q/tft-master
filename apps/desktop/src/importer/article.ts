// What an article is to the importer (S37), whoever opens it: in the app a
// window of its own (article-window.ts), in tests nothing at all.

/** Opens an article for reading; throws with what to tell the user. */
export type OpenArticle = (url: string, opts: { signal?: AbortSignal; say: (text: string) => void }) => Promise<ArticlePage>;

export interface Article {
  title: string;
  author: string;
  /** "YYYY-MM-DD", with " HH:mm" when the page says so; empty when it does not. */
  published: string;
  markdown: string;
  /** Absolute URLs in the order of the text. */
  images: string[];
}

export interface ArticlePage extends Article {
  /** One of its pictures; null when it cannot be had or is too small to be a guide. */
  picture(url: string): Promise<ArticlePicture | null>;
  close(): void;
}

export interface ArticlePicture {
  png: Uint8Array;
  /** A small JPEG, to tell what it is about. */
  small: Uint8Array;
}

/** The address in what the user pasted, which may be an app's sharing text. */
export function articleUrl(pasted: string): string {
  const found = /https?:\/\/[^\s<>"'，。；、「」『』【】（）]+/i.exec(pasted)?.[0];
  let url: URL;
  try {
    url = new URL(found ?? "");
  } catch {
    throw new Error("没有看到链接，把文章的网址粘贴进来");
  }
  // WeChat still hands out http links; every site worth reading answers on https.
  url.protocol = "https:";
  if (/(^|\.)(bilibili\.com|b23\.tv)$/.test(url.hostname)) throw new Error("还不能导入 B 站视频");
  return url.href;
}

/** The same article has the same key, however it was shared. */
export function articleKey(href: string): string {
  const url = new URL(href);
  url.hash = "";
  const { searchParams: p } = url;
  if (url.hostname === "mp.weixin.qq.com") {
    // Long links say which article by these; the rest is how it was shared. Short ones have it in the path.
    const kept = ["__biz", "mid", "idx", "sn"].flatMap((k) => (p.get(k) ? [[k, p.get(k)!] as [string, string]] : []));
    url.search = new URLSearchParams(kept).toString();
  }
  return url.href;
}

const IMAGE = /!\[[^\]]*\]\(\s*(\S+?)(?:\s+"[^"]*")?\s*\)|<img[^>]*\ssrc="([^"]+)"[^>]*>/g;
const MAX_TEXT = 20_000;

/** The article's text with the pictures that are sent along named where they were, and the rest left out. */
export function articleText(markdown: string, shown: readonly string[]): string {
  return markdown
    .replace(IMAGE, (_, md?: string, html?: string) => {
      const n = shown.indexOf(md ?? html ?? "");
      return n >= 0 ? `（第 ${n + 1} 张图）` : "";
    })
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[ \t]+$/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, MAX_TEXT);
}

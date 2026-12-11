// What Bilibili's own player is told about a video (S38), as far as importing
// needs it. The requests are the player's; only their answers are read here.

export interface VideoFacts {
  bvid: string;
  title: string;
  author: string;
  /** "YYYY-MM-DD HH:mm", Beijing time. */
  published: string;
  description: string;
  seconds: number;
}

export interface Stream {
  /** The same file in several places, the likeliest first. */
  urls: string[];
  codecs: string;
  /** Bits a second. */
  bandwidth: number;
  height: number;
}

export interface Streams {
  video: Stream[];
  audio: Stream[];
  seconds: number;
}

type Json = Record<string, unknown>;
const object = (v: unknown): Json => (typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Json) : {});
const list = (v: unknown): unknown[] => (Array.isArray(v) ? (v as unknown[]) : []);
const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const number = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);

/** Whether what was pasted is a video's link, and the address to open; null when it is none of Bilibili's. */
export function videoUrl(pasted: string): string | null {
  const short = /https?:\/\/(?:www\.)?b23\.tv\/[\w-]+/i.exec(pasted)?.[0];
  if (short) return short.replace(/^http:/i, "https:");
  const id = /\b(BV[0-9A-Za-z]{10}|av\d{1,20})\b/.exec(pasted)?.[1];
  if (!id) return null;
  const page = Number(/[?&]p=(\d{1,4})\b/.exec(pasted)?.[1] ?? 1);
  return `https://www.bilibili.com/video/${id}/${page > 1 ? `?p=${page}` : ""}`;
}

/** `x/web-interface/(wbi/)view` or `…/view/detail`, or the page's own `videoData`. */
export function videoFacts(answer: unknown, page = 1): VideoFacts | null {
  const data = object(object(answer).data);
  const v = "View" in data ? object(data.View) : "bvid" in data ? data : object(answer);
  if (!text(v.bvid) || !text(v.title)) return null;
  const parts = list(v.pages).map(object);
  const part = parts.length > 1 ? parts[page - 1] : undefined;
  const at = new Date((number(v.pubdate) + 8 * 3600) * 1000).toISOString();
  return {
    bvid: text(v.bvid),
    title: [text(v.title), text(part?.part)].filter(Boolean).join(" · "),
    author: text(object(v.owner).name),
    published: number(v.pubdate) ? `${at.slice(0, 10)} ${at.slice(11, 16)}` : "",
    description: text(v.desc),
    seconds: number(part?.duration) || number(v.duration),
  };
}

/** `x/player/(wbi/)playurl`, or the page's own `__playinfo__`. */
export function streams(answer: unknown): Streams | null {
  const data = object(object(answer).data);
  const dash = object(data.dash);
  const read = (v: unknown) => list(v).map(object).flatMap((s): Stream[] => {
    const urls = [s.baseUrl ?? s.base_url, ...list(s.backupUrl ?? s.backup_url)].filter((u): u is string => typeof u === "string" && /^https?:/.test(u));
    return urls.length ? [{ urls: [...new Set(urls)], codecs: text(s.codecs), bandwidth: number(s.bandwidth), height: number(s.height) }] : [];
  });
  const found = { video: read(dash.video), audio: read(dash.audio), seconds: number(data.timelength) / 1000 || number(dash.duration) };
  return found.video.length || found.audio.length ? found : null;
}

/** The player was turned away until the visitor shows to be a person. */
export function needsCheck(answer: unknown): boolean {
  const { code, data } = object(answer);
  return code === -352 || code === -412 || Boolean(text(object(data).v_voucher));
}

/** `x/player/(wbi/)v2`: the address of the Chinese subtitles, those written by people first; null when there are none to this visitor. */
export function subtitleUrl(answer: unknown): string | null {
  const all = list(object(object(object(answer).data).subtitle).subtitles).map(object)
    .flatMap((s) => (text(s.subtitle_url) ? [{ lan: text(s.lan), url: text(s.subtitle_url) }] : []));
  const best = all.find((s) => /^zh/.test(s.lan)) ?? all.find((s) => s.lan === "ai-zh");
  return best ? new URL(best.url, "https://www.bilibili.com").href.replace(/^http:/, "https:") : null;
}

export interface Line {
  /** Seconds. */
  from: number;
  text: string;
}

/** The subtitles themselves. */
export function subtitleLines(answer: unknown): Line[] {
  return list(object(answer).body).map(object).flatMap((l) => (text(l.content) ? [{ from: number(l.from), text: text(l.content) }] : []));
}

/** What the page has in it from the start: for visitors who are signed in the player does not ask again. */
export function inPage(html: string, name: "__playinfo__" | "__INITIAL_STATE__"): unknown {
  const start = html.indexOf("{", html.search(new RegExp(`window\\.${name}\\s*=`)));
  if (!html.includes(`window.${name}`) || start < 0) return null;
  const end = html.indexOf("</script>", start);
  const body = html.slice(start, end < 0 ? undefined : end);
  // Statements may follow the object.
  const cut = body.indexOf(";(function");
  try {
    return JSON.parse(cut < 0 ? body.replace(/;\s*$/, "") : body.slice(0, cut));
  } catch {
    return null;
  }
}

/** The sharpest picture up to 1080p that is not too much to fetch, in a format every machine plays. */
export function pickVideo(s: Streams, maxBytes: number): Stream | null {
  const plays = s.video.filter((v) => v.codecs.startsWith("avc"));
  const fits = plays.filter((v) => v.height <= 1080 && (v.bandwidth * s.seconds) / 8 <= maxBytes);
  return fits.sort((a, b) => b.height - a.height || b.bandwidth - a.bandwidth)[0] ?? null;
}

/** Speech needs no more than the smallest. */
export const pickAudio = (s: Streams): Stream | null =>
  s.audio.filter((a) => a.codecs.startsWith("mp4a")).sort((a, b) => a.bandwidth - b.bandwidth)[0] ?? null;

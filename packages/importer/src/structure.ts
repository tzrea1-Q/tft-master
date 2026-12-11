// From what a source says to lineups on the guide skeleton (issue 28): one call
// to the model. It gets what this machine read (text with its place, item icons,
// the units of the team codes) and the picture itself, and is asked to tell what
// is what, not to recognize small icons, which it is bad at (research/29 §2.3).

import { LlmError, streamChat, type ChatMessage, type ContentPart, type LlmConfig, type Usage } from "@tft-master/coach";
import type { Names } from "./names.ts";
import { iconGroups, nameBy, nameLeftOf, type PictureFacts } from "./picture.ts";

export interface Material {
  /** Shown as where it came from. */
  title: string;
  /** Text of the article, or what is said in the video. */
  text?: string;
  /** The text is what a machine heard, and the pictures are a video's. */
  spoken?: boolean;
  pictures: { facts: PictureFacts; /** data URL */ image: string }[];
  /** The one lineup wanted, when the source has several (outline.ts). */
  only?: string;
}

/** What the model says, as it comes: every field may be missing or wrong. */
export interface RawLineup {
  name?: unknown;
  units?: unknown;
  [key: string]: unknown;
}

export interface Structured {
  lineups: RawLineup[];
  usages: Usage[];
  totalMs: number;
}

const RULES = `你把云顶之弈的攻略整理成结构化的 JSON。材料来自一张或几张图、一篇文章，或一段视频的字幕。

给你的「本机识别」是程序从图上读出来的，坐标是像素 [左, 上, 宽, 高]：
- 「文字」是 OCR 的结果，可能有错字；竖排的名字有时只读出前几个字（例如「阿卡」是阿卡丽）。
- 「装备图标」是和官方图标逐个比对出来的，名字可信。图上装备是什么，以它为准，不要自己认图标。挨在一起的写成一组，坐标是整组的；一组画在哪个弈子头像的下缘、下面或旁边，就是那个弈子的装备，按坐标和弈子名字对应；写了「在某某旁边」的就是那个弈子的；写了「左边是某某」的是那个弈子的推荐装备清单。一个弈子两种都有时，units 的 items 用「在旁边」的那组，清单写进 gear。有的图标没认出来，组里会少一件。「某某纹章」可能只是羁绊图标，要看它的位置。
- 「阵容码」解码出的弈子可信，通常就是成型阵容。

要做的事：
1. 找出材料里有几套阵容（成型阵容）。同一套的几张图合成一套；只是过渡或变体的不要单独算一套；没有阵容就返回空列表。
2. 每套按下面的字段填。材料里没有的字段不要写，绝对不要凭你对这个游戏的了解去补。
3. 弈子、装备、羁绊、海克斯一律写「名表」里的全名，把俗称换成全名（例如羊刀是鬼索的狂暴之刃）。名表里没有的不要写。

字段：
- name：阵容名，用材料里的叫法。
- units：成型阵容的全部弈子，没有装备的也要写，通常 7–10 个，每个 { "unit", "star", "items", "carry", "at", "flex" }。
  - star：材料标了三星（或说要追三星）写 3；没说就不写。头像角上的 1–5 通常是费用，不是星级。
  - items：给它推荐的成装，最多 3 件，主推的在前。
  - carry：主 C 写 true，一般 1–2 个。
  - at：[排, 格]，棋盘 4 排 7 格，第 1 排是前排（图上最上面一排），格从左数，1–7。单数排靠左、双数排向右错半格。图上画了棋盘（六边形格子）时，棋盘上的每个弈子都要写：头像在棋盘的哪一排、从左数第几格，空格子也要数进去；数不准就写最接近的，程序会按名字的坐标校正。没有画棋盘就都不写。
- boards：{ "early": [弈子名], "middle": [弈子名] }，前期（4–5 人口）和中期（6–7 人口）的过渡。
- gear：[{ "unit", "sets": [[装备 3 件]], "artifacts": [神器], "radiants": [光明装备], "emblems": [纹章] }]，除 units 里的以外的备选装备。
- tempo：reroll5、reroll6、reroll7（几级追三星）、fast8、fast9，材料说清楚了才写。
- levels：[{ "round": "4-1", "level": 8 }]，材料写了哪回合升几级才写。
- rollAt：几级大搜；stopStar：主 C 几星停手（2 或 3）。
- components：选秀优先的散件，想要的在前。
- augments：{ "recommended": [], "alternatives": [], "avoid": [] }。
- needsAugment：没有就不能玩的海克斯。
- quality：评级（S、A、B、C、D）。
- statistics：{ "avgPlace", "top4", "win", "pickRate", "games" }，比率写 0–1 的小数。
- codes：{ "late": 成型的阵容码, "early": 前期的 }，原样抄。
- patch：版本，如 19.1b。author：作者。
- exits：材料写了什么时候转什么、什么时候稳血才写：[{ "when": …, "stabilize": true, "text": "一句话" }]，when 是 { "kind": "short", "by": "4-2", "units": [], "copies": 6 }、{ "kind": "contested", "rivals": 2 } 或 { "kind": "health", "below": 30 }。
- notes：打法文字，按时刻分段，用材料里的话，去掉寒暄：core（核心思路）、opening（1 阶段）、early（2 阶段）、augments（海克斯怎么选）、carousel（选秀）、middle（3 阶段和解锁）、rolling（大搜）、stabilize（稳血、上 9）、endgame（收尾补强）、items（装备）、positioning（站位）、matchups（克制）。

只输出一个 JSON 对象：{ "lineups": [ … ] }。`;

const SPOKEN = "视频的口播，[分:秒] 是说到的时间。是语音识别出来的，名字常有同音错字（例如「云安娜」是芸阿娜）：按读音换成名表里的全名，换不准的不要写。打法文字用口播里的话，改掉错字，去掉寒暄和广告：";

/** The part of the prompt that stays the same for the season, so that the provider can cache it. */
export function systemPrompt(names: Names): string {
  const list = (title: string, kind: Parameters<Names["all"]>[0]) => `${title}：${names.all(kind).join("、")}`;
  return [RULES, "", "## 名表", list("弈子", "unit"), list("羁绊", "trait"), list("装备", "item"), list("海克斯", "augment")].join("\n");
}

const box = (b: { left: number; top: number; width: number; height: number }) => `[${b.left}, ${b.top}, ${b.width}, ${b.height}]`;

export function renderFacts(f: PictureFacts, names: Names): string {
  const icons = iconGroups(f.icons);
  return [
    `本机识别（图宽 ${f.width}、高 ${f.height}）：`,
    "文字：",
    ...f.lines.map((l) => `${box(l.box)} ${l.text}`),
    icons.length ? "装备图标（挨在一起的写成一组）：" : "装备图标：没有认出来的",
    ...icons.map((g) => {
      const by = nameBy(g.box, g.box.height, f.lines, names);
      const left = by ? null : nameLeftOf(g.box, g.box.height, f.lines, names);
      return `${box(g.box)} ${g.items.map(names.nameOf).join("、")}${by ? `（在「${by}」旁边）` : left ? `（左边是「${left}」）` : ""}`;
    }),
    ...f.codes.map((c) => `阵容码 ${c.code}：${c.units.map(names.nameOf).join("、")}${
      c.maybe.length ? `；另有 ${c.maybe.length} 个不确定：${c.maybe.map((m) => m.map(names.nameOf).join(" 或 ")).join("，")}` : ""}`),
  ].join("\n");
}

export function buildImportMessages(material: Material, names: Names): ChatMessage[] {
  const parts: ContentPart[] = [{ type: "text", text: `材料：${material.title}` }];
  if (material.text) parts.push({ type: "text", text: `${material.spoken ? SPOKEN : "正文："}\n${material.text}` });
  material.pictures.forEach((p, i) => {
    parts.push({ type: "text", text: `第 ${i + 1} 张图\n${renderFacts(p.facts, names)}` });
    parts.push({ type: "image_url", image_url: { url: p.image } });
  });
  if (material.only) parts.push({ type: "text", text: `材料里有好几套阵容，这次只整理「${material.only}」这一套，lineups 里只写它；别的阵容的弈子、装备和打法不要写进来。` });
  return [{ role: "system", content: systemPrompt(names) }, { role: "user", content: parts }];
}

/** The lineups in the model's answer; null when it is not the JSON asked for. */
export function parseLineupsJson(text: string): RawLineup[] | null {
  const body = text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1);
  try {
    const value = JSON.parse(body) as { lineups?: unknown };
    if (!Array.isArray(value.lineups)) return null;
    return value.lineups.filter((l): l is RawLineup => typeof l === "object" && l !== null && !Array.isArray(l));
  } catch {
    return null;
  }
}

export async function structure(input: {
  config: LlmConfig; names: Names; material: Material; fetch?: typeof fetch; signal?: AbortSignal;
}): Promise<Structured> {
  const { value, usages, totalMs } = await askForJson(input, buildImportMessages(input.material, input.names), parseLineupsJson);
  return { lineups: value, usages, totalMs };
}

/** Now and then an answer has a bracket too many: one lineup in eight, at worst. */
const ATTEMPTS = 3;
const BUSY_WAIT_MS = 3000;

/** An answer that is not the JSON asked for is asked for again, and so is one that never came:
 * reading the pictures takes long enough for the connection to have been dropped, and the service is at times too busy. */
export async function askForJson<T>(
  input: { config: LlmConfig; fetch?: typeof fetch; signal?: AbortSignal }, messages: ChatMessage[], parse: (text: string) => T | null,
): Promise<{ value: T; usages: Usage[]; totalMs: number }> {
  const usages: Usage[] = [];
  let totalMs = 0;
  for (let attempt = 1; ; attempt++) {
    let result;
    try {
      result = await streamChat(input.config, messages, {
        json: true, ...(input.fetch && { fetch: input.fetch }), ...(input.signal && { signal: input.signal }),
      });
    } catch (error) {
      const busy = error instanceof LlmError && (error.status === 429 || error.status === 503);
      if (attempt === ATTEMPTS || !(busy || error instanceof TypeError) || input.signal?.aborted) throw error;
      if (busy) await new Promise((resolve) => setTimeout(resolve, BUSY_WAIT_MS));
      continue;
    }
    totalMs += result.totalMs;
    if (result.usage) usages.push(result.usage);
    const value = parse(result.text);
    if (value) return { value, usages, totalMs };
    if (attempt === ATTEMPTS) throw new Error("模型的回答不是要求的格式");
  }
}

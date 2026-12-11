// Which lineups a long source has, and which of its pictures are about which
// (S37): articles come with dozens of pictures, several to a lineup, next to
// covers and codes to scan. One call with small pictures sorts them, so that
// only what belongs to a lineup is read closely, one lineup at a time.

import type { ContentPart, LlmConfig, Usage } from "@tft-master/coach";
import { askForJson } from "./structure.ts";

export interface OutlineEntry {
  name: string;
  /** Places in the source's pictures, from 0. */
  pictures: number[];
}

export const MAX_LINEUPS = 15;
/** More than this says the same again. */
const MAX_PICTURES = 5;

const RULES = `你在整理一篇云顶之弈的攻略文章。下面是标题、正文（「（第 n 张图）」是图在文中的位置）和缩小了的图。先不用细看内容，只要分清：文章讲了哪几套阵容（成型阵容），每一套分别在哪几张图里。

- 一套阵容常有好几张图（阵容和站位、装备、运营），通常挨在一起，标题相同：都归到这一套。
- 一张图里完整地讲了好几套时，每套都写上这张图。
- 只有名字或数据的排行榜、封面、广告、二维码、英雄或装备的介绍，不属于任何一套。封面上画全了一套阵容的弈子时才算它的图。
- 正文用文字讲清楚了弈子的阵容，没有图也算一套，pictures 写空列表。
- 同一套的过渡和变体不单独算。
- 按文章里的顺序。name 用文章里的叫法，各套要能区分开。

只输出一个 JSON 对象：{ "lineups": [{ "name": "…", "pictures": [1, 2] }] }，图的编号从 1 开始。没有阵容就返回空列表。`;

const VIDEO_RULES = `你在整理一个讲云顶之弈阵容的视频。下面是标题、口播（[分:秒] 是说到的时间，语音识别的，名字有同音错字）和画面的截图（标了出现的时间）。先不用细看内容，只要分清：视频讲了哪几套阵容（成型阵容），每一套该看哪几张截图。

- 每套选 1–2 张画着**这一套**完整棋盘或阵容清单、字看得清的图，画面上的标题和口播的时间都能用来对应。成型的在前。
- 过渡、变阵的图只在没有别的图或它还写了装备、运营时选。几乎一样的图只选一张。
- 游戏实况、战斗、人物、广告、片头片尾不选。整个视频都是实况、没有阵容图时，选一张成型阵容站在棋盘上的实况，没有就写空列表。
- 口播讲清楚了弈子的阵容，没有合适的图也算一套，pictures 写空列表。只提了一句名字的不算。
- 同一套的过渡和变体不单独算。
- 按视频里的顺序。name 用视频里的叫法（画面上写了的以画面为准），各套要能区分开。

只输出一个 JSON 对象：{ "lineups": [{ "name": "…", "pictures": [1, 2] }] }，图的编号从 1 开始。没有阵容就返回空列表。`;

export function parseOutline(text: string, pictures: number): OutlineEntry[] | null {
  let value: { lineups?: unknown };
  try {
    value = JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1)) as { lineups?: unknown };
  } catch {
    return null;
  }
  if (!Array.isArray(value.lineups)) return null;
  const seen = new Set<string>();
  return value.lineups.flatMap((v: unknown): OutlineEntry[] => {
    const { name, pictures: at } = (v ?? {}) as { name?: unknown; pictures?: unknown };
    if (typeof name !== "string" || !name.trim() || seen.has(name.trim())) return [];
    seen.add(name.trim());
    const places = [...new Set((Array.isArray(at) ? (at as unknown[]) : []).map((n) => Number(n) - 1))];
    return [{ name: name.trim().slice(0, 60), pictures: places.filter((n) => Number.isInteger(n) && n >= 0 && n < pictures).slice(0, MAX_PICTURES) }];
  });
}

export async function outline(input: {
  config: LlmConfig; kind: "article" | "video"; title: string; text: string;
  pictures: { /** data URL */ url: string; label?: string }[]; fetch?: typeof fetch; signal?: AbortSignal;
}): Promise<{ lineups: OutlineEntry[]; usages: Usage[] }> {
  const parts: ContentPart[] = [{ type: "text", text: `标题：${input.title}\n${input.kind === "video" ? "口播" : "正文"}：\n${input.text || "（没有文字）"}` }];
  input.pictures.forEach(({ url, label }, i) => {
    parts.push({ type: "text", text: `第 ${i + 1} 张图${label ? `（${label}）` : ""}` });
    parts.push({ type: "image_url", image_url: { url } });
  });
  const { value, usages } = await askForJson(
    input, [{ role: "system", content: input.kind === "video" ? VIDEO_RULES : RULES }, { role: "user", content: parts }], (text) => parseOutline(text, input.pictures.length),
  );
  return { lineups: value, usages };
}

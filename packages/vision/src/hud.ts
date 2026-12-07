// What the game's HUD says (issue 19): stage, level, XP, gold and the five shop
// slots. The boxes were measured on 3840x2160; the HUD scales with the height of
// the window's client area and stays centered.

import type { ShopSlot, Xp } from "@tft-master/core";
import type { GameDatabase, SeasonConfig } from "@tft-master/data";
import { crop, isBright, type Pixels } from "./pixels.ts";
import type { Reader } from "./reader.ts";

export interface Size {
  width: number;
  height: number;
}

export interface Rect extends Size {
  left: number;
  top: number;
}

export interface HudReading {
  /** Round shown at the top, e.g. "3-2". Null in stage 1, where it sits elsewhere. */
  stage: string | null;
  level: number;
  xp: Xp | null;
  gold: number;
  shop: ShopSlot[];
}

/** What the names and numbers on screen can be this season. */
export interface Vocabulary {
  /** Name of everything the shop sells -> unit id. */
  units: ReadonlyMap<string, string>;
  /** XP shown as needed at each level. */
  xpToNextLevel: Readonly<Record<string, number>>;
}

export function vocabulary(db: GameDatabase, config: SeasonConfig | null): Vocabulary {
  // The shop also sells the legends of cost 7; what costs nothing is summoned. Of two
  // units with one name (阿卡丽), the first is the one the shop sells.
  const sold = db.units.filter((u) => u.cost >= 1 && u.name).reverse();
  return {
    units: new Map(sold.map((u) => [u.name, u.id])),
    xpToNextLevel: config?.xpToNextLevel.byLevel ?? {},
  };
}

type Field = "stage" | "level" | "xp" | "gold" | "shop1" | "shop2" | "shop3" | "shop4" | "shop5";
type Box = [left: number, top: number, right: number, bottom: number];

const CARD_LEFT = [1098, 1502, 1906, 2310, 2714];
const BOXES: Record<Field, Box> = {
  stage: [1515, 8, 1640, 64],
  level: [680, 1768, 800, 1820],
  xp: [915, 1768, 1035, 1820],
  gold: [1990, 1765, 2125, 1828],
  ...(Object.fromEntries(CARD_LEFT.map((x, i) => [`shop${i + 1}`, [x + 4, 2088, x + 300, 2142]])) as Record<
    "shop1" | "shop2" | "shop3" | "shop4" | "shop5", Box
  >),
};
const SHOP = ["shop1", "shop2", "shop3", "shop4", "shop5"] as const;

function place([x0, y0, x1, y1]: Box, client: Size): Rect {
  const k = client.height / 2160;
  const left = Math.trunc(client.width / 2 + (x0 - 1920) * k);
  const top = Math.trunc(y0 * k);
  return {
    left,
    top,
    width: Math.trunc(client.width / 2 + (x1 - 1920) * k) - left,
    height: Math.trunc(y1 * k) - top,
  };
}

/** The parts of the client area to look at: the round at the top, and the bar at the bottom. Nothing else is captured. */
export function hudAreas(client: Size): { top: Rect; bottom: Rect } {
  const bottom: Box = [BOXES.level[0], BOXES.gold[1], BOXES.shop5[2], BOXES.shop5[3]];
  return { top: place(BOXES.stage, client), bottom: place(bottom, client) };
}

/** A field's pixels, cropped to its text; null if there is none. */
function field(name: Field, client: Size, area: Rect, pixels: Pixels): Pixels | null {
  const box = place(BOXES[name], client);
  const part = crop(pixels, box.left - area.left, box.top - area.top, box.width, box.height);
  return toText(name === "gold" ? afterCoin(part) : part);
}

/** The golden coin left of the gold moves with the number of digits: start right of it. */
function afterCoin(p: Pixels): Pixels {
  let last = -1;
  for (let x = 0; x < p.width; x++) {
    let golden = 0;
    for (let y = 0; y < p.height; y++) {
      const i = (y * p.width + x) * 4;
      const [b, g, r] = [p.data[i]!, p.data[i + 1]!, p.data[i + 2]!];
      if (Math.max(r, g, b) - Math.min(r, g, b) > 70 && (r + g + b) / 3 > 90) golden++;
    }
    if (golden >= 5) last = x;
  }
  return last < 0 ? p : crop(p, last + 3, 0, p.width - last - 3, p.height);
}

const MARGIN = 6;

/** HUD text is light on a dark panel. Loose boxes are read wrong, so crop to the light pixels. */
function toText(p: Pixels): Pixels | null {
  const cols = new Uint16Array(p.width);
  const rows = new Uint16Array(p.height);
  for (let y = 0; y < p.height; y++) {
    for (let x = 0; x < p.width; x++) {
      if (!isBright(p, x, y)) continue;
      cols[x]!++;
      rows[y]!++;
    }
  }
  const lit = (counts: Uint16Array) => [counts.findIndex((n) => n >= 2), counts.findLastIndex((n) => n >= 2)] as const;
  const [x0, x1] = lit(cols);
  const [y0, y1] = lit(rows);
  if (x0 < 0 || y0 < 0) return null;
  const left = Math.max(0, x0 - MARGIN);
  const top = Math.max(0, y0 - MARGIN);
  return crop(p, left, top, Math.min(p.width, x1 + MARGIN + 1) - left, Math.min(p.height, y1 + MARGIN + 1) - top);
}

const MIN_SCORE = 0.5;

/**
 * Reads the HUD from the two captured areas. Null when the bottom bar is not
 * there (carousel, augment choice, a unit being dragged, loading): the shop is
 * then unknown, which is not the same as empty.
 */
export async function readHud(
  client: Size, pixels: { top: Pixels; bottom: Pixels }, reader: Reader, vocabulary: Vocabulary,
): Promise<HudReading | null> {
  const areas = hudAreas(client);
  const read = async (names: readonly Field[]) => {
    const parts = names.map((n) =>
      n === "stage" ? field(n, client, areas.top, pixels.top) : field(n, client, areas.bottom, pixels.bottom));
    const texts = await reader.read(parts);
    return Object.fromEntries(names.map((n, i) => [n, texts[i]!.score >= MIN_SCORE ? texts[i]!.text : ""])) as Record<Field, string>;
  };
  // The level tells whether the bar is there at all; most of the game it is not worth reading on.
  const bar = await read(["level", "gold"]);
  const level = parseLevel(bar.level);
  const gold = /^\d{1,3}$/.exec(bar.gold.replace(/\D/g, ""))?.[0];
  if (level === null || gold === undefined) return null;
  const rest = await read(["stage", "xp", ...SHOP]);
  return {
    stage: /^\d-\d$/.exec(rest.stage.replaceAll(" ", ""))?.[0] ?? null,
    level,
    xp: parseXp(rest.xp, vocabulary.xpToNextLevel[String(level)]),
    gold: Number(gold),
    shop: SHOP.map((n) => parseSlot(rest[n], vocabulary.units)),
  };
}

/** "7级" -> 7. Anything else is not the HUD. */
export function parseLevel(text: string): number | null {
  const level = Number(/^(\d{1,2})[级級]/.exec(text.trim())?.[1]);
  return level >= 1 && level <= 11 ? level : null;
}

/** "6168" at level 8 -> 6 of 68: the thin slash reads as a 1, but the level fixes what follows it. */
export function parseXp(text: string, need: number | undefined): HudReading["xp"] {
  if (need === undefined) return null;
  const have = Number(new RegExp(`^(\\d{1,2})[/1]${need}$`).exec(text.replaceAll(" ", "").replaceAll("|", "1"))?.[1]);
  return have < need ? { have, need } : null;
}

export function parseSlot(text: string, units: ReadonlyMap<string, string>): ShopSlot {
  // The nameplates of expensive units sparkle, which reads as punctuation after the name.
  const name = text.replace(/[\p{P}\p{S}\s_]+$/u, "");
  if (!name) return { kind: "empty" };
  const [best, next] = [...units]
    .map(([candidate, id]) => ({ id, distance: editDistance(name, candidate), length: candidate.length }))
    .sort((a, b) => a.distance - b.distance);
  // Any one character is one edit away from a one-character name, so that has to match exactly.
  // Two names equally close (迦娜, 娑娜) could be either.
  const known = best && best.distance <= Math.floor(best.length / 2) && best.distance !== next?.distance;
  return known ? { kind: "unit", unitId: best.id } : { kind: "other" };
}

function editDistance(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let diagonal = row[0]!;
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const above = row[j]!;
      row[j] = Math.min(above + 1, row[j - 1]! + 1, diagonal + (a[i - 1] === b[j - 1] ? 0 : 1));
      diagonal = above;
    }
  }
  return row[b.length]!;
}

// A recorded game (data/games, local only) as the app would have seen it: the
// game-file events and, where the screenshots were read (hud.json), what was on
// the screen. For the tools that play recordings through the whole pipeline.

import { fromGameFiles, type ShopSlot, type StateEvent } from "@tft-master/core";
import type { GameDatabase } from "@tft-master/data";
import { loadRecording } from "@tft-master/gamefiles";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

interface HudReading { gold: string | null; level: string | null; xp: string | null; shop: (string | null)[] }

/** What was on the screen, by local time (UTC+8, as recorded). */
function screenEvents(dir: string, day: string, db: GameDatabase): StateEvent[] {
  const file = join(dir, "hud.json");
  if (!existsSync(file)) return [];
  const ids = new Map(db.units.filter((u) => u.inShop).map((u) => [u.name, u.id]));
  return Object.entries(JSON.parse(readFileSync(file, "utf8")) as Record<string, HudReading>).flatMap(([time, hud]) => {
    if (!hud.level || hud.gold === null) return [];
    const [have, need] = hud.xp?.split("/").map(Number) ?? [];
    const shop = hud.shop.map((name): ShopSlot => {
      const unitId = name && ids.get(name);
      return unitId ? { kind: "unit", unitId } : { kind: "empty" };
    });
    return [{
      type: "screen", at: Date.parse(`${day}T${time.slice(0, 2)}:${time.slice(2, 4)}:${time.slice(4, 6)}+08:00`),
      gold: Number(hud.gold), level: Number(hud.level), xp: have !== undefined && need ? { have, need } : null, shop, stage: null,
    } satisfies StateEvent];
  });
}

export interface RecordedEvent {
  event: StateEvent;
  /** The TFTEoGStats.json text behind a game-file board event. */
  raw?: string;
}

/** `dir` is named after its day, e.g. `2026-12-06-game10`. */
export function recordedEvents(dir: string, name: string, db: GameDatabase): { selfPuuid: string; events: RecordedEvent[] } {
  const recording = loadRecording(dir);
  const events: RecordedEvent[] = [
    ...recording.events.flatMap((e) => fromGameFiles(e).map((event) => ({
      event, raw: e.kind === "board" ? readFileSync(join(dir, "snapshots", e.file), "utf8") : undefined,
    }))),
    ...screenEvents(dir, name.slice(0, 10), db).map((event) => ({ event })),
  ].sort((a, b) => a.event.at - b.event.at);
  return { selfPuuid: recording.selfPuuid, events };
}

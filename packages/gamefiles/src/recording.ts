import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { GameFileFormatError, isPlaceholder, ownSnapshot, parseEogStats, type OwnSnapshot } from "./eog.ts";
import { logOpenedLocal, parseLog, utcOffsetMinutes, type LogEvent } from "./log.ts";
import { identifySelf } from "./self.ts";

export type TimelineEvent =
  | LogEvent
  | { kind: "board"; at: number; snapshot: OwnSnapshot; file: string };

export interface Recording {
  utcOffsetMinutes: number;
  /** The local player's PUUID (identifies them in raw snapshots; stays on this machine). */
  selfPuuid: string;
  events: TimelineEvent[];
}

export function loadRecording(dir: string, opts?: { selfPuuid?: string }): Recording {
  const read = (path: string) => readFileSync(join(dir, path), "utf8");
  const logText = read("final/TFT.log");
  const offset = utcOffsetMinutes(logText);
  const opened = logOpenedLocal(logText);
  if (offset === null || !opened) throw new GameFileFormatError("cannot determine recording UTC offset");

  const { year, month, day, hour, minute, second } = opened;
  const localOpen = Date.UTC(year, month - 1, day, hour, minute, second);
  const snapshots = readdirSync(join(dir, "snapshots"))
    .filter((file) => /^\d{6}_TFTEoGStats\.json$/.test(file))
    .map((file) => {
      const at = Date.UTC(year, month - 1, day, +file.slice(0, 2), +file.slice(2, 4), +file.slice(4, 6));
      // File names keep whole seconds while log lines have milliseconds. The client
      // writes the snapshot just after the line that ends the planning phase, often in the same
      // second, so date it at the end of its second to keep it after that line.
      return { file, at: at + 999 + (at < localOpen ? 86_400_000 : 0) - offset * 60_000 };
    })
    .sort((a, b) => a.at - b.at);

  let self = opts?.selfPuuid;
  if (self === undefined) {
    let text: string;
    try {
      text = read("final/TFTEoGStats.json");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      const last = snapshots.at(-1);
      if (!last) throw new GameFileFormatError("recording has no end-of-game stats or snapshots");
      text = read(`snapshots/${last.file}`);
    }
    self = identifySelf(parseEogStats(text), logText);
  }

  const events: TimelineEvent[] = parseLog(logText);
  for (const { file, at } of snapshots) {
    const stats = parseEogStats(read(`snapshots/${file}`));
    if (isPlaceholder(stats)) continue;
    events.push({ kind: "board", at, file, snapshot: ownSnapshot(stats, self) });
  }
  events.sort((a, b) => a.at - b.at);
  return { utcOffsetMinutes: offset, selfPuuid: self, events };
}

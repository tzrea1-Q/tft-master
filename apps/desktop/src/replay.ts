// Feeds a recorded game (packages/gamefiles recording directory) into a session
// at a chosen speed, as if the game were writing its files live.

import { fromGameFiles } from "@tft-master/core";
import { loadRecording, replay } from "@tft-master/gamefiles";
import type { Session } from "./session.ts";

export interface ReplayDriverOptions {
  speed: number;
  signal?: AbortSignal;
  /** Called after each recorded event has been applied. */
  onEvent?: (kind: string) => void;
}

export async function replayInto(session: Session, dir: string, opts: ReplayDriverOptions): Promise<void> {
  const recording = loadRecording(dir);
  const replayOpts = opts.signal ? { speed: opts.speed, signal: opts.signal } : { speed: opts.speed };
  for await (const event of replay(recording, replayOpts)) {
    for (const e of fromGameFiles(event)) session.apply(e);
    opts.onEvent?.(event.kind);
  }
}

/** Reads `--replay <dir>`, `--speed <n>`, `--lan` and `--port <n>` from argv. */
export function parseArgs(argv: readonly string[]): {
  replay: string | null;
  speed: number;
  lan: boolean;
  port: number;
} {
  const value = (flag: string) => {
    const i = argv.indexOf(flag);
    return i >= 0 ? (argv[i + 1] ?? null) : null;
  };
  const speed = Number(value("--speed") ?? 1);
  const port = Number(value("--port") ?? 0);
  return {
    replay: value("--replay"),
    speed: speed > 0 ? speed : 1,
    lan: argv.includes("--lan"),
    port: Number.isInteger(port) && port >= 0 && port < 65536 ? port : 0,
  };
}

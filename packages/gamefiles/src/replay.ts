import { setTimeout } from "node:timers/promises";
import type { Recording, TimelineEvent } from "./recording.ts";

export interface ReplayOptions {
  speed?: number;
  signal?: AbortSignal;
  sleep?: (ms: number) => Promise<void>;
}

export async function* replay(
  rec: Pick<Recording, "events">,
  { speed = 1, signal, sleep }: ReplayOptions = {},
): AsyncGenerator<TimelineEvent> {
  if (!(speed > 0)) throw new RangeError("replay speed must be positive");
  let previous: TimelineEvent | undefined;
  for (const event of rec.events) {
    if (signal?.aborted) return;
    if (previous && speed !== Infinity) {
      const ms = (event.at - previous.at) / speed;
      if (sleep && signal) {
        let onAbort: () => void;
        const aborted = new Promise<void>((resolve) => {
          onAbort = () => resolve();
          signal.addEventListener("abort", onAbort, { once: true });
        });
        try {
          await Promise.race([aborted, sleep(ms)]);
        } finally {
          signal.removeEventListener("abort", onAbort!);
        }
      } else if (sleep) {
        await sleep(ms);
      } else {
        try {
          await setTimeout(ms, undefined, { signal });
        } catch (error) {
          if (!signal?.aborted) throw error;
        }
      }
      if (signal?.aborted) return;
    }
    previous = event;
    yield event;
  }
}

// A simulated client writes game 2 into a log directory the way the real one
// does (log lines appended over time, the snapshot rewritten each planning
// phase); the live source must give the session the same rounds and boards as
// replaying the recording.

import { fromGameFiles } from "@tft-master/core";
import { EOG_FILE, LiveGameFiles, LOG_FILE, loadRecording, lineTime } from "@tft-master/gamefiles";
import { appendFileSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { replayInto } from "./replay.ts";
import { Session } from "./session.ts";

const game2 = fileURLToPath(new URL("../../../packages/gamefiles/fixtures/game2", import.meta.url));

/** Round label and board at every game-file board the session took in. */
function boardsByRound(session: Session): string[] {
  const out: string[] = [];
  session.onEvent((e) => {
    if (e.type !== "fileBoard") return;
    const label = session.record().view.round?.label ?? "-";
    out.push(`${label} ${e.board.map((p) => `${p.unitId}${p.star}`).sort().join(",")}`);
  });
  return out;
}

describe("live game files", () => {
  it("give the same rounds and boards as the replay of game 2", async () => {
    const replayed = new Session({ now: () => 0 });
    const expected = boardsByRound(replayed);
    await replayInto(replayed, game2, { speed: Infinity });

    const dir = mkdtempSync(join(tmpdir(), "tftm-client-"));
    try {
      const logLines = readFileSync(join(game2, "final/TFT.log"), "utf8").split("\n");
      const [header, ...rest] = logLines;
      const snapshots = loadRecording(game2).events.flatMap((e) => (e.kind === "board" ? [e] : []));
      type Step = { at: number; write: () => void };
      const steps: Step[] = [
        ...rest.flatMap((line) => {
          const at = lineTime(line);
          return at === null ? [] : [{ at, write: () => appendFileSync(join(dir, LOG_FILE), `${line}\n`) }];
        }),
        ...snapshots.map((s) => ({
          at: s.at,
          write: () => {
            const path = join(dir, EOG_FILE);
            writeFileSync(path, readFileSync(join(game2, "snapshots", s.file)));
            utimesSync(path, s.at / 1000, s.at / 1000);
          },
        })),
      ].sort((a, b) => a.at - b.at);

      // The client opens the log, then the game is played; the app polls every 500 ms.
      writeFileSync(join(dir, LOG_FILE), `${header}\n`);
      const live = new Session({ now: () => 0 });
      const got = boardsByRound(live);
      let now = 0;
      const source = new LiveGameFiles({
        dir,
        now: () => now,
        onEvent: (e) => {
          for (const s of fromGameFiles(e)) live.apply(s);
        },
        onError: (e) => {
          throw e;
        },
      });
      let nextPoll = steps[0]!.at;
      for (const step of steps) {
        while (nextPoll < step.at) {
          now = nextPoll;
          source.poll();
          nextPoll += 500;
        }
        step.write();
      }
      for (let i = 0; i < 10; i++) {
        now = nextPoll + i * 500;
        source.poll();
      }

      // Two differences are expected and harmless: the replay also applies a
      // snapshot written before the game's first log line (no round, empty board),
      // which the live source treats as left over from an earlier game; and when
      // the client rewrites the snapshot while an earlier write is still waiting
      // for its phase line (the two end-of-game writes, 2 s apart, identical),
      // only the latest is applied.
      const collapse = (xs: string[]) => xs.filter((x, i) => x !== xs[i - 1]);
      expect(expected[0]).toBe("- ");
      expect(collapse(got)).toEqual(collapse(expected.slice(1)));
      expect(got.length).toBeGreaterThanOrEqual(collapse(expected.slice(1)).length);
      expect(live.record().view.round?.label).toBe("6-5");
      expect(source.selfPuuid).toBe("anonymized-local-player-puuid");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

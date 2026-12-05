import type { EogStats } from "./eog.ts";
import { selfPuuidHints } from "./log.ts";

export class SelfNotFoundError extends Error {
  override name = "SelfNotFoundError";
}

/**
 * Finds the local player's PUUID among the EoG players using TFT.log.
 *
 * 1. The client queries its own wallet/inventory with `?puuid=<self>`; if exactly
 *    one EoG player appears there, that is the local player.
 * 2. Otherwise fall back to how often each player's PUUID occurs in the log: the
 *    local player's appears hundreds of times, everyone else's a handful. Accept
 *    only a clear winner (at least 5× the runner-up).
 *
 * Throws SelfNotFoundError when neither rule decides; the UI then asks the user.
 */
export function identifySelf(stats: EogStats, logText: string): string {
  const puuids = stats.players.map((p) => p.puuid);
  const hinted = [...selfPuuidHints(logText).keys()].filter((id) => puuids.includes(id));
  if (hinted.length === 1) return hinted[0]!;

  const counts = puuids
    .map((id) => ({ id, n: logText.split(id).length - 1 }))
    .sort((a, b) => b.n - a.n);
  const [first, second] = counts;
  if (first && first.n > 0 && first.n >= 5 * (second?.n ?? 0)) return first.id;

  throw new SelfNotFoundError("cannot tell which player is local from TFT.log");
}

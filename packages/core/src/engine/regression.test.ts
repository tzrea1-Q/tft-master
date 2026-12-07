// S4 acceptance (local only): on the 10 regression situations of issue 07, the
// engine reproduces the "引擎输出" section of each context pack, which was
// produced by .scratch/tft-agent/prototypes/agent-advice-07/build_p07.py.
// The packs and the Tencent data stay on the developer's machine, so this is
// skipped in CI. build_p07.py iterated Python sets, so the order of tied traits,
// of "已有/缺" units and of the role list is arbitrary there: compared as sets.

import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { normalize, parseLineups, parseTencentJs } from "@tft-master/data";
import { loadRecording } from "@tft-master/gamefiles";
import { describe, expect, it } from "vitest";
import { countTraits, matchLineups } from "./index.ts";

const root = (p: string) => fileURLToPath(new URL(`../../../../${p}`, import.meta.url));
const packs = root(".scratch/tft-agent/prototypes/agent-advice-07/packs");
const cache = root("data/cache/gtimg-2026-12-04");
const game2 = root("packages/gamefiles/fixtures/game2");

// Situation id -> local time of the moment (from build_p07.py).
const SITUATIONS: [string, string][] = [
  ["01", "110523"],
  ["02", "110655"],
  ["03", "110844"],
  ["04", "111313"],
  ["05", "111525"],
  ["06", "111750"],
  ["07", "111945"],
  ["08", "112125"],
  ["09", "112549"],
  ["10", "112709"],
];

function engineSection(id: string): string[] {
  const text = readFileSync(`${packs}/situation-${id}.md`, "utf8");
  const start = text.indexOf("## 引擎输出");
  const end = text.indexOf("\n## ", start + 1);
  return text
    .slice(start, end < 0 ? undefined : end)
    .split("\n")
    .filter((l) => l.startsWith("- ") || l.startsWith("场上弈子定位："));
}

const setOf = (s: string) => new Set(s === "无" || s === "" ? [] : s.split("、"));

describe.runIf(existsSync(packs) && existsSync(cache))("engine output matches the 07 context packs", () => {
  const load = () => {
    const read = (f: string) => parseTencentJs(readFileSync(`${cache}/${f}.js`, "utf8"));
    const db = normalize({
      chess: read("chess"),
      race: read("race"),
      job: read("job"),
      equip: read("equip"),
      hex: read("hex"),
    });
    const lineups = parseLineups(readFileSync(`${cache}/lineup_s19.json`, "utf8"), db);
    const boards = loadRecording(game2).events.flatMap((e) =>
      e.kind === "board" && e.snapshot.health >= 0 ? [e] : [],
    );
    return { db, lineups, boards };
  };

  it.each(SITUATIONS)("situation %s", (id, time) => {
    const { db, lineups, boards } = load();
    const board = boards.filter((b) => b.file.slice(0, 6) <= time).at(-1)!.snapshot.board;
    const unitIds = board.map((p) => p.unitId);
    const name = (u: string) => db.units.find((x) => x.id === u)?.name ?? u;
    const expected = engineSection(id);

    // Traits: same lines, ours sorted by count.
    const traits = countTraits(unitIds, db);
    const traitLines = traits.map(
      (t) => `- ${t.name} ${t.count}（档位 ${t.tiers.join("/")}，已激活 ${t.active || "无"}）`,
    );
    expect(traits.map((t) => t.count)).toEqual([...traits.map((t) => t.count)].sort((a, b) => b - a));
    expect([...traitLines].sort()).toEqual(expected.filter((l) => /（档位/.test(l)).sort());

    // Lineup matches: same order, ratio and lineup; have/missing as sets.
    const matchLines = expected.filter((l) => l.startsWith("- [攻略#"));
    const matches = matchLineups(unitIds, lineups, 3);
    expect(matches).toHaveLength(matchLines.length);
    matches.forEach((m, i) => {
      const parsed = /^- \[攻略#(\d+)\] (.*)：(\d+)%；已有 (.*)；缺 (.*)$/.exec(matchLines[i]!)!;
      expect([m.lineupId, m.name, `${Math.round(m.ratio * 100)}`]).toEqual(parsed.slice(1, 4));
      expect(new Set(m.have.map(name))).toEqual(setOf(parsed[4]!));
      expect(new Set(m.missing.map(name))).toEqual(setOf(parsed[5]!));
    });

    // Roles of the distinct units on the board.
    const roles = expected.find((l) => l.startsWith("场上弈子定位："))!.slice("场上弈子定位：".length);
    const ours = new Set(
      [...new Set(unitIds)].flatMap((u) => {
        const unit = db.units.find((x) => x.id === u);
        return unit ? [`${unit.name}=${unit.role}`] : [];
      }),
    );
    expect(ours).toEqual(new Set(roles.split("；")));
  });
});

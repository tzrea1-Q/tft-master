import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { SlotFact } from "@tft-master/core";
import { describe, expect, it } from "vitest";
import {
  renderTemplate,
  seasonConfig,
  shopOdds,
  templateIds,
  unlockCondition,
  type SeasonConfig,
} from "./season-config.ts";

const config = seasonConfig("2026.S19") as SeasonConfig;

function referencedSources(c: SeasonConfig): string[] {
  return [
    ...c.shopOdds.sources,
    ...Object.values(c.shopOdds.disputed ?? {}).map((d) => d.source),
    ...Object.values(c.poolCopies.byCost).flatMap((v) => v.sources),
    ...c.distinctUnits.sources,
    ...c.xpToNextLevel.sources,
    ...c.economy.sources,
    ...c.unlockables.sources,
    ...c.unlocks.sources,
    ...c.unlocks.units.flatMap((u) => u.corroboratedBy ?? []),
  ];
}

describe("S19 season config", () => {
  it("exists and is unknown for other seasons", () => {
    expect(config).not.toBeNull();
    expect(seasonConfig("2026.S99")).toBeNull();
  });

  it("has shop rules made of facts the engine knows, worded to fit a slot", () => {
    const facts: Record<SlotFact, true> = {
      enough: true, completesStar: true, pair: true, fielded: true, target: true, settled: true, candidate: true,
      staple: true, activatesTrait: true, shortOfUnits: true,
    };
    for (const r of config.strategy.shop.rules) {
      for (const f of r.all) expect(facts).toHaveProperty(f);
      expect([...r.word].length).toBeLessThanOrEqual(3);
    }
  });

  it("checks unlocks by the traits their conditions name", () => {
    for (const { unit, condition, check } of config.unlocks.units) {
      if (check && check.kind !== "gold") expect(templateIds(condition), unit).toEqual(check.traits);
    }
  });

  it("names a defined source for every value", () => {
    for (const id of referencedSources(config)) expect(config.sources).toHaveProperty(id);
  });

  it("has shop odds that sum to 100% for levels 1-11", () => {
    for (let level = 1; level <= 11; level++) {
      const row = config.shopOdds.byLevel[String(level)];
      expect(row, `level ${level}`).toHaveLength(5);
      expect(row!.reduce((a, b) => a + b, 0), `level ${level}`).toBe(100);
    }
    for (const d of Object.values(config.shopOdds.disputed ?? {})) {
      expect(d.alternative.reduce((a, b) => a + b, 0)).toBe(100);
    }
    expect(shopOdds(config, 8)).toEqual([0.15, 0.2, 0.32, 0.3, 0.03]);
    expect(shopOdds(config, 12)).toBeNull();
  });

  it("matches the official 19.1 numbers it cites", () => {
    expect(config.poolCopies.byCost["5"]).toMatchObject({ copies: 9, status: "official" });
    expect(config.xpToNextLevel.byLevel["7"]).toBe(60);
  });

  it("finds the unlock conditions of Zac, Vayne and Pyke", () => {
    for (const id of ["DA_Zac19", "DA_Vayne19", "DA_Pyke19"]) {
      expect(unlockCondition(config, id)?.level, id).toBe(7);
    }
    expect(new Set(config.unlocks.units.map((u) => u.unit)).size).toBe(32);
  });

  it("renders placeholders and leaves unknown ids", () => {
    const names = new Map([["DA_OceanSong19", "海之歌"]]);
    expect(renderTemplate("上场 5 个 {DA_OceanSong19} 或 {DA_X19}", (id) => names.get(id))).toBe(
      "上场 5 个 海之歌 或 {DA_X19}",
    );
  });
});

// Local only: the Tencent data is cached on the developer's machine, never committed.
const cache = fileURLToPath(new URL("../../../data/cache/gtimg-2026-12-04", import.meta.url));
describe.runIf(existsSync(cache))("S19 config against the real chess/race/job data", () => {
  const load = (f: string) => {
    const text = readFileSync(`${cache}/${f}.js`, "utf8");
    return JSON.parse(text.slice(text.indexOf("{"))) as { data: Record<string, string>[] };
  };
  // Lazy: describe bodies run during collection even when skipped.
  const unitIds = () =>
    new Set(load("chess").data.map((c) => c.hero_EN_name!.replace(/^DA_19_(\w+)$/, "DA_$119")));
  const traitIds = () => new Set([...load("race").data, ...load("job").data].map((t) => t.characterid!));

  it("refers only to existing units and traits", () => {
    const units = unitIds();
    const traits = traitIds();
    for (const u of config.unlocks.units) {
      expect(units.has(u.unit), u.unit).toBe(true);
      for (const id of templateIds(u.condition)) {
        expect(units.has(id) || traits.has(id), `${u.unit}: ${id}`).toBe(true);
      }
    }
  });

  it("counts the same distinct units per cost as chess.js", () => {
    const counts: Record<string, number> = {};
    for (const c of load("chess").data) counts[c.price!] = (counts[c.price!] ?? 0) + 1;
    for (const [cost, n] of Object.entries(config.distinctUnits.byCost)) expect(counts[cost], cost).toBe(n);
  });
});

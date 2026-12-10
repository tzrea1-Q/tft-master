import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { toGuide } from "./guide-json.ts";
import { parseGuide, parseLineups, type GameDatabase } from "./index.ts";

const unit = (n: number, cost: number) => ({ id: `DA_U${n}`, chessId: String(n), name: `弈子${n}`, cost, inShop: true });
const db = {
  version: { version: "1.0", season: "2099.S99", time: "" },
  units: [unit(1, 1), unit(2, 2), unit(3, 4), unit(4, 5)],
  traits: [{ id: "DA_Band", name: "乐队" }],
  items: [{ id: "DA_Rod", name: "大棒" }, { id: "DA_Tear", name: "眼泪" }],
  augments: [{ id: "DA_Solo", name: "独奏" }],
} as unknown as GameDatabase;

describe("toGuide", () => {
  it("writes a lineup that reads back the same", () => {
    const full = parseGuide({
      id: "9001", name: "全的", quality: "A", author: "我", updatedAt: "2026-12-10", season: "2026.S19", patch: "19.1b",
      sources: [{ kind: "image", title: "一图流" }], provenance: { board: { confidence: "extracted", source: 0 } },
      tempo: "fast8", units: [{ unit: "弈子3", items: ["大棒"], carry: true, at: [4, 7] }, { unit: "弈子1", star: 1, flex: true }],
      boards: { early: [{ unit: "弈子1", at: [1, 1] }, "弈子2"], middle: ["弈子4"] },
      codes: { late: "02abTFTSet19" }, gear: [{ unit: "弈子3", sets: [["大棒", "眼泪"]], emblems: ["大棒"] }],
      levels: [{ round: "4-1", level: 8 }], rollAt: 8, stopStar: 2, components: ["大棒"],
      augments: { recommended: ["独奏"], avoid: ["独奏"] }, needsAugment: ["独奏"],
      enter: { units: ["弈子1"], traits: ["乐队"], itemKinds: ["ap"], text: "有大棒" },
      exits: [{ when: { kind: "contested", rivals: 2 }, stabilize: true }],
      statistics: { top4: 0.6, games: 900 }, difficulty: "难", stats: "前四 60%",
      notes: { core: "靠主C", rolling: "8 级搜" },
    }, db);
    expect(parseGuide(JSON.parse(JSON.stringify(toGuide(full))), db)).toEqual(full);
    const bare = parseGuide({ id: "1", name: "空的", units: [{ unit: "弈子2" }] }, db);
    expect(toGuide(bare)).toEqual({ id: "1", name: "空的", tempo: "fast8", units: [{ unit: "DA_U2", star: 2 }], provenance: bare.provenance });
    expect(parseGuide(toGuide(bare), db)).toEqual(bare);
  });

  it("keeps an official lineup's quality out of its grade", () => {
    const raw = JSON.stringify({ lineup_list: [{ id: 5, quality: "S", detail: JSON.stringify({ line_name: "官方", hero_location: [{ chess_type: "hero", hero_id: "DA_U3", is_carry_hero: true }] }) }] });
    const [official] = parseLineups(raw, db);
    expect(official?.grade).toBeUndefined();
    expect(parseGuide(toGuide(official!), db)).toEqual(official);
  });

  // Every official lineup of the cached season, where there is one (local only).
  const cache = join(homedir(), ".cache", "tft-master", "data-cache");
  const latest = existsSync(join(cache, "latest.json")) ? JSON.parse(readFileSync(join(cache, "latest.json"), "utf8")) as { season: string; version: string } : null;
  const dir = latest && join(cache, latest.season, latest.version);
  it.runIf(dir && existsSync(join(dir, "lineup.json")))("writes every cached official lineup so it reads back the same (local only)", () => {
    const real = JSON.parse(readFileSync(join(dir!, "database.json"), "utf8")) as GameDatabase;
    const lineups = parseLineups(readFileSync(join(dir!, "lineup.json"), "utf8"), real).filter((l) => l.units.length);
    expect(lineups.length).toBeGreaterThan(10);
    for (const l of lineups) expect(parseGuide(JSON.parse(JSON.stringify(toGuide(l))), real)).toEqual(l);
  });
});

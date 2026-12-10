import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { DataFormatError, normalize, parseLineups, parseLineupsWithReport, parseTencentJs, type GameDatabase } from "./index.ts";

const db = {
  version: { version: "1", season: "2099.S99", time: "" },
  units: [{ id: "DA_CloudFox19", cost: 1 }],
  traits: [], items: [], augments: [],
} as unknown as GameDatabase;

it("normalizes lineup details and counts malformed entries", () => {
  const raw = JSON.stringify({
    lineup_list: [
      {
        id: 42,
        quality: 7,
        detail: JSON.stringify({
          line_name: "Cloud Garden 强化专属",
          hero_location: [
            { chess_type: "hero", hero_id: "DA_19_CloudFox", numStar: "3", equipment_id: "DA_Twig,,DA_Kite,", is_carry_hero: true, location: "4,7" },
            { chess_type: "object", hero_id: "DA_19_Pebble" },
            { chess_type: "hero", hero_id: "DA_SkyMoth19", numStar: "", is_carry_hero: 0, location: "5,1" },
            { chess_type: "hero", hero_id: "DA_DuneBee19" },
          ],
          hero_location_l6: [{ chess_type: "hero", hero_id: "DA_19_CloudFox" }, { chess_type: "object", hero_id: "x" }, null],
          hero_location_l8: "",
          hero_task_id_list: ["DA_19_CloudFox"],
          equipment_order: "DA_Wood,DA_Stone",
          playable_conditions: { equipids: ["DA_Twig"], heroids: ["DA_19_CloudFox"], buffids: ["DA_Aug1"] },
          needLevel_early: 4,
          needLevel_middle: "7",
          needLevel: 9,
          hexbuff: { recomm: "DA_Aug1,DA_Aug2", replace: "" },
          early_info: " Hold pairs early. ",
          d_time: "",
          enemy_info: "Weak to burst.",
        }),
        lineupauthor_data: { name: "Some Author" },
        update_time: "2099-01-01 00:00:00",
      },
      { id: 43, quality: "8", detail: JSON.stringify({ line_name: "Meadow", hero_location: [] }) },
      { detail: "{" },
      { detail: "null" },
    ],
  });

  const report = parseLineupsWithReport(raw, db);
  expect(report).toEqual({
    lineups: [
      {
        id: "42",
        name: "Cloud Garden 强化专属",
        quality: "7",
        author: "Some Author",
        updatedAt: "2099-01-01 00:00:00",
        sources: [{ kind: "official", title: "官方阵容推荐", author: "Some Author", publishedAt: "2099-01-01 00:00:00" }],
        provenance: {
          identity: { confidence: "official", source: 0 }, board: { confidence: "official", source: 0 }, tempo: { confidence: "inferred" },
          path: { confidence: "official", source: 0 }, opening: { confidence: "official", source: 0 },
          augments: { confidence: "official", source: 0 }, notes: { confidence: "official", source: 0 },
        },
        units: [
          { unitId: "DA_CloudFox19", star: 3, items: ["DA_Twig", "DA_Kite"], carry: true, at: { row: 4, col: 7 } },
          { unitId: "DA_SkyMoth19", star: 1, items: [], carry: false },
          { unitId: "DA_DuneBee19", star: 1, items: [], carry: false },
        ],
        boards: { early: ["DA_CloudFox19"], middle: [] },
        start: [], codes: {}, gear: [],
        augments: { recommended: ["DA_Aug1", "DA_Aug2"], alternatives: [] },
        tempo: "reroll5", enter: { items: ["DA_Twig"], units: ["DA_CloudFox19"], augments: ["DA_Aug1"], traits: [], itemKinds: [], augmentKinds: [] }, needsAugment: ["DA_Aug1"],
        components: ["DA_Wood", "DA_Stone"],
        notes: { early: "Hold pairs early.", matchups: "Weak to burst." },
      },
      {
        id: "43", quality: "8", name: "Meadow", author: "", updatedAt: "",
        sources: [{ kind: "official", title: "官方阵容推荐" }],
        provenance: { identity: { confidence: "official", source: 0 }, tempo: { confidence: "inferred" } },
        units: [], boards: { early: [], middle: [] }, start: [], codes: {}, gear: [],
        augments: { recommended: [], alternatives: [] }, notes: {},
        tempo: "fast8", enter: { items: [], units: [], augments: [], traits: [], itemKinds: [], augmentKinds: [] }, needsAugment: [], components: [],
      },
    ],
    skipped: 2,
  });
  expect(parseLineups(raw, db)).toEqual(report.lineups);
});

it("requires a lineup_list array", () => {
  expect(() => parseLineups("{}", db)).toThrow(DataFormatError);
});

const cache = fileURLToPath(new URL("../../../data/cache/gtimg-2026-12-04/", import.meta.url));

it.skipIf(!existsSync(cache))("parses the cached official recommendations", () => {
  const read = (name: string) => readFileSync(cache + name, "utf8");
  const js = (name: string) => parseTencentJs(read(`${name}.js`));
  const real = normalize({ chess: js("chess"), race: js("race"), job: js("job"), equip: js("equip"), hex: js("hex") });
  const { lineups, skipped } = parseLineupsWithReport(read("lineup_s19.json"), real);
  expect(lineups).toHaveLength(27);
  expect(skipped).toBe(0);
  expect(lineups.every((lineup) => lineup.units.length > 0)).toBe(true);
  expect(lineups.some((lineup) => lineup.units.some((unit) => unit.carry))).toBe(true);
  expect(lineups.find((lineup) => lineup.name.includes("花射薇恩"))?.units)
    .toContainEqual(expect.objectContaining({ unitId: "DA_Vayne19" }));
  const tempo = (name: string) => lineups.find((l) => l.name.includes(name))?.tempo;
  expect(["赌高能流行", "心之钢EZ", "花射德莱文", "花射薇恩", "爵士95"].map(tempo)).toEqual(["reroll5", "reroll6", "reroll7", "fast8", "fast9"]);
  // Seven are named for an augment.
  expect(lineups.filter((l) => l.needsAugment.length)).toHaveLength(lineups.filter((l) => l.name.includes("强化专属")).length);
});

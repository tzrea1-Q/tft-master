import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { DataFormatError, parseLineups, parseLineupsWithReport } from "./index.ts";

it("normalizes lineup details and counts malformed entries", () => {
  const raw = JSON.stringify({
    lineup_list: [
      {
        id: 42,
        quality: 7,
        detail: JSON.stringify({
          line_name: "Cloud Garden",
          hero_location: [
            { chess_type: "hero", hero_id: "DA_19_CloudFox", numStar: "3", equipment_id: "DA_Twig,,DA_Kite,", is_carry_hero: true },
            { chess_type: "object", hero_id: "DA_19_Pebble" },
            { chess_type: "hero", hero_id: "DA_SkyMoth19", numStar: "", is_carry_hero: 0 },
            { chess_type: "hero", hero_id: "DA_DuneBee19" },
          ],
          hero_location_l6: [{ chess_type: "hero", hero_id: "DA_19_CloudFox" }, { chess_type: "object", hero_id: "x" }, null],
          hero_location_l8: "",
          hero_task_id_list: ["DA_19_CloudFox"],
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

  const report = parseLineupsWithReport(raw);
  expect(report).toEqual({
    lineups: [
      {
        id: "42",
        name: "Cloud Garden",
        quality: "7",
        author: "Some Author",
        updatedAt: "2099-01-01 00:00:00",
        units: [
          { unitId: "DA_CloudFox19", star: 3, items: ["DA_Twig", "DA_Kite"], carry: true },
          { unitId: "DA_SkyMoth19", star: 1, items: [], carry: false },
          { unitId: "DA_DuneBee19", star: 1, items: [], carry: false },
        ],
        boards: { early: ["DA_CloudFox19"], middle: [] },
        unlockUnitIds: ["DA_CloudFox19"],
        levels: { early: "4", middle: "7", final: "9" },
        augments: { recommended: ["DA_Aug1", "DA_Aug2"], alternatives: [] },
        notes: { early: "Hold pairs early.", matchups: "Weak to burst." },
      },
      {
        id: "43", quality: "8", name: "Meadow", author: "", updatedAt: "", units: [], boards: { early: [], middle: [] }, unlockUnitIds: [], levels: {},
        augments: { recommended: [], alternatives: [] }, notes: {},
      },
    ],
    skipped: 2,
  });
  expect(parseLineups(raw)).toEqual(report.lineups);
});

it("requires a lineup_list array", () => {
  expect(() => parseLineups("{}")).toThrow(DataFormatError);
});

const path = fileURLToPath(new URL("../../../data/cache/gtimg-2026-12-04/lineup_s19.json", import.meta.url));

it.skipIf(!existsSync(path))("parses the cached official recommendations", () => {
  const { lineups, skipped } = parseLineupsWithReport(readFileSync(path, "utf8"));
  expect(lineups).toHaveLength(27);
  expect(skipped).toBe(0);
  expect(lineups.every((lineup) => lineup.units.length > 0)).toBe(true);
  expect(lineups.some((lineup) => lineup.units.some((unit) => unit.carry))).toBe(true);
  expect(lineups.find((lineup) => lineup.name.includes("花射薇恩"))?.units)
    .toContainEqual(expect.objectContaining({ unitId: "DA_Vayne19" }));
});

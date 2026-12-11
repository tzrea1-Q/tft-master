import { expect, it } from "vitest";
import { parseOutline } from "./outline.ts";

it("takes each lineup once, with the pictures there are", () => {
  const said = JSON.stringify({ lineups: [{ name: " 甲 ", pictures: [1, 2, 2, 9, 0, "3"] }, { name: "甲", pictures: [3] }, { name: "乙" }, { pictures: [1] }, null] });
  expect(parseOutline(`\`\`\`json\n${said}\n\`\`\``, 3)).toEqual([{ name: "甲", pictures: [0, 1, 2] }, { name: "乙", pictures: [] }]);
  expect(parseOutline("没有", 3)).toBeNull();
  expect(parseOutline("{}", 3)).toBeNull();
});

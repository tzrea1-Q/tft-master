import type { GameDatabase, Library } from "@tft-master/data";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { LibraryManager } from "./libraries.ts";

const db = {
  version: { version: "1.0", season: "2099.S99", time: "" },
  units: [{ id: "DA_U1", name: "弈子1", cost: 4, inShop: true }],
  traits: [], items: [], augments: [],
} as unknown as GameDatabase;
const lineupsRaw = JSON.stringify({ lineup_list: [
  { id: "1", detail: JSON.stringify({ line_name: "官方1", hero_location: [{ chess_type: "hero", hero_id: "DA_U1", is_carry_hero: true }] }) },
] });

let dir: string;
let loads: { active: Library; all: readonly Library[] }[];
let manager: LibraryManager;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "tftm-libraries-"));
  loads = [];
  manager = new LibraryManager({
    dir: join(dir, "libraries"), guidesDir: join(dir, "guides"), statePath: join(dir, "library.json"),
    onLoad: (active, all) => loads.push({ active, all }),
  });
  await manager.setData(db, lineupsRaw);
});
afterEach(() => rm(dir, { recursive: true, force: true }));

const last = () => loads.at(-1)!;

it("makes a library, fills it from the built-in one and uses it once it has a lineup", async () => {
  expect(last().active.id).toBe("builtin");
  await manager.handle({ type: "library", action: "create", name: "冲分" });
  const id = last().all[1]!.id;
  // Chosen, but empty: the built-in one is used meanwhile, and the page is told why.
  expect(last().active).toMatchObject({ id: "builtin", problems: ["选的库「冲分」里没有能用的阵容"] });
  expect(JSON.parse(await readFile(join(dir, "library.json"), "utf8"))).toEqual({ active: id });
  await manager.handle({ type: "library", action: "add", id, lineupId: "1", mode: "ref" });
  expect(last().active).toMatchObject({ id, name: "冲分", problems: [] });
  expect(last().active.lineups[0]?.origin).toEqual({ library: "builtin", id: "1", mode: "ref" });
  await manager.handle({ type: "library", action: "copy", id, lineupId: "1" });
  expect(last().active.lineups[0]?.origin).toMatchObject({ mode: "copy" });
  await manager.handle({ type: "library", action: "activate", id: "builtin" });
  expect(last().active.id).toBe("builtin");
});

it("says what went wrong with a change, until the next one", async () => {
  await manager.handle({ type: "library", action: "add", id: "nope", lineupId: "1", mode: "ref" });
  expect(last().active.problems).toEqual(["没有这个库：nope"]);
  await manager.reload();
  expect(last().active.problems).toEqual([]);
});

it("forgets a library put aside", async () => {
  await manager.handle({ type: "library", action: "create", name: "冲分" });
  const id = last().all[1]!.id;
  await manager.handle({ type: "library", action: "remove", id });
  expect(last().all.map((l) => l.id)).toEqual(["builtin"]);
  expect(JSON.parse(await readFile(join(dir, "library.json"), "utf8"))).toEqual({ active: null });
});

it("puts in an imported guide the user has checked, and the next import of it in its place (S36)", async () => {
  await manager.handle({ type: "library", action: "create", name: "冲分" });
  const id = last().all[1]!.id;
  const guide = {
    id: "7000000001", name: "导入的", units: [{ unit: "弈子1", carry: true }],
    sources: [{ kind: "image", title: "图.png", files: ["sources/ab12.png", "../../etc/passwd"] }],
  };
  await manager.handle({ type: "library", action: "put", id, guide });
  await manager.handle({ type: "library", action: "put", id, guide: { ...guide, name: "改过的" } });
  const [put] = last().active.lineups;
  expect(last().active.lineups).toHaveLength(1);
  expect(put).toMatchObject({
    name: "改过的", sources: [{ kind: "image", title: "图.png", files: ["sources/ab12.png"] }],
    provenance: { board: { confidence: "confirmed", source: 0 }, tempo: { confidence: "inferred" } },
  });
  await manager.handle({ type: "library", action: "put", id, guide: { id: "x" } });
  expect(last().active.problems[0]).toBe("id 要是数字");
});

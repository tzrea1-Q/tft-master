import type { GameDatabase, Library } from "@tft-master/data";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { LibraryManager } from "./libraries.ts";

const db = {
  version: { version: "1.0", season: "2099.S99", time: "" },
  units: [{ id: "DA_U1", name: "弈子1", cost: 4, inShop: true }],
  traits: [], items: [], augments: [{ id: "DA_Solo", name: "独奏" }],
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

it("edits a lineup by its guide JSON, makes new ones and duplicates, and says how each went (S41)", async () => {
  await manager.handle({ type: "library", action: "create", name: "冲分" });
  const id = last().all[1]!.id;
  await manager.handle({ type: "library", action: "add", id, lineupId: "1", mode: "ref" });
  const guide = manager.guideOf(id, "1")!;
  expect(guide).toMatchObject({ id: "1", name: "官方1", units: [{ unit: "DA_U1", carry: true }] });
  // Saved as it was given, a reference becomes a copy.
  expect(await manager.handle({ type: "library", action: "put", id, guide: { ...guide, name: "我改的" } })).toEqual({ error: null, lineupId: "1" });
  expect(last().active.lineups[0]).toMatchObject({ name: "我改的", origin: { mode: "copy" } });
  // What the engine and the match page go by follows: a place, an item, an augment.
  await manager.handle({ type: "library", action: "put", id, guide: { ...guide, name: "我改的", units: [{ unit: "DA_U1", carry: true, at: [4, 2] }], augments: { avoid: ["独奏"] } } });
  expect(last().active.lineups[0]).toMatchObject({ units: [{ unitId: "DA_U1", at: { row: 4, col: 2 } }], augments: { avoid: ["DA_Solo"] } });
  const made = await manager.handle({ type: "library", action: "put", id, guide: { name: "新的", units: [{ unit: "弈子1" }] } });
  expect(made.error).toBeNull();
  expect(made.lineupId).not.toBe("1");
  const twin = await manager.handle({ type: "library", action: "duplicate", id, lineupId: "1" });
  expect(last().active.lineups.map((l) => [l.id === twin.lineupId, l.name])).toEqual([[false, "我改的"], [false, "新的"], [true, "我改的（副本）"]]);
  expect(await manager.handle({ type: "library", action: "put", id, guide: { name: "", units: [] } })).toMatchObject({ error: expect.stringMatching(/./) as unknown });
  expect(manager.guideOf(id, "404")).toBeNull();
});

it("saves a library to a file and reads one back as a new library", async () => {
  const saved: string[] = [];
  const files = new LibraryManager({
    dir: join(dir, "libraries"), guidesDir: join(dir, "guides"), statePath: join(dir, "library.json"),
    onLoad: (active, all) => loads.push({ active, all }),
    saveFile: async (name, text) => { saved.push(name, text); return true; },
    openFile: async () => saved[1] ?? null,
  });
  await files.setData(db, lineupsRaw);
  await files.handle({ type: "library", action: "export", id: "builtin" });
  expect(saved[0]).toBe("自带攻略库.json");
  expect(await files.handle({ type: "library", action: "importFile" })).toEqual({ error: null, lineupId: null });
  expect(last().active).toMatchObject({ name: "自带攻略库", kind: "custom", lineups: [{ id: "1", origin: { mode: "copy" } }] });
});

import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
import { DataFormatError, DataUnavailableError, itemById, loadCachedDatabase, normalize, parseTencentJs, syncDatabase, unitById } from "./index.ts";

const header = { version: "99.1", season: "2099.S19", modeId: "1", time: "test" };
const file = (data: unknown, version = header.version) =>
  `let sample = ${JSON.stringify({ ...header, version, data })};`;

const trait = (id: string) =>
  ({ characterid: id, traitId: "99", name: id, introduce: "Test trait", level: { 5: " Five", 2: "Two" } });
const item = (id: string, formula = "") =>
  ({ englishName: id, equipId: id, name: id, type: "2", effect: "Test effect", formula,
    imagePath: `https://game.gtimg.cn/images/lol/act/img/tft/equip/${id.toLowerCase()}.png` });

const chess = file([{
  hero_EN_name: "DA_19_TestSprite", chessId: "78", displayName: "Test Sprite", price: "2",
  raceIds: "DA_TestOrigin", jobIds: "DA_TestClass", chessRole: "test",
  life: "100", armor: "10", spellBlock: "15", attack: "20", attackSpeed: "0.7", attackRange: "3",
  magic: "40", startMagic: "10", skillName: "Test skill", skillIntroduce: "Test description",
  name: "da_19_testsprite.png",
}]);
const race = file([trait("DA_TestOrigin")]);
const job = file([trait("DA_TestClass")]);
const equip = file([item("DA_Component_TestShard"), item("DA_TestCrown", "DA_Component_TestShard,DA_Component_TestShard")]);
const hex = file({ fake: { augments: "DA_TestAugment", name: "Test augment", type: "3", description: "Test description" } });

const raw = () => ({
  chess: parseTencentJs(chess), race: parseTencentJs(race), job: parseTencentJs(job),
  equip: parseTencentJs(equip), hex: parseTencentJs(hex),
});

it("normalizes client ids, traits, recipes, and keyed augments", () => {
  const db = normalize(raw());
  expect(unitById(db, "DA_TestSprite19")).toMatchObject({
    cost: 2, inShop: true, traitIds: ["DA_TestOrigin", "DA_TestClass"], stats: { attackSpeed: 0.7 },
  });
  expect(db.traits.map(({ id, kind }) => [id, kind])).toEqual([["DA_TestOrigin", "origin"], ["DA_TestClass", "class"]]);
  expect(db.traits[0]?.levels.map(({ count }) => count)).toEqual([2, 5]);
  expect(itemById(db, "TFT_Item_TestCrown")?.recipe).toEqual(["DA_Component_TestShard", "DA_Component_TestShard"]);
  expect(db.augments[0]).toMatchObject({ id: "DA_TestAugment", tier: 3 });
});

it("rejects mismatched versions", () => {
  expect(() => normalize({ ...raw(), job: parseTencentJs(file([], "99.2")) })).toThrow(DataFormatError);
});

const lineups = JSON.stringify({ lineup_list: [{ id: "1", detail: '{"name":"Test\u0001lineup"}' }] });
const network = (lineupResponse = new Response(lineups)): typeof fetch => async (input) => {
  const path = String(input).split("/").at(-1);
  switch (path) {
    case "chess.js": return new Response(chess);
    case "race.js": return new Response(race);
    case "job.js": return new Response(job);
    case "equip.js": return new Response(equip);
    case "hex.js": return new Response(hex);
    case "lineup_detail_total.json": return lineupResponse;
    default: throw new Error("Unexpected URL");
  }
};
const offline: typeof fetch = async () => { throw new Error("Offline"); };

const dirs: string[] = [];
async function cacheDirectory(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "tft-data-"));
  dirs.push(dir);
  return dir;
}
afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

it("writes raw files and a latest pointer, then starts offline with the same database", async () => {
  const cacheDir = await cacheDirectory();
  const online = await syncDatabase({ cacheDir, fetch: network() });
  expect(online).toMatchObject({ source: "network", lineupsRaw: lineups, cachePath: join(cacheDir, header.season, header.version) });
  expect(JSON.parse(await readFile(join(cacheDir, "latest.json"), "utf8"))).toEqual({ season: header.season, version: header.version });
  expect(await readFile(join(online.cachePath, "chess.js"), "utf8")).toBe(chess);
  const cached = await syncDatabase({ cacheDir, fetch: offline });
  expect(cached).toEqual({ ...online, source: "cache" });
  expect(await loadCachedDatabase(cacheDir)).toEqual(cached);
});

it.each(["units", "items"] as const)("rebuilds a cached database written before %s carried images", async (kind) => {
  const cacheDir = await cacheDirectory();
  const online = await syncDatabase({ cacheDir, fetch: network() });
  const path = join(online.cachePath, "database.json");
  const old = JSON.parse(await readFile(path, "utf8")) as Record<typeof kind, Record<string, unknown>[]>;
  for (const entry of old[kind]) delete entry.image;
  await writeFile(path, JSON.stringify(old));
  const again = await syncDatabase({ cacheDir, fetch: network() });
  expect(unitById(again.db, "DA_TestSprite19")?.image).toBe("da_19_testsprite.png");
  expect(again.db.items[1]?.image).toBe("da_testcrown.png");
  expect(await loadCachedDatabase(cacheDir)).toEqual({ ...again, source: "cache" });
});

it("falls back to the previous database on malformed Tencent data", async () => {
  const cacheDir = await cacheDirectory();
  const online = await syncDatabase({ cacheDir, fetch: network() });
  const fetcher = network();
  const malformed: typeof fetch = async (input, init) =>
    String(input).endsWith("/job.js") ? new Response(file([], "99.2")) : fetcher(input, init);
  expect(await syncDatabase({ cacheDir, fetch: malformed })).toEqual({ ...online, source: "cache" });
});

it("reports both failures when offline without a cache", async () => {
  await expect(syncDatabase({ cacheDir: await cacheDirectory(), fetch: offline })).rejects.toThrow(DataUnavailableError);
});

it("succeeds if lineups fail and reuses cached lineups when available", async () => {
  const cacheDir = await cacheDirectory();
  const without = () => syncDatabase({ cacheDir, fetch: network(new Response("", { status: 503 })) });
  expect(await without()).toMatchObject({ source: "network", lineupsRaw: undefined });
  await syncDatabase({ cacheDir, fetch: network() });
  expect(await without()).toMatchObject({ source: "network", lineupsRaw: lineups });
});

const realCache = fileURLToPath(new URL("../../../data/cache/gtimg-2026-12-04", import.meta.url));
it.skipIf(!existsSync(realCache))("resolves every trait and recipe from the official cache", async () => {
  const lineups = await readFile(join(realCache, "lineup_s19.json"), "utf8");
  const files = ["chess.js", "race.js", "job.js", "equip.js", "hex.js"];
  const contents = new Map(await Promise.all(files.map(async (name) =>
    [name, await readFile(join(realCache, name), "utf8")] as const,
  )));
  const fetchRealCache: typeof fetch = async (input) => {
    const name = String(input).split("/").at(-1) ?? "";
    if (name === "lineup_detail_total.json") return new Response(lineups);
    return new Response(contents.get(name));
  };
  const result = await syncDatabase({ cacheDir: await cacheDirectory(), fetch: fetchRealCache });
  expect(result.lineupsRaw).toBe(lineups);
  const { db } = result;
  expect(db.units).toHaveLength(102);
  expect(db.units.flatMap((unit) => unit.traitIds).every((id) => db.traits.some((trait) => trait.id === id))).toBe(true);
  expect(db.items.flatMap((item) => item.recipe).every((id) => itemById(db, id))).toBe(true);
  const aliases = db.items.filter(({ id }) => itemById(db, id.replace(/^DA_/, "TFT_Item_"))?.id === id);
  console.info(`Official cache: ${db.traits.length} traits and ${db.units.flatMap((unit) => unit.traitIds).length} trait references, ${db.items.length} items, ${aliases.length} prefix aliases, ${db.items.flatMap((item) => item.recipe).length} recipe references, ${db.augments.length} augments`);
});

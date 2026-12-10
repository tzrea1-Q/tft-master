import type { ServerMessage } from "@tft-master/core";
import { parseGuide, type GameDatabase } from "@tft-master/data";
import { describe, expect, it } from "vitest";
import { buildCatalog } from "./catalog.ts";
import { parseArgs } from "./replay.ts";
import { Session } from "./session.ts";

const stats = { life: 1, armor: 1, spellBlock: 1, attack: 1, attackSpeed: 1, attackRange: 1, magic: 1, startMagic: 1 };
const unit = (id: string, name: string, cost: number, traitIds: string[], image = "") => ({
  id, chessId: "1", name, image, cost, inShop: cost <= 5, traitIds, role: "物理射手", stats,
  skill: { name: "", description: "" },
});
const db: GameDatabase = {
  version: { version: "16.23", season: "2026.S19", time: "t" },
  units: [
    unit("DA_Ahri19", "阿狸", 4, ["DA_A"], "da_19_ahri.png"),
    unit("DA_Gnar19", "纳尔", 1, ["DA_A"]),
    unit("DA_Summon19", "召唤物", 0, []),
  ],
  traits: [{ id: "DA_A", tencentId: "1", name: "甲", kind: "origin", description: "", levels: [{ count: 2, text: "" }] }],
  items: [{ id: "DA_Edge", tencentId: "1", name: "无尽之刃", image: "da_edge.png", type: "2", description: "", recipe: [] }],
  augments: [],
};
const lineups = [parseGuide({ id: "7", name: "测试阵容", units: [{ unit: "DA_Ahri19", carry: true }, { unit: "DA_Gnar19" }] }, db)];

describe("buildCatalog", () => {
  it("lists shop units with pinyin keys, english key and portrait URL", () => {
    const catalog = buildCatalog(db, null);
    expect(catalog.version).toBe("16.23");
    expect(catalog.units.map((u) => u.id)).toEqual(["DA_Gnar19", "DA_Ahri19"]);
    expect(catalog.units[1]).toEqual({
      id: "DA_Ahri19", name: "阿狸", cost: 4, traits: ["甲"],
      image: "/art/champions/da_19_ahri.png",
      initials: "al", pinyin: "ali", en: "ahri",
    });
    expect(catalog.units[0]?.image).toBeNull();
    expect(catalog.items).toEqual([
      { id: "DA_Edge", name: "无尽之刃", image: "/art/equip/da_edge.png" },
    ]);
  });
});

describe("Session", () => {
  it("greets a subscriber with the catalog and the state, then pushes changes", () => {
    const session = new Session({ now: () => 0 });
    const got: ServerMessage[] = [];
    session.subscribe((m) => got.push(m));
    expect(got.map((m) => m.type)).toEqual(["hello", "state"]);

    session.apply({ type: "phaseEnd", at: 1, phase: "draft" });
    const last = got.at(-1);
    expect(last?.type === "state" && last.view.round?.label).toBe("1-2");
  });

  it("tells the page which version of the app it is", () => {
    expect(new Session({ appVersion: "0.1.0" }).hello()).toMatchObject({ type: "hello", appVersion: "0.1.0" });
    expect(new Session().hello()).not.toHaveProperty("appVersion");
  });

  it("adds engine advice once the database is loaded", () => {
    const session = new Session({ now: () => 0 });
    const got: ServerMessage[] = [];
    session.subscribe((m) => got.push(m));
    session.apply({ type: "fileBoard", at: 1, health: 100, standing: 1, board: [{ unitId: "DA_Gnar19", star: 1, items: [] }] });
    const before = got.at(-1);
    expect(before?.type === "state" && before.advice.matches).toEqual([]);

    session.setData(db, { id: "builtin", name: "自带攻略库", kind: "builtin" as const, lineups, own: false, problems: [] });
    const hello = got.findLast((m) => m.type === "hello");
    expect(hello?.type === "hello" && hello.catalog.units).toHaveLength(2);
    const after = got.at(-1);
    expect(after?.type === "state" && after.advice).toMatchObject({
      matches: [{ lineupId: "7", ratio: 0.5, missing: ["DA_Ahri19"] }],
      plan: { status: "open", lineupId: null },
      targetUnitIds: [],
    });

    session.manual({ kind: "lockLineup", lineupId: "7" });
    const locked = got.at(-1);
    expect(locked?.type === "state" && locked.advice).toMatchObject({
      plan: { status: "locked", lineupId: "7", name: "测试阵容" },
      targetUnitIds: ["DA_Gnar19", "DA_Ahri19"],
    });
  });

  it("pushes the card of a round in the very message that begins it", () => {
    const session = new Session({ now: () => 0 });
    const guide = parseGuide({ id: "7", name: "测试阵容", units: [{ unit: "DA_Ahri19", carry: true }], augments: { recommended: ["DA_Aug"] } }, {
      ...db, augments: [{ id: "DA_Aug", name: "海克斯", tier: 1, description: "" }],
    });
    session.setData(db, { id: "builtin", name: "自带攻略库", kind: "builtin" as const, lineups: [guide], own: false, problems: [] });
    session.manual({ kind: "lockLineup", lineupId: "7" });
    session.apply({ type: "phaseEnd", at: 0, phase: "draft" });
    for (let round = 0; round < 2; round++) for (const phase of ["planning", "combat"] as const) session.apply({ type: "phaseEnd", at: 1, phase });
    session.apply({ type: "phaseEnd", at: 2, phase: "planning" });
    const got: ServerMessage[] = [];
    session.subscribe((m) => got.push(m));
    got.length = 0;
    session.apply({ type: "phaseEnd", at: 3, phase: "combat" });
    const [first] = got;
    expect(first?.type === "state" && [first.view.round?.label, first.advice.moments[0]?.kind]).toEqual(["2-1", "augment"]);
  });

  it("stops pushing after unsubscribe", () => {
    const session = new Session();
    const got: ServerMessage[] = [];
    session.subscribe((m) => got.push(m))();
    session.manual({ kind: "confirmAll" });
    expect(got).toHaveLength(2);
  });
});

describe("parseArgs", () => {
  it("reads the replay, speed, LAN and port flags", () => {
    expect(parseArgs(["electron", ".", "--replay", "dir", "--speed", "20", "--lan", "--port", "8787"])).toEqual({
      replay: "dir", speed: 20, coachAuto: false, liveDir: null, lan: true, port: 8787,
    });
    expect(parseArgs([])).toEqual({ replay: null, speed: 1, coachAuto: false, liveDir: null, lan: false, port: 0 });
    expect(parseArgs(["--coach-auto", "--live-dir", "C:/logs"])).toMatchObject({ coachAuto: true, liveDir: "C:/logs" });
    expect(parseArgs(["--speed", "-3", "--port", "99999"])).toMatchObject({ speed: 1, port: 0 });
  });
});

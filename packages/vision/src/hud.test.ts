import { existsSync, readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { normalize, parseTencentJs, seasonConfig } from "@tft-master/data";
import jpeg from "jpeg-js";
import { describe, expect, it } from "vitest";
import { hudAreas, parseLevel, parseSlot, parseXp, readHud, vocabulary, type Rect, type Size } from "./hud.ts";
import { crop, type Pixels } from "./pixels.ts";
import { charactersOf, createReader, decode, type Reader } from "./reader.ts";

const UHD = { width: 3840, height: 2160 };

describe("where the HUD is", () => {
  it("scales with the height and stays centered", () => {
    expect(hudAreas(UHD)).toEqual({
      top: { left: 1515, top: 8, width: 125, height: 56 },
      bottom: { left: 680, top: 1765, width: 2334, height: 377 },
    });
    // The windowed game of issue 19: 16:10.4, so the HUD is narrower than the window.
    const { bottom } = hudAreas({ width: 3024, height: 1964 });
    const k = 1964 / 2160;
    expect(bottom.left + bottom.width / 2).toBeCloseTo(1512 + (680 + 2334 / 2 - 1920) * k, -1);
    expect(bottom.height).toBeCloseTo(377 * k, -1);
  });

  it("leaves out everything but the round and the bar at the bottom", () => {
    const { top, bottom } = hudAreas(UHD);
    const share = (top.width * top.height + bottom.width * bottom.height) / (UHD.width * UHD.height);
    expect(share).toBeLessThan(0.12);
    // Other players' names are listed at the right edge.
    expect(bottom.left + bottom.width).toBeLessThan(3100);
  });
});

describe("what the HUD says", () => {
  it("takes a level only from 'N级'", () => {
    expect(["7级", "10级", "9級"].map(parseLevel)).toEqual([7, 10, 9]);
    expect(["99%", "7", "", "海豹豹", "0级", "37级"].map(parseLevel)).toEqual([null, null, null, null, null, null]);
  });

  it("reads XP although the slash looks like a 1", () => {
    expect(parseXp("6/68", 68)).toEqual({ have: 6, need: 68 });
    expect(parseXp("6168", 68)).toEqual({ have: 6, need: 68 });
    expect(parseXp("22|36", 36)).toEqual({ have: 22, need: 36 });
    expect([parseXp("70/68", 68), parseXp("6/60", 68), parseXp("", 68), parseXp("6/68", undefined)]).toEqual([null, null, null, null]);
  });

  const units = new Map([["烈娜塔·戈拉斯克", "r"], ["奎桑提", "k"], ["洛", "l"], ["迦娜", "j"], ["娑娜", "s"], ["洛克", "lo"]]);
  it.each([
    ["奎桑提", "k"], ["奎桑堤", "k"], ["烈娜塔戈拉斯克", "r"], ["洛", "l"], ["洛克", "lo"], ["娑娜．．．", "s"],
  ])("finds the unit %s", (text, unitId) => expect(parseSlot(text, units)).toEqual({ kind: "unit", unitId }));

  it("tells a sold slot from one it cannot name", () => {
    expect(parseSlot("", units)).toEqual({ kind: "empty" });
    expect(parseSlot("...", units)).toEqual({ kind: "empty" });
    expect(parseSlot("大提琴", units)).toEqual({ kind: "other" });
    expect(parseSlot("心", units)).toEqual({ kind: "other" }); // one character is one edit from any one-character name
    expect(parseSlot("姿娜", units)).toEqual({ kind: "other" }); // 迦娜 or 娑娜
  });
});

describe("readHud", () => {
  const dark = (r: Rect): Pixels => ({ width: r.width, height: r.height, data: new Uint8Array(r.width * r.height * 4) });
  const areas = hudAreas(UHD);
  /** A HUD with a blob of light where each field's text would be, and a reader that says what stands there. */
  const hud = (says: string[]) => {
    const bottom = dark(areas.bottom);
    const top = dark(areas.top);
    top.data.fill(255);
    bottom.data.fill(255);
    const asked: number[] = [];
    const reader: Reader = {
      read: async (images) => {
        asked.push(images.length);
        return images.map(() => ({ text: says.shift() ?? "", score: 0.9 }));
      },
    };
    return { run: () => readHud(UHD, { top, bottom }, reader, { units: new Map([["薇恩", "v"]]), xpToNextLevel: { 8: 68 } }), asked };
  };

  it("gives gold, level, XP, round and shop", async () => {
    const { run } = hud(["8级", "51", "5-2", "6/68", "薇恩", "", "大提琴", "薇恩", ""]);
    expect(await run()).toEqual({
      stage: "5-2", level: 8, gold: 51, xp: { have: 6, need: 68 },
      shop: [{ kind: "unit", unitId: "v" }, { kind: "empty" }, { kind: "other" }, { kind: "unit", unitId: "v" }, { kind: "empty" }],
    });
  });

  it("says nothing, rather than an empty shop, when the bar is not there", async () => {
    const { run, asked } = hud(["加载中", "99%"]);
    expect(await run()).toBeNull();
    expect(asked).toEqual([2]); // and does not read on
  });
});

describe("decode", () => {
  it("drops repeats and blanks", () => {
    const steps = [1, 1, 0, 1, 2, 0];
    const scores = new Float32Array(steps.length * 3);
    steps.forEach((c, i) => (scores[i * 3 + c] = 0.8));
    expect(decode(scores, 3, ["", "甲", "乙"])).toEqual({ text: "甲甲乙", score: expect.closeTo(0.8, 5) });
    expect(decode(new Float32Array([1, 0, 0]), 3, ["", "甲", "乙"]).text).toBe("");
  });

  it("finds the model's characters in its metadata", () => {
    const bytes = (s: string) => [...new TextEncoder().encode(s)];
    const entry = [0x0a, 9, ...bytes("character"), 0x12, 7, ...bytes("甲\n乙")];
    // ir_version, a graph to skip, then metadata_props.
    expect(charactersOf(new Uint8Array([0x08, 9, 0x3a, 3, 1, 2, 3, 0x72, entry.length, ...entry]))).toEqual(["甲", "乙"]);
    expect(() => charactersOf(new Uint8Array([0x08, 9]))).toThrow("no character list");
  });
});

// Accuracy on real screenshots (local only): they show Tencent's art and other players' names.
const root = fileURLToPath(new URL("../../../", import.meta.url));
const shots = `${root}data/games/2026-12-05-game3/captures`;
const model = `${root}data/cache/ocr/ch_PP-OCRv5_rec_mobile.onnx`;
const cache = `${root}data/cache/gtimg-2026-12-04`;
const truthFile = `${root}.scratch/tft-agent/prototypes/ocr-19/truth-game3.json`;

describe.runIf([shots, model, cache, truthFile].every(existsSync))("screenshots of a real game", () => {
  it("are all read right", { timeout: 120_000 }, async () => {
    const js = (name: string) => parseTencentJs(readFileSync(`${cache}/${name}.js`, "utf8"));
    const db = normalize({ chess: js("chess"), race: js("race"), job: js("job"), equip: js("equip"), hex: js("hex") });
    const words = vocabulary(db, seasonConfig(db.version.season));
    const nameOf = new Map([...words.units].map(([name, id]) => [id, name]));
    const reader = await createReader(readFileSync(model));
    const truth = JSON.parse(readFileSync(truthFile, "utf8")) as Record<string, { stage: string; level?: string; xp?: string; gold?: string; shop: (string | null)[] }>;
    let read = 0;
    for (const file of readdirSync(shots)) {
      const expected = truth[file.slice(0, 6)];
      if (!expected?.level) continue;
      const image = jpeg.decode(readFileSync(`${shots}/${file}`), { useTArray: true, maxMemoryUsageInMB: 1024 });
      const data = image.data as Uint8Array;
      for (let i = 0; i < data.length; i += 4) [data[i], data[i + 2]] = [data[i + 2]!, data[i]!];
      const client: Size = { width: image.width, height: image.height };
      const areas = hudAreas(client);
      const cut = (r: Rect) => crop({ ...client, data }, r.left, r.top, r.width, r.height);
      const hud = await readHud(client, { top: cut(areas.top), bottom: cut(areas.bottom) }, reader, words);
      expect({
        stage: hud?.stage, level: `${hud?.level}级`, xp: hud?.xp && `${hud.xp.have}/${hud.xp.need}`, gold: String(hud?.gold),
        shop: hud?.shop.map((s) => (s.kind === "unit" ? nameOf.get(s.unitId) : null)),
      }, file).toEqual(expected);
      read++;
    }
    expect(read).toBeGreaterThan(15);
  });
});

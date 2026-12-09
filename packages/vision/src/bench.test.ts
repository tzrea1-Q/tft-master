import { existsSync, readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { deflateSync } from "node:zlib";
import { normalize, parseTencentJs } from "@tft-master/data";
import jpeg from "jpeg-js";
import { describe, expect, it } from "vitest";
import { benchArea, iconSet, readBench, type BenchSlot } from "./bench.ts";
import { crop, type Pixels } from "./pixels.ts";
import { decodePng } from "./png.ts";
import { createReader, type Reader } from "./reader.ts";

const UHD = { width: 3840, height: 2160 };

/** A PNG of 8-bit RGBA rows, each row with the given filter. */
function png(width: number, height: number, rgba: (x: number, y: number) => [number, number, number, number], filters = [0]): Uint8Array {
  const stride = width * 4;
  const rows = Buffer.alloc(height * (stride + 1));
  let prior = new Uint8Array(stride);
  for (let y = 0; y < height; y++) {
    const line = new Uint8Array(stride);
    for (let x = 0; x < width; x++) line.set(rgba(x, y), x * 4);
    const filter = filters[y % filters.length]!;
    rows[y * (stride + 1)] = filter;
    for (let i = 0; i < stride; i++) {
      const a = i >= 4 ? line[i - 4]! : 0;
      const b = prior[i]!;
      const c = i >= 4 ? prior[i - 4]! : 0;
      const p = a + b - c;
      const paeth = Math.abs(p - a) <= Math.abs(p - b) && Math.abs(p - a) <= Math.abs(p - c) ? a : Math.abs(p - b) <= Math.abs(p - c) ? b : c;
      const predicted = [0, a, b, (a + b) >> 1, paeth][filter]!;
      rows[y * (stride + 1) + 1 + i] = (line[i]! - predicted) & 0xff;
    }
    prior = line;
  }
  const chunk = (type: string, body: Uint8Array) => {
    const head = Buffer.alloc(8);
    head.writeUInt32BE(body.length);
    head.write(type, 4, "latin1");
    return Buffer.concat([head, body, Buffer.alloc(4)]); // The CRC is not checked.
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width);
  header.writeUInt32BE(height, 4);
  header.set([8, 6, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header), chunk("IDAT", deflateSync(rows)), chunk("IEND", new Uint8Array()),
  ]);
}

describe("decodePng", () => {
  it("undoes every filter and gives BGRA", () => {
    const color = (x: number, y: number): [number, number, number, number] => [x * 40, y * 30, (x * y * 17) % 256, 200 + x];
    const image = decodePng(png(5, 5, color, [0, 1, 2, 3, 4]));
    expect(image.width).toBe(5);
    for (let y = 0; y < 5; y++) {
      for (let x = 0; x < 5; x++) {
        const [r, g, b, a] = color(x, y);
        expect([...image.data.subarray((y * 5 + x) * 4, (y * 5 + x) * 4 + 4)]).toEqual([b, g, r, a]);
      }
    }
  });

  it("refuses what is not a PNG", () => {
    expect(() => decodePng(new Uint8Array([1, 2, 3]))).toThrow("not a PNG");
  });
});

describe("where the item bench is", () => {
  it("keeps to the left edge and scales with the height", () => {
    expect(benchArea(UHD)).toEqual({ left: 26, top: 528, width: 78, height: 1050 });
    // The windowed game of issue 19: wider than 16:9 or narrower, the column stays at the edge.
    expect(benchArea({ width: 3024, height: 1964 })).toEqual(benchArea({ width: 2400, height: 1964 }));
    expect(benchArea({ width: 3024, height: 1964 }).top).toBe(480);
  });

  it("is a thin strip of the screen", () => {
    const { width, height } = benchArea(UHD);
    expect((width * height) / (UHD.width * UHD.height)).toBeLessThan(0.01);
  });
});

describe("readBench", () => {
  // Three made-up icons: halves, quarters, stripes, in different colors.
  const patterns: Record<string, (x: number, y: number) => [number, number, number, number]> = {
    sword: (x) => (x < 64 ? [200, 40, 40, 255] : [30, 30, 90, 255]),
    tear: (x, y) => ((x < 64) !== (y < 64) ? [40, 80, 230, 255] : [10, 10, 30, 255]),
    belt: (_, y) => (Math.floor(y / 16) % 2 ? [220, 200, 120, 255] : [60, 40, 20, 255]),
  };
  const icons = iconSet(Object.entries(patterns).map(([id, f]) => [id, png(128, 128, f)]));
  const area = benchArea(UHD);

  /** The bench at 4K with these icons drawn into its slots, scaled by `light`; a badge where asked. */
  function bench(slots: (string | null)[], opts: { light?: number; badges?: number[] } = {}): Pixels {
    const data = new Uint8Array(area.width * area.height * 4);
    slots.forEach((id, i) => {
      if (!id) return;
      for (let y = 0; y < 78; y++) {
        for (let x = 0; x < 78; x++) {
          let [r, g, b] = patterns[id]!(Math.floor((x * 128) / 78), Math.floor((y * 128) / 78));
          if (opts.badges?.includes(i) && x < 30 && y < 26) [r, g, b] = [230, 190, 40];
          const at = ((i * 108 + y) * area.width + x) * 4;
          const light = opts.light ?? 1;
          data.set([b * light, g * light, r * light, 255], at);
        }
      }
    });
    return { width: area.width, height: area.height, data };
  }

  const reader = (...texts: string[]): Reader & { asked: number[] } => {
    const asked: number[] = [];
    return { asked, read: async (images) => (asked.push(images.length), images.map(() => ({ text: texts.shift() ?? "", score: 0.9 }))) };
  };
  const items = (...ids: (string | [string, number])[]): BenchSlot[] =>
    Array.from({ length: 10 }, (_, i): BenchSlot => {
      const id = ids[i];
      if (!id) return { kind: "empty" };
      const [itemId, count] = Array.isArray(id) ? id : [id, 1];
      return { kind: "item", itemId, count };
    });

  it("names each item and leaves empty slots empty", async () => {
    const r = reader();
    expect(await readBench(UHD, bench(["sword", "tear", null, "belt"]), icons, r)).toEqual([
      ...items("sword", "tear").slice(0, 2), { kind: "empty" }, ...items("belt").slice(0, 1), ...items().slice(4),
    ]);
    expect(r.asked).toEqual([]); // no badge, nothing to read
  });

  it("reads the count off a badge, and takes an unreadable badge as two", async () => {
    const r = reader("3", "");
    expect(await readBench(UHD, bench(["sword", "tear"], { badges: [0, 1] }), icons, r)).toEqual(items(["sword", 3], ["tear", 2]));
    expect(r.asked).toEqual([2]); // both badges at once
  });

  it("knows the items on a dimmed bench", async () => {
    expect(await readBench(UHD, bench(["belt", "tear"], { light: 0.5 }), icons, reader())).toEqual(items("belt", "tear"));
  });

  it("says nothing when the bench is not there", async () => {
    const scenery = bench([]);
    for (let i = 0; i < scenery.data.length; i += 4) scenery.data.set([140 + (i % 97), 90, 60 + (i % 31), 255], i);
    expect(await readBench(UHD, scenery, icons, reader())).toBeNull();
  });

  it("calls an icon it does not know other", async () => {
    const strange = bench(["sword"]);
    for (let y = 0; y < 78; y++) for (let x = 0; x < 78; x++) strange.data.set([(x * 7) % 255, (y * 5) % 255, 128, 255], (y * area.width + x) * 4);
    expect((await readBench(UHD, strange, icons, reader()))?.[0]).toEqual({ kind: "other" });
  });
});

// Accuracy on real screenshots (local only): they show Tencent's art. The labels
// were made by checking the reader's output by eye, slot by slot (S21).
const root = fileURLToPath(new URL("../../../", import.meta.url));
const games = `${root}data/games`;
const iconDir = `${root}data/cache/equip-icons`;
const cache = `${root}data/cache/gtimg-2026-12-04`;
const model = `${root}data/cache/ocr/ch_PP-OCRv5_rec_mobile.onnx`;
const truthFile = `${root}data/vision/bench-truth.json`;
/** Window title bar by capture height; the window border is 2 px. Full screen has neither. */
const TITLE: Record<number, number> = { 2011: 45, 2018: 52, 1647: 45 };

describe.runIf([games, iconDir, cache, model, truthFile].every(existsSync))("item benches of real games", () => {
  it("are read right", { timeout: 600_000 }, async () => {
    const js = (name: string) => parseTencentJs(readFileSync(`${cache}/${name}.js`, "utf8"));
    const db = normalize({ chess: js("chess"), race: js("race"), job: js("job"), equip: js("equip"), hex: js("hex") });
    const icons = iconSet(db.items.filter((i) => existsSync(`${iconDir}/${i.image}`)).map((i) => [i.id, readFileSync(`${iconDir}/${i.image}`)]));
    const reader = await createReader(readFileSync(model));
    const truth = (JSON.parse(readFileSync(truthFile, "utf8")) as { frames: Record<string, string[] | null> }).frames;
    const tally = { frames: 0, visible: 0, slots: 0, right: 0, unknown: 0, ms: 0 };
    const wrong: string[] = [];
    for (const game of readdirSync(games).sort()) {
      if (!existsSync(`${games}/${game}/captures`)) continue;
      for (const file of readdirSync(`${games}/${game}/captures`).sort()) {
        const expected = truth[`${game}/${file}`];
        if (expected === undefined) continue;
        const image = jpeg.decode(readFileSync(`${games}/${game}/captures/${file}`), { useTArray: true, maxMemoryUsageInMB: 1024 });
        const data = image.data as Uint8Array;
        for (let i = 0; i < data.length; i += 4) [data[i], data[i + 2]] = [data[i + 2]!, data[i]!];
        const title = TITLE[image.height] ?? 0;
        const border = title ? 2 : 0;
        const client = { width: image.width - 2 * border, height: image.height - title - border };
        const area = benchArea(client);
        const pixels = crop({ width: image.width, height: image.height, data }, border + area.left, title + area.top, area.width, area.height);
        const at = performance.now();
        const read = await readBench(client, pixels, icons, reader);
        tally.ms += performance.now() - at;
        tally.frames++;
        const got = read?.map((s) => (s.kind === "item" ? (s.count > 1 ? `${s.itemId}*${s.count}` : s.itemId) : s.kind)) ?? null;
        if ((got === null) === (expected === null)) tally.visible++;
        else wrong.push(`${game}/${file}: ${got ? "bench" : "no bench"}`);
        expected?.forEach((want, i) => {
          if (want === "?") {
            tally.unknown++; // no icon to know it by: "other" is the best there is
            if (got?.[i] !== "other") wrong.push(`${game}/${file} #${i + 1}: ? as ${got?.[i]}`);
            return;
          }
          tally.slots++;
          if (got?.[i] === want) tally.right++;
          else wrong.push(`${game}/${file} #${i + 1}: ${want} as ${got?.[i]}`);
        });
      }
    }
    console.info(`item bench: ${tally.frames} frames, ${tally.right}/${tally.slots} slots right, ${tally.unknown} with no icon, ${(tally.ms / tally.frames).toFixed(1)} ms a frame`);
    expect(tally.frames).toBeGreaterThan(500);
    expect(tally.visible / tally.frames).toBeGreaterThanOrEqual(0.95);
    expect(tally.right / tally.slots, wrong.slice(0, 20).join("\n")).toBeGreaterThanOrEqual(0.95);
  });
});

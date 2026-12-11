import { describe, expect, it } from "vitest";
import { boxes, laidLevel, readText, type Detector } from "./detect.ts";
import { findIcons, iconLibrary } from "./icons.ts";
import { enlarge, shrink, type Pixels } from "./pixels.ts";
import { decodePng, encodePng } from "./png.ts";
import type { Reader } from "./reader.ts";

const blank = (width: number, height: number, gray = 40): Pixels => ({ width, height, data: new Uint8Array(width * height * 4).map((_, i) => (i % 4 === 3 ? 255 : gray)) });

/** A picture of colored blocks, different for each seed. */
function icon(seed: number, size = 64): Pixels {
  const p = blank(size, size);
  let state = seed * 7919 + 1;
  const colors = Array.from({ length: 16 * 3 }, () => (state = (state * 48271) % 2147483647) % 256);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const block = Math.floor((y * 4) / size) * 4 + Math.floor((x * 4) / size);
      for (let c = 0; c < 3; c++) p.data[(y * size + x) * 4 + c] = colors[block * 3 + c]!;
    }
  }
  return p;
}

function put(onto: Pixels, p: Pixels, left: number, top: number): void {
  for (let y = 0; y < p.height; y++) onto.data.set(p.data.subarray(y * p.width * 4, (y + 1) * p.width * 4), ((top + y) * onto.width + left) * 4);
}

describe("findIcons", () => {
  const lib = iconLibrary([1, 2, 3, 4].map((n) => [`i${n}`, encodePng(icon(n))] as const));

  it("finds icons where they are, small ones too", () => {
    const picture = blank(400, 240);
    put(picture, shrink(icon(1), 40), 33, 50);
    put(picture, shrink(icon(3), 40), 75, 50);
    put(picture, shrink(icon(2), 18), 301, 181);
    const found = findIcons(picture, lib, { minSize: 16, maxSize: 60 }).sort((a, b) => a.box.left - b.box.left);
    expect(found.map((f) => f.id)).toEqual(["i1", "i3", "i2"]);
    for (const [n, [left, top, size]] of [[33, 50, 40], [75, 50, 40], [301, 181, 18]].entries()) {
      expect(Math.abs(found[n]!.box.left - left!)).toBeLessThanOrEqual(2);
      expect(Math.abs(found[n]!.box.top - top!)).toBeLessThanOrEqual(2);
      expect(Math.abs(found[n]!.box.width - size!)).toBeLessThanOrEqual(3);
    }
  });

  it("finds none where there are none", () => {
    const picture = blank(300, 200);
    put(picture, shrink(icon(9), 40), 30, 30);
    expect(findIcons(picture, lib, { minSize: 16, maxSize: 60 })).toEqual([]);
  });
});

describe("text", () => {
  it("makes a box of each joined blob, grown a little", () => {
    const map = new Float32Array(100 * 40);
    for (let y = 10; y < 20; y++) for (let x = 20; x < 60; x++) map[y * 100 + x] = 0.9;
    map[35 * 100 + 90] = 0.9;
    const [only, ...rest] = boxes(map, 100, 40);
    expect(rest).toEqual([]);
    expect(only!.left).toBeLessThan(20);
    expect(only!.left + only!.width).toBeGreaterThan(60);
  });

  it("lays characters written downwards side by side", () => {
    const p = blank(2, 4, 0);
    for (let y = 0; y < 4; y++) for (let x = 0; x < 2; x++) p.data[(y * 2 + x) * 4] = y * 10 + x;
    const level = laidLevel(p, 2);
    expect([level.width, level.height]).toEqual([4, 2]);
    expect(Array.from({ length: 8 }, (_, i) => level.data[i * 4])).toEqual([0, 1, 20, 21, 10, 11, 30, 31]);
  });

  it("takes whichever way of reading a tall box the recognizer is surer of", async () => {
    const detector: Detector = { detect: async () => [{ left: 0, top: 0, width: 20, height: 40 }, { left: 30, top: 0, width: 60, height: 20 }] };
    const reader: Reader = { read: async (images) => images.map((i) => (i!.width === 40 && i!.height === 20 ? { text: "阿狸", score: 0.9 } : i!.width === 60 ? { text: "阵容", score: 0.8 } : { text: "步", score: 0.1 })) };
    expect((await readText(blank(100, 50), detector, reader)).map((l) => l.text)).toEqual(["阿狸", "阵容"]);
  });
});

describe("pixels", () => {
  it("enlarges, blending, and shrinks back to about the same", () => {
    const p = shrink(icon(5), 16);
    const back = shrink(enlarge(p, 2), 16);
    expect([back.width, back.height]).toEqual([16, 16]);
    const worst = Math.max(...back.data.map((v, i) => Math.abs(v - p.data[i]!)));
    expect(worst).toBeLessThan(100);
  });

  it("writes PNGs it can read", () => {
    const p = icon(6, 10);
    expect(decodePng(encodePng(p))).toEqual(p);
  });
});

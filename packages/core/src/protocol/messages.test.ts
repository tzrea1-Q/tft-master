import { describe, expect, it } from "vitest";
import { parseClientMessage } from "./messages.ts";

const msg = (action: unknown) => JSON.stringify({ type: "manual", action });

describe("parseClientMessage", () => {
  it("accepts every manual action the UI sends", () => {
    const actions = [
      { kind: "confirm", key: "b3" },
      { kind: "confirmAll" },
      { kind: "remove", key: "b12" },
      { kind: "addBench", unitId: "DA_Ahri19", star: 2 },
      { kind: "setStar", key: "b1", star: 3 },
      { kind: "setBoard", units: [{ unitId: "DA_Ahri19", star: 1, items: ["DA_Item_Sword"] }] },
      { kind: "setGold", value: 50 },
      { kind: "setLevel", value: 8 },
    ];
    for (const action of actions) {
      expect(parseClientMessage(msg(action))).toEqual({ type: "manual", action });
    }
  });

  it("drops extra fields", () => {
    expect(parseClientMessage(msg({ kind: "confirm", key: "b1", evil: true }))).toEqual({
      type: "manual",
      action: { kind: "confirm", key: "b1" },
    });
  });

  it.each([
    ["not json", "{"],
    ["wrong type", JSON.stringify({ type: "hello" })],
    ["unknown kind", msg({ kind: "sell" })],
    ["bad key", msg({ kind: "confirm", key: "x" })],
    ["bad star", msg({ kind: "addBench", unitId: "DA_Ahri19", star: 7 })],
    ["bad unit id", msg({ kind: "addBench", unitId: "<img>", star: 1 })],
    ["negative gold", msg({ kind: "setGold", value: -1 })],
    ["too many items", msg({ kind: "setBoard", units: [{ unitId: "A", star: 1, items: ["a", "b", "c", "d"] }] })],
  ])("rejects %s", (_name, text) => {
    expect(parseClientMessage(text)).toBeNull();
  });
});

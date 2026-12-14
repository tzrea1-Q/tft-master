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
      { kind: "lockLineup", lineupId: "14452" },
      { kind: "lockLineup", lineupId: null },
      { kind: "pickLineup", lineupId: "14452" },
      { kind: "takeAugment", augmentId: "DA_Kennen19_HeroAugment" },
      { kind: "dropAugment", augmentId: "DA_AdvancedLoan" },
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
    ["a lineup id that is not one", msg({ kind: "lockLineup", lineupId: "../x" })],
    ["no lineup to pick", msg({ kind: "pickLineup", lineupId: null })],
    ["an augment id that is not one", msg({ kind: "takeAugment", augmentId: "<b>" })],
    ["negative gold", msg({ kind: "setGold", value: -1 })],
    ["too many items", msg({ kind: "setBoard", units: [{ unitId: "A", star: 1, items: ["a", "b", "c", "d"] }] })],
  ])("rejects %s", (_name, text) => {
    expect(parseClientMessage(text)).toBeNull();
  });

  it("accepts turning key screenshots on or off and opening their folder, and nothing else", () => {
    expect(parseClientMessage(JSON.stringify({ type: "snapshots", enabled: false }))).toEqual({ type: "snapshots", enabled: false });
    expect(parseClientMessage(JSON.stringify({ type: "snapshots", action: "open" }))).toEqual({ type: "snapshots", action: "open" });
    expect(parseClientMessage(JSON.stringify({ type: "snapshots", enabled: "yes" }))).toBeNull();
    expect(parseClientMessage(JSON.stringify({ type: "snapshots", action: "delete" }))).toBeNull();
  });

  it("accepts opening, closing and readdressing the second screen, and nothing else", () => {
    const parse = (m: unknown) => parseClientMessage(JSON.stringify(m));
    expect(parse({ type: "bilibili", action: "signIn" })).toEqual({ type: "bilibili", action: "signIn" });
    expect(parse({ type: "bilibili", action: "cookie" })).toBeNull();
    expect(parse({ type: "secondScreen", enabled: true })).toEqual({ type: "secondScreen", enabled: true });
    expect(parse({ type: "secondScreen", action: "reset" })).toEqual({ type: "secondScreen", action: "reset" });
    expect(parse({ type: "secondScreen", enabled: "yes" })).toBeNull();
    expect(parse({ type: "secondScreen", action: "port" })).toBeNull();
  });

  it("accepts the review page's requests, and nothing else", () => {
    const parse = (m: unknown) => parseClientMessage(JSON.stringify(m));
    expect(parse({ type: "review", action: "list", extra: 1 })).toEqual({ type: "review", action: "list" });
    expect(parse({ type: "review", action: "open", gameId: 3 })).toEqual({ type: "review", action: "open", gameId: 3 });
    expect(parse({ type: "review", action: "frame", gameId: 3, roundIndex: 12 })).toEqual({ type: "review", action: "frame", gameId: 3, roundIndex: 12 });
    expect(parse({ type: "review", action: "open", gameId: "3" })).toBeNull();
    expect(parse({ type: "review", action: "frame", gameId: 3, roundIndex: 1.5 })).toBeNull();
    expect(parse({ type: "review", action: "diagnose", gameId: 3 })).toEqual({ type: "review", action: "diagnose", gameId: 3 });
    expect(parse({ type: "review", action: "ask", gameId: 3, question: " 4-2 该转吗？ " })).toEqual({ type: "review", action: "ask", gameId: 3, question: "4-2 该转吗？" });
    expect(parse({ type: "review", action: "ask", gameId: 3, question: "  " })).toBeNull();
    expect(parse({ type: "review", action: "ask", gameId: 3, question: "问".repeat(201) })).toBeNull();
    expect(parse({ type: "review", action: "delete", gameId: 3 })).toBeNull();
  });

  it("accepts what to do with the guides folder, and nothing else", () => {
    expect(parseClientMessage(JSON.stringify({ type: "guides", action: "reload", x: 1 }))).toEqual({ type: "guides", action: "reload" });
    expect(parseClientMessage(JSON.stringify({ type: "guides", action: "open" }))).toEqual({ type: "guides", action: "open" });
    expect(parseClientMessage(JSON.stringify({ type: "guides", action: "delete" }))).toBeNull();
  });

  it("accepts the library changes, and nothing malformed", () => {
    const parse = (m: unknown) => parseClientMessage(JSON.stringify({ type: "library", ...m as object }));
    expect(parse({ action: "create", name: " 冲分 " })).toEqual({ type: "library", action: "create", name: "冲分" });
    expect(parse({ action: "rename", id: "lib-abc", name: "上分" })).toEqual({ type: "library", action: "rename", id: "lib-abc", name: "上分" });
    expect(parse({ action: "activate", id: "builtin" })).toEqual({ type: "library", action: "activate", id: "builtin" });
    expect(parse({ action: "add", id: "我的", lineupId: "12", mode: "copy" })).toEqual({ type: "library", action: "add", id: "我的", lineupId: "12", mode: "copy" });
    expect(parse({ action: "update", id: "mine", lineupId: "12" })).toEqual({ type: "library", action: "update", id: "mine", lineupId: "12" });
    expect(parse({ action: "get", id: "mine", lineupId: "12" })).toEqual({ type: "library", action: "get", id: "mine", lineupId: "12" });
    expect(parse({ action: "transfer", id: "mine", lineupId: "12", to: "lib-x", mode: "move" })).toEqual({ type: "library", action: "transfer", id: "mine", lineupId: "12", to: "lib-x", mode: "move" });
    expect(parse({ action: "transfer", id: "mine", lineupId: "12", to: "../x", mode: "move" })).toBeNull();
    expect(parse({ action: "export", id: "builtin" })).toEqual({ type: "library", action: "export", id: "builtin" });
    expect(parse({ action: "importFile", path: "/etc/passwd" })).toEqual({ type: "library", action: "importFile" });
    for (const bad of [
      { action: "create", name: " " }, { action: "create", name: "x".repeat(41) }, { action: "remove", id: "../etc" },
      { action: "add", id: "mine", lineupId: "12", mode: "move" }, { action: "drop", id: "mine", lineupId: "a1" }, { action: "wipe", id: "mine" },
    ]) expect(parse(bad)).toBeNull();
  });

  it("accepts a question, trimmed, up to the length limit", () => {
    expect(parseClientMessage(JSON.stringify({ type: "ask", question: " 接下来怎么打？ " }))).toEqual({
      type: "ask",
      question: "接下来怎么打？",
    });
    expect(parseClientMessage(JSON.stringify({ type: "ask", question: "  " }))).toBeNull();
    expect(parseClientMessage(JSON.stringify({ type: "ask", question: "问".repeat(201) }))).toBeNull();
  });

  it("accepts LLM settings with or without a new key", () => {
    const base = { type: "setLlm", baseUrl: "https://api.example.com/v1/", model: " flash ", thinking: true, autoAsk: true };
    expect(parseClientMessage(JSON.stringify(base))).toEqual({ ...base, baseUrl: "https://api.example.com/v1", model: "flash" });
    expect(parseClientMessage(JSON.stringify({ ...base, apiKey: " sk-1 " }))).toMatchObject({ apiKey: "sk-1" });
    expect(parseClientMessage(JSON.stringify({ ...base, baseUrl: "file:///etc" }))).toBeNull();
    expect(parseClientMessage(JSON.stringify({ ...base, apiKey: "a b" }))).toBeNull();
    expect(parseClientMessage(JSON.stringify({ ...base, thinking: "yes" }))).toBeNull();
  });
});

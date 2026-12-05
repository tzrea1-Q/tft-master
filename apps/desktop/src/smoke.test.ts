import { describe, expect, it } from "vitest";
import { isSmokeTest } from "./smoke.ts";

describe("isSmokeTest", () => {
  it("detects the flag anywhere in argv", () => {
    expect(isSmokeTest(["electron", ".", "--smoke-test"])).toBe(true);
    expect(isSmokeTest(["TFT Master.exe"])).toBe(false);
  });
});

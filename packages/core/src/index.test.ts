import { describe, expect, it } from "vitest";
import { packageName } from "./index.ts";

describe("@tft-master/core", () => {
  it("is importable", () => {
    expect(packageName).toBe("@tft-master/core");
  });
});

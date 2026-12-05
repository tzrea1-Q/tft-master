import { describe, expect, it } from "vitest";
import { packageName } from "./index";

describe("@tft-master/core", () => {
  it("is importable", () => {
    expect(packageName).toBe("@tft-master/core");
  });
});

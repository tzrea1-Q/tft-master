import { describe, expect, it } from "vitest";
import { dependsOn, packageName } from "./index.ts";

describe("@tft-master/coach", () => {
  it("resolves its workspace dependency on core", () => {
    expect(packageName).toBe("@tft-master/coach");
    expect(dependsOn).toEqual(["@tft-master/core"]);
  });
});

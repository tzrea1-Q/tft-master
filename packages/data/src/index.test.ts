import { describe, expect, it } from "vitest";
import { dependsOn, packageName } from "./index";

describe("@tft-master/data", () => {
  it("resolves its workspace dependency on core", () => {
    expect(packageName).toBe("@tft-master/data");
    expect(dependsOn).toEqual(["@tft-master/core"]);
  });
});

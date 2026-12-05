import { describe, expect, it } from "vitest";
import * as coach from "./index.ts";

describe("@tft-master/coach", () => {
  it("is importable", () => {
    expect(coach).toBeTypeOf("object");
  });
});

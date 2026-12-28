// © 2026 aiaiaiai · aiaiaiai.org
// SPDX-License-Identifier: MPL-2.0

import { describe, expect, it } from "vitest";

import { sheetOffset, sheetRelease } from "./use-sheet-drag";

describe("where letting go leaves the sheet", () => {
  it("folds once it was pulled far enough, or flicked down", () => {
    expect(sheetRelease(120, 0)).toBe("fold");
    expect(sheetRelease(40, 0.9)).toBe("fold");
    expect(sheetRelease(60, 0.1)).toBe("return");
  });

  it("grows once it was pushed up, or flicked up", () => {
    expect(sheetRelease(-60, 0)).toBe("grow");
    expect(sheetRelease(-20, -0.9)).toBe("grow");
    expect(sheetRelease(-30, -0.1)).toBe("return");
  });

  it("does not take a tap that shook for a flick", () => {
    expect(sheetRelease(4, 2)).toBe("return");
    expect(sheetRelease(-4, -2)).toBe("return");
  });

  it("follows the finger down and only gives a little up", () => {
    expect(sheetOffset(90)).toBe(90);
    expect(sheetOffset(0)).toBe(0);
    expect(sheetOffset(-40)).toBeLessThan(0);
    expect(sheetOffset(-40)).toBeGreaterThan(-28);
    expect(sheetOffset(-4_000)).toBe(-28);
  });
});

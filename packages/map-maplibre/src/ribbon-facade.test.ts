// © 2026 aiaiaiai · aiaiaiai.org
// SPDX-License-Identifier: MPL-2.0

import { expect, it } from "vitest";
import { facadeCurve } from "./ribbon-facade";
import type { LocalPoint } from "./local-frame";
const wall: LocalPoint[] = [
  [0, 0],
  [5, 0],
  [5, 5],
  [0, 5],
  [0, 0],
];
it("follows the exterior around a corner and releases at the actor", () => {
  const path: LocalPoint[] = [
    [-2, 2],
    [-2, 0],
    [-1, -1],
    [0, -2],
    [2, -2],
    [3, -2],
    [4, -2],
    [5, -2],
    [6, -2],
  ];
  const c = facadeCurve(path, [wall]);
  expect(c[0]?.[0]).toBeCloseTo(-0.55);
  expect(c[4]?.[1]).toBeCloseTo(-0.55);
  expect(c.at(-1)).toEqual(path.at(-1));
  expect(c.every(([x, y]) => x < 0 || y < 0)).toBe(true);
  expect(facadeCurve(path, [])).toEqual(path);
});
it("breaks the line at a wall crossing", () => {
  expect(
    facadeCurve(
      [
        [-1, 1],
        [1, 1],
        [1, -1],
      ],
      [wall],
    ),
  ).toEqual([[1, -1]]);
});

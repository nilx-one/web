// © 2026 aiaiaiai · aiaiaiai.org
// SPDX-License-Identifier: MPL-2.0

import { it, expect } from "vitest";
import { createRibbons, ribbonPreset } from "./ribbons";
import { createLocalFrame } from "./local-frame";
const frame = createLocalFrame(30, 50);
it("bounds moving samples and expires a stopped body even with repeated observations", () => {
  const r = createRibbons();
  for (let i = 0; i < 60; i++)
    r.sample("bond", "b", "one", "walk", frame.toLngLat([i, 0]), i * 75);
  expect(r.current(4500).get("bond")?.samples).toHaveLength(
    ribbonPreset.maxSamples,
  );
  r.sample("bond", "b", "one", "walk", frame.toLngLat([59, 0]), 6600);
  expect(r.current(7100).size).toBe(0);
});
it("breaks trails at jumps, identity, seat and source changes", () => {
  const r = createRibbons();
  for (const [i, x] of [0, 1, 10, 11, 12, 13].entries()) {
    const seat = i === 5 ? "avaia" : "bond";
    r.sample(
      seat,
      "a",
      i < 3 ? "one" : "two",
      i < 4 ? "walk" : "device",
      frame.toLngLat([x, 0]),
      i * 100,
    );
    expect(r.current(i * 100).get(seat)?.samples).toHaveLength(i === 1 ? 2 : 1);
  }
  expect(r.current(500).size).toBe(1);
  r.remove("a");
  expect(r.current(500).size).toBe(0);
});

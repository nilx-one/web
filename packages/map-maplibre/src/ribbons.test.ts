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
      i < 4 ? "walk" : "route",
      frame.toLngLat([x, 0]),
      i * 100,
    );
    expect(r.current(i * 100).get(seat)?.samples).toHaveLength(i === 1 ? 2 : 1);
  }
  expect(r.current(500).size).toBe(1);
  r.remove("a");
  expect(r.current(500).size).toBe(0);
});

/** One fix a second, on the given path in metres. */
function fixes(path: (second: number) => [number, number], seconds: number) {
  const r = createRibbons();
  const drawn: number[] = [];
  for (let i = 0; i < seconds; i++) {
    r.sample("bond", "b", "one", "device", frame.toLngLat(path(i)), i * 1000);
    drawn.push(r.current(i * 1000).get("bond")?.samples.length ?? 0);
  }
  return drawn;
}

it("draws nothing for a standing body whose device fix wanders", () => {
  // About 2 m of error, well inside the jump that would break a trail.
  const wander = (i: number): [number, number] => [
    2 * Math.cos(i * 2.4),
    2 * Math.sin(i * 2.4),
  ];
  expect(Math.max(...fixes(wander, 60))).toBe(0);
});

it("trails a walking device fix and stops soon after the walk does", () => {
  const drawn = fixes((i) => [1.4 * Math.min(i, 20), 0], 40);
  expect(Math.max(...drawn.slice(0, 4))).toBe(0);
  expect(Math.min(...drawn.slice(6, 20))).toBeGreaterThan(0);
  expect(drawn.slice(30)).toEqual(Array(10).fill(0));
});

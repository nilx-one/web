// © 2026 aiaiaiai · aiaiaiai.org
// SPDX-License-Identifier: MPL-2.0

import type { LocalPoint as XY } from "./local-frame";
import { ribbonPreset as preset } from "./ribbons";

function side([x, y]: XY, [u, v]: XY, [a, b]: XY) {
  return (u - x) * (b - y) - (v - y) * (a - x);
}
function mix(a: XY, b: XY, t: number): XY {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}
function distance(a: XY, b: XY) {
  return Math.hypot(a[0] - b[0], a[1] - b[1]);
}

// Closed exterior rings in the same local frame as the trail, oldest first.
export function facadeCurve(path: XY[], rings: XY[][]) {
  const edges = rings.flatMap((r) =>
    r.slice(1).map((b, i) => ({ a: r[i]!, b })),
  );
  if (!edges.length || edges.length > 512) return path;
  const clear = (p: XY, q: XY) =>
    !edges.some(
      ({ a, b }) =>
        Math.max(p[0], q[0]) >= Math.min(a[0], b[0]) &&
        Math.min(p[0], q[0]) <= Math.max(a[0], b[0]) &&
        Math.max(p[1], q[1]) >= Math.min(a[1], b[1]) &&
        Math.min(p[1], q[1]) <= Math.max(a[1], b[1]) &&
        side(a, b, p) * side(a, b, q) <= 0 &&
        side(p, q, a) * side(p, q, b) <= 0,
    );
  let previous: (typeof edges)[number] | undefined;
  const curve: XY[] = [];
  for (const [i, p] of path.entries()) {
    let best: number = preset.facadeRadius;
    let target = p;
    let selected;
    for (const edge of edges) {
      const { a, b } = edge;
      const len = distance(a, b);
      if (len < 0.05) continue;
      const t =
        ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) /
        (len * len);
      const foot = mix(a, b, Math.min(1, Math.max(0, t)));
      const d = distance(p, foot);
      const score = d - (previous === edge ? 0.24 : 0);
      if (score >= best || d <= preset.clearance || d >= preset.facadeRadius)
        continue;
      const fade = Math.min(1, (path.length - 1 - i) / 4);
      const weight =
        fade *
        (1 - preset.clearance / d) *
        Math.min(1, preset.facadeRadius - d);
      const candidate = mix(p, foot, weight);
      if (!clear(p, candidate)) continue;
      best = score;
      target = candidate;
      selected = edge;
    }
    previous = selected;
    const last = curve.at(-1);
    if (last && !clear(last, target)) curve.length = 0;
    curve.push(target);
  }
  return curve;
}

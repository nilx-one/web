// © 2026 aiaiaiai · aiaiaiai.org
// SPDX-License-Identifier: MPL-2.0

import { createLocalFrame, type LocalPoint } from "./local-frame";

export const ribbonPreset = {
  version: "1.0.0",
  bond: "#49baff",
  avaia: "#9559fa",
  lifetimeMs: 2600,
  spacingMeters: 0.18,
  intervalMs: 70,
  maxSamples: 32,
  maxJumpMeters: 6,
  width: 5,
  opacity: 0.64,
  facadeRadius: 4,
  clearance: 0.55,
  groundOffset: 0,
} as const;
export type Seat = "bond" | "avaia";
type Sample = { point: LocalPoint; time: number };
type Trail = { id: string; owner: string; source: string; samples: Sample[] };

export function createRibbons() {
  const trails = new Map<Seat, Trail>();
  function remove(id: string) {
    for (const [seat, trail] of trails)
      if (trail.id === id) trails.delete(seat);
  }
  function current(now: number) {
    for (const [seat, t] of trails) {
      t.samples = t.samples.filter(
        (s) => now >= s.time && now - s.time < ribbonPreset.lifetimeMs,
      );
      if (!t.samples.length) trails.delete(seat);
    }
    return trails;
  }
  function sample(
    seat: Seat,
    id: string,
    owner: string,
    source: string,
    point: LocalPoint,
    now: number,
  ) {
    const trail = current(now).get(seat);
    const last = trail?.samples.at(-1);
    if (
      !point.every(Number.isFinite) ||
      Math.abs(point[1]) > 85 ||
      Math.abs(point[0]) > 180
    ) {
      remove(id);
      return;
    }
    if (
      trail &&
      last &&
      trail.id === id &&
      trail.source === source &&
      trail.owner === owner
    ) {
      const distance = Math.hypot(
        ...createLocalFrame(...last.point).toLocal(point),
      );
      if (distance <= ribbonPreset.maxJumpMeters) {
        if (
          distance < ribbonPreset.spacingMeters ||
          now - last.time < ribbonPreset.intervalMs
        )
          return;
        trail.samples.push({ point, time: now });
        if (trail.samples.length > ribbonPreset.maxSamples)
          trail.samples.shift();
        return;
      }
    }
    remove(id);
    trails.set(seat, { id, owner, source, samples: [{ point, time: now }] });
  }
  return { sample, current, remove, clear: () => trails.clear() };
}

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
  /** A device fix proves movement only this far from where it last did: standing
   * error of about 2 m keeps any two fixes closer than this. */
  deviceMoveMeters: 4.5,
  /** How long that proof holds; walking renews it well inside this. */
  deviceMovingMs: 6000,
  width: 5,
  opacity: 0.64,
  facadeRadius: 4,
  clearance: 0.55,
  groundOffset: 0,
} as const;
export type Seat = "bond" | "avaia";
type Sample = { point: LocalPoint; time: number };
type Trail = { id: string; owner: string; source: string; samples: Sample[] };

type Device = {
  key: string;
  anchor: LocalPoint;
  last: LocalPoint;
  movingUntil: number;
};

const meters = (from: LocalPoint, to: LocalPoint) =>
  Math.hypot(...createLocalFrame(...from).toLocal(to));

export function createRibbons() {
  const trails = new Map<Seat, Trail>();
  // Outlives the drawn samples, or a walk slower than a lifetime never counts.
  const devices = new Map<Seat, Device>();
  /** Whether this device fix is part of movement rather than standing error. */
  function moving(seat: Seat, key: string, point: LocalPoint, now: number) {
    const device = devices.get(seat);
    if (
      !device ||
      device.key !== key ||
      meters(device.last, point) > ribbonPreset.maxJumpMeters
    ) {
      devices.set(seat, { key, anchor: point, last: point, movingUntil: now });
      return false;
    }
    device.last = point;
    if (meters(device.anchor, point) >= ribbonPreset.deviceMoveMeters) {
      device.anchor = point;
      device.movingUntil = now + ribbonPreset.deviceMovingMs;
    }
    return now < device.movingUntil;
  }
  function remove(id: string) {
    for (const [seat, device] of devices)
      if (device.key.startsWith(`${id}\n`)) devices.delete(seat);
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
    if (source !== "device") devices.delete(seat);
    else if (!moving(seat, `${id}\n${owner}`, point, now)) return;
    if (
      trail &&
      last &&
      trail.id === id &&
      trail.source === source &&
      trail.owner === owner
    ) {
      const distance = meters(last.point, point);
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
    for (const [other, trail] of trails)
      if (trail.id === id) trails.delete(other);
    trails.set(seat, { id, owner, source, samples: [{ point, time: now }] });
  }
  function clear() {
    trails.clear();
    devices.clear();
  }
  return { sample, current, remove, clear };
}

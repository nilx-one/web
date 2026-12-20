// © 2026 aiaiaiai · aiaiaiai.org
// SPDX-License-Identifier: MPL-2.0

import { mapMetersPerPixel } from "@nilx-one/map-contract";
import { describe, expect, it } from "vitest";

import {
  createFootprints,
  FOOTPRINT_PRESET,
  FOOTPRINT_STRIDE,
  printLengthMeters,
  printStrength,
  type FootprintObservation,
  type FootprintPreset,
  type Footprints,
} from "./footprints";
import { createLocalFrame } from "./local-frame";

const preset = FOOTPRINT_PRESET;
const world = createLocalFrame(30.5234, 50.4501);
/** The published studies' footfalls: right foot, then left half a stride on. */
const FOOTFALLS = [0.2222, 0.7222] as const;
const SPEED = 1.4;
/** One full stride of a study that steps 0.737 m, at walking speed. */
const CYCLE = (2 * 0.737) / SPEED;

interface Walk {
  readonly id?: string;
  readonly seat?: FootprintObservation["seat"];
  readonly seconds: number;
  readonly start?: number;
  readonly from?: readonly [number, number];
  /** Compass bearing walked, degrees. */
  readonly bearing?: number;
  readonly clipId?: FootprintObservation["clipId"];
  readonly reducedMotion?: boolean;
  readonly hz?: number;
}

/** Walk in a straight line at 1.4 m/s, the clip paced by the distance. */
function walk(prints: Footprints, options: Walk): number {
  const hz = options.hz ?? 60;
  const start = options.start ?? 0;
  const bearing = options.bearing ?? 90;
  const [x0, y0] = options.from ?? [0, 0];
  const dx = Math.sin((bearing * Math.PI) / 180);
  const dy = Math.cos((bearing * Math.PI) / 180);
  const frames = Math.round(options.seconds * hz);
  for (let frame = 0; frame <= frames; frame += 1) {
    const t = frame / hz;
    prints.observe(
      observation({
        id: options.id ?? "bond",
        seat: options.seat ?? "bond",
        lngLat: world.toLngLat([x0 + dx * SPEED * t, y0 + dy * SPEED * t]),
        bearingDeg: bearing,
        clipId: options.clipId ?? "walk",
        clipPhase: (t / CYCLE) % 1,
        reducedMotion: options.reducedMotion ?? false,
        timeSeconds: start + t,
      }),
    );
  }
  return start + frames / hz;
}

function observation(
  overrides: Partial<FootprintObservation>,
): FootprintObservation {
  return {
    id: "bond",
    seat: "bond",
    lngLat: world.toLngLat([0, 0]),
    groundMeters: 0,
    bearingDeg: 90,
    clipId: "walk",
    clipPhase: 0,
    footfallPhases: FOOTFALLS,
    visible: true,
    reducedMotion: false,
    timeSeconds: 0,
    ...overrides,
  };
}

interface Print {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yawDeg: number;
  readonly side: number;
  readonly birth: number;
  readonly slot: number;
  readonly seat: number;
}

/** The prints still alive at `now`, oldest first, in world metres. */
function alive(prints: Footprints, now: number): Print[] {
  const frame = prints.frame();
  if (frame === undefined) return [];
  const out: Print[] = [];
  for (let index = 0; index < prints.count(); index += 1) {
    const offset = index * FOOTPRINT_STRIDE;
    const birth = prints.prints[offset + 5]!;
    const age = now - prints.epoch() - birth;
    if (age < 0 || age >= preset.lifetimeSeconds) continue;
    const [x, y] = world.toLocal(
      frame.toLngLat([prints.prints[offset]!, prints.prints[offset + 1]!]),
    );
    out.push({
      x,
      y,
      z: prints.prints[offset + 2]!,
      yawDeg: (prints.prints[offset + 3]! * 180) / Math.PI,
      side: prints.prints[offset + 4]!,
      birth,
      slot: prints.prints[offset + 6]!,
      seat: prints.prints[offset + 7]!,
    });
  }
  return out.sort((a, b) => a.birth - b.birth);
}

describe("footprints", () => {
  it("lays one print per footfall, feet taking turns, under the hips at mid-stance", () => {
    const prints = createFootprints();
    const end = walk(prints, { seconds: 3 });
    const laid = alive(prints, end);
    // Two footfalls a stride, each laid a share of the stride after it lands.
    const expected: { at: number; side: number }[] = [];
    for (let stride = 0; stride * CYCLE < 3; stride += 1)
      for (const [foot, footfall] of FOOTFALLS.entries()) {
        const at = (stride + ((footfall + preset.midStanceShare) % 1)) * CYCLE;
        if (at > 0 && at <= 3) expected.push({ at, side: foot === 0 ? 1 : -1 });
      }
    expected.sort((a, b) => a.at - b.at);
    expect(laid).toHaveLength(expected.length);
    for (const [index, print] of laid.entries()) {
      expect(print.side).toBe(expected[index]!.side);
      expect(print.x).toBeCloseTo(SPEED * expected[index]!.at, 1);
      expect(Math.abs(print.y)).toBeLessThan(0.01);
      expect(print.birth).toBeCloseTo(expected[index]!.at, 2);
    }
  });

  it("points each print the way the body walks, toes turned a little out", () => {
    const prints = createFootprints();
    const end = walk(prints, { seconds: 2, bearing: 90 });
    const laid = alive(prints, end);
    expect(laid.length).toBeGreaterThan(1);
    for (const print of laid)
      expect(print.yawDeg).toBeCloseTo(
        90 + print.side * preset.toeOutDegrees,
        3,
      );
  });

  it("keeps each step where it was laid as the body turns a corner", () => {
    const prints = createFootprints();
    let now = walk(prints, { seconds: 2, bearing: 90 });
    const corner: [number, number] = [SPEED * 2, 0];
    now = walk(prints, {
      seconds: 2,
      bearing: 0,
      from: corner,
      start: now + 1 / 60,
    });
    const laid = alive(prints, now);
    const east = laid.filter((print) => print.y < 0.05);
    const north = laid.filter((print) => print.y >= 0.05);
    expect(east.length).toBeGreaterThan(1);
    expect(north.length).toBeGreaterThan(1);
    for (const print of north)
      expect(Math.abs(print.x - corner[0])).toBeLessThan(0.05);
  });

  it("lays nothing for a body standing, turning on the spot or under reduced motion", () => {
    for (const walkOptions of [
      { clipId: "idle" as const },
      { clipId: "turn_in_place" as const },
      { reducedMotion: true },
    ]) {
      const prints = createFootprints();
      const end = walk(prints, { seconds: 3, ...walkOptions });
      expect(alive(prints, end)).toHaveLength(0);
      expect(prints.active(end)).toBe(false);
    }
  });

  it("lays nothing across a teleport, a stall or a skipped stretch of the clip", () => {
    const jump = createFootprints();
    jump.observe(observation({ clipPhase: 0.4, timeSeconds: 0 }));
    jump.observe(
      observation({
        clipPhase: 0.6,
        lngLat: world.toLngLat([20, 0]),
        timeSeconds: 1 / 60,
      }),
    );
    expect(jump.count()).toBe(0);

    const stall = createFootprints();
    stall.observe(observation({ clipPhase: 0.4, timeSeconds: 0 }));
    stall.observe(
      observation({
        clipPhase: 0.6,
        lngLat: world.toLngLat([0.5, 0]),
        timeSeconds: 0.9,
      }),
    );
    expect(stall.count()).toBe(0);

    const skipped = createFootprints();
    skipped.observe(observation({ clipPhase: 0.0, timeSeconds: 0 }));
    skipped.observe(
      observation({
        clipPhase: 0.6,
        lngLat: world.toLngLat([0.3, 0]),
        timeSeconds: 0.1,
      }),
    );
    expect(skipped.count()).toBe(0);
  });

  it("prints nothing for a walk clip played on the spot, as a standing body's rhythm does", () => {
    const prints = createFootprints();
    for (let frame = 0; frame <= 180; frame += 1)
      prints.observe(
        observation({
          clipPhase: (frame / 60 / CYCLE) % 1,
          timeSeconds: frame / 60,
        }),
      );
    expect(alive(prints, 3)).toHaveLength(0);
  });

  it("never stacks prints of a foot that barely moves", () => {
    // Just over the slowest walk, for three seconds: a little more than a
    // metre, so each foot is laid only where it moved on from its last print.
    const prints = createFootprints();
    const speed = preset.minSpeedMetersPerSecond * 1.2;
    for (let frame = 0; frame <= 180; frame += 1)
      prints.observe(
        observation({
          lngLat: world.toLngLat([(speed * frame) / 60, 0]),
          clipPhase: (frame / 60 / CYCLE) % 1,
          timeSeconds: frame / 60,
        }),
      );
    const laid = alive(prints, 3);
    for (const side of [1, -1]) {
      const foot = laid.filter((print) => print.side === side);
      for (let index = 1; index < foot.length; index += 1)
        expect(foot[index]!.x - foot[index - 1]!.x).toBeGreaterThanOrEqual(
          preset.minStrideMeters - 1e-6,
        );
    }
  });

  it("fades a print with its age and with its distance from the body", () => {
    expect(printStrength(preset, 0, 0)).toBe(0);
    expect(printStrength(preset, preset.appearSeconds, 0)).toBeCloseTo(1, 5);
    expect(printStrength(preset, preset.lifetimeSeconds, 0)).toBe(0);
    expect(printStrength(preset, 1, preset.farMeters)).toBe(0);
    let previous = Number.POSITIVE_INFINITY;
    for (let age = 0.5; age < preset.lifetimeSeconds; age += 0.25) {
      const strength = printStrength(preset, age, 0);
      expect(strength).toBeLessThanOrEqual(previous);
      previous = strength;
    }
    previous = Number.POSITIVE_INFINITY;
    for (let distance = 0; distance <= preset.farMeters; distance += 0.5) {
      const strength = printStrength(preset, 1, distance);
      expect(strength).toBeLessThanOrEqual(previous);
      previous = strength;
    }
    // Both at once: an old print far behind is fainter than either alone.
    const both = printStrength(preset, 4, 6);
    expect(both).toBeLessThan(printStrength(preset, 4, 0));
    expect(both).toBeLessThan(printStrength(preset, 1, 6));
  });

  it("keeps the body's position for the distance fade, and drops it with the body", () => {
    const prints = createFootprints();
    const end = walk(prints, { seconds: 2 });
    expect(prints.bodies[0]).toBeCloseTo(SPEED * 2, 3);
    expect(prints.bodies[2]).toBe(1);
    prints.observe(observation({ visible: false, timeSeconds: end }));
    expect(prints.bodies[2]).toBe(0);
    expect(alive(prints, end)).toHaveLength(0);
    expect(prints.active(end)).toBe(false);
  });

  it("forgets a removed body's prints at once, and only that body's", () => {
    const prints = createFootprints();
    walk(prints, { seconds: 2, id: "bond" });
    const end = walk(prints, {
      seconds: 2,
      id: "avaia",
      seat: "avaia",
      from: [0, -6],
    });
    expect(new Set(alive(prints, end).map((print) => print.seat))).toEqual(
      new Set([0, 1]),
    );
    prints.remove("bond");
    const left = alive(prints, end);
    expect(left.length).toBeGreaterThan(0);
    expect(left.every((print) => print.seat === 1)).toBe(true);
  });

  it("starts afresh when everything is cleared, without bridging the gap", () => {
    const prints = createFootprints();
    const end = walk(prints, { seconds: 2 });
    prints.clear();
    expect(prints.count()).toBe(0);
    expect(prints.active(end)).toBe(false);
    // The first update after a clear has nothing to stride from.
    prints.observe(
      observation({
        clipPhase: 0.9,
        lngLat: world.toLngLat([SPEED * 2 + 0.05, 0]),
        timeSeconds: end + 1 / 60,
      }),
    );
    expect(prints.count()).toBe(0);
  });

  it("keeps only the newest prints once the store is full", () => {
    const small: FootprintPreset = { ...preset, maxPrints: 6 };
    const prints = createFootprints({ preset: small });
    const end = walk(prints, { seconds: 5 });
    expect(prints.count()).toBe(6);
    const laid = alive(prints, end);
    expect(laid).toHaveLength(6);
    // The six kept are the six most recent footfalls.
    for (const print of laid)
      expect(print.x).toBeGreaterThan(SPEED * 5 - 6 * 0.75);
  });

  it("leaves no prints for bodies beyond its slots", () => {
    const prints = createFootprints({ preset: { ...preset, maxBodies: 1 } });
    walk(prints, { seconds: 2, id: "bond" });
    const end = walk(prints, {
      seconds: 2,
      id: "avaia",
      seat: "avaia",
      from: [0, -6],
    });
    expect(alive(prints, end).every((print) => print.seat === 0)).toBe(true);
    expect(prints.stats(end).bodies).toBe(1);
  });

  it("moves its frame with a far body and keeps every print where it lay", () => {
    const prints = createFootprints();
    const end = walk(prints, { seconds: 2 });
    const before = alive(prints, end);
    const firstFrame = prints.frame();
    prints.observe(
      observation({
        id: "far",
        lngLat: world.toLngLat([1_500, 0]),
        timeSeconds: end,
      }),
    );
    expect(prints.frame()).not.toBe(firstFrame);
    const after = alive(prints, end);
    expect(after).toHaveLength(before.length);
    for (const [index, print] of after.entries()) {
      expect(print.x).toBeCloseTo(before[index]!.x, 2);
      expect(print.y).toBeCloseTo(before[index]!.y, 2);
    }
  });

  it("stands each print on the ground the body stood on", () => {
    const prints = createFootprints();
    for (let frame = 0; frame <= 120; frame += 1)
      prints.observe(
        observation({
          lngLat: world.toLngLat([(SPEED * frame) / 60, 0]),
          groundMeters: 7.5,
          clipPhase: (frame / 60 / CYCLE) % 1,
          timeSeconds: frame / 60,
        }),
      );
    const laid = alive(prints, 2);
    expect(laid.length).toBeGreaterThan(0);
    for (const print of laid)
      expect(print.z).toBeCloseTo(7.5 + preset.groundOffsetMeters, 4);
  });

  it("stays active while a print can be seen, and not after", () => {
    const prints = createFootprints();
    const end = walk(prints, { seconds: 2 });
    expect(prints.active(end)).toBe(true);
    expect(prints.active(end + preset.lifetimeSeconds + 0.1)).toBe(false);
  });

  it("reports exactly the prints it wrote since it was last asked", () => {
    const prints = createFootprints();
    expect(prints.takeDirty()).toBeUndefined();
    walk(prints, { seconds: 2 });
    const dirty = prints.takeDirty();
    expect(dirty).toEqual({ start: 0, count: prints.count() });
    expect(prints.takeDirty()).toBeUndefined();
  });

  it("draws a print a little larger than life, and never too small to see", () => {
    const close = printLengthMeters(preset, 22, 50.45);
    expect(close).toBeCloseTo(preset.lifeLengthMeters * preset.exaggeration, 5);
    const street = printLengthMeters(preset, 18.5, 50.45);
    expect(street).toBeCloseTo(
      preset.minPixels * mapMetersPerPixel(50.45, 18.5),
      5,
    );
    expect(printLengthMeters(preset, 10, 50.45)).toBe(preset.maxLengthMeters);
  });
});

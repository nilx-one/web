// © 2026 aiaiaiai · aiaiaiai.org
// SPDX-License-Identifier: MPL-2.0

import { describe, expect, it } from "vitest";

import {
  createLocalFrame,
  facadeRing,
  type FacadeRing,
  type LocalPoint,
} from "./facade-edges";
import {
  createMovementRibbons,
  MOVEMENT_RIBBON_PRESET,
  ribbonIndices,
  ribbonPointCapacity,
  ribbonVertexCapacity,
  type FacadeSource,
  type RibbonObservation,
} from "./movement-ribbon";

const preset = MOVEMENT_RIBBON_PRESET;
const world = createLocalFrame(30.5234, 50.4501);
/** A long wall along the north side of an east-west street, 6 m off it. */
const northWall = (frame = world): FacadeRing =>
  facadeRing(
    (
      [
        [-200, 6],
        [200, 6],
        [200, 30],
        [-200, 30],
      ] satisfies LocalPoint[]
    ).map((point) => world.toLngLat(point)),
    frame,
  )!;
const walls: FacadeSource = (_point, frame) => [northWall(frame)];
const openSquare: FacadeSource = () => [];
const noData: FacadeSource = () => undefined;

function buffers() {
  const capacity = ribbonVertexCapacity(preset);
  return {
    positions: new Float32Array(capacity * 3),
    data: new Float32Array(capacity * 4),
  };
}

/** The drawn vertices of the written ribbons, in world metres. */
function drawn(ribbons: ReturnType<typeof createMovementRibbons>, now: number) {
  const out = buffers();
  const written = ribbons.write(out, now);
  const frame = ribbons.frame()!;
  const offset = world.toLocal(frame.toLngLat([0, 0]));
  const vertices: { x: number; y: number; z: number; alpha: number }[] = [];
  for (let vertex = 0; vertex < out.positions.length / 3; vertex += 1) {
    const alpha = out.data[vertex * 4 + 2]!;
    if (alpha <= 0) continue;
    vertices.push({
      x: out.positions[vertex * 3]! + offset[0],
      y: out.positions[vertex * 3 + 1]! + offset[1],
      z: out.positions[vertex * 3 + 2]!,
      alpha,
    });
  }
  return { written, vertices, out };
}

/** Walk east along y = 0 at 1.4 m/s, 30 updates a second. */
function walk(
  ribbons: ReturnType<typeof createMovementRibbons>,
  options: {
    from?: number;
    seconds: number;
    start?: number;
    id?: string;
    role?: RibbonObservation["role"];
    reducedMotion?: boolean;
    y?: number;
  },
): { time: number; x: number } {
  let time = options.start ?? 0;
  let x = options.from ?? 0;
  for (let step = 0; step < Math.round(options.seconds * 30); step += 1) {
    time += 1 / 30;
    x += 1.4 / 30;
    ribbons.observe({
      id: options.id ?? "bond",
      role: options.role ?? "bond",
      lngLat: world.toLngLat([x, options.y ?? 0]),
      groundMeters: 0,
      visible: true,
      reducedMotion: options.reducedMotion ?? false,
      timeSeconds: time,
    });
  }
  return { time, x };
}

describe("movement ribbons", () => {
  it("draw nothing for a body that stands still, however often it is sent", () => {
    const ribbons = createMovementRibbons({ facades: walls });
    for (let step = 0; step < 90; step += 1) {
      ribbons.observe({
        id: "bond",
        role: "bond",
        lngLat: world.toLngLat([0, 0]),
        groundMeters: 0,
        visible: true,
        reducedMotion: false,
        timeSeconds: step / 30,
      });
    }
    expect(ribbons.stats().samples).toBeLessThanOrEqual(1);
    expect(drawn(ribbons, 3).written).toBe(0);
  });

  it("lay samples a spacing apart behind a walking body, never more than the cap", () => {
    const ribbons = createMovementRibbons({ facades: walls });
    walk(ribbons, { seconds: 2 });
    // 2.8 m walked: at least one sample per spacing, at most one per interval.
    expect(ribbons.stats().samples).toBeGreaterThanOrEqual(
      Math.floor(2.8 / preset.sampleSpacingMeters),
    );
    expect(ribbons.stats().samples).toBeLessThanOrEqual(
      Math.ceil(2 / preset.sampleIntervalSeconds) + 1,
    );
    const long = createMovementRibbons({
      facades: walls,
      preset: { ...preset, lifetimeSeconds: 120 },
    });
    walk(long, { seconds: 60 });
    expect(long.stats().samples).toBe(preset.maxSamples);
  });

  it("drift toward the nearest wall and stand a little way off it", () => {
    const ribbons = createMovementRibbons({ facades: walls });
    const { time, x } = walk(ribbons, { seconds: 8 });
    const { vertices } = drawn(ribbons, time);
    // Well behind the body the ribbon has crossed toward the wall at y = 6,
    // and never reaches into it.
    const behind = vertices.filter((vertex) => vertex.x < x - 4);
    expect(behind.length).toBeGreaterThan(0);
    expect(Math.max(...behind.map((vertex) => vertex.y))).toBeGreaterThan(3.5);
    expect(Math.max(...vertices.map((vertex) => vertex.y))).toBeLessThan(6);
    // It leans up the wall: the far edge rises, but stays near the ground.
    expect(Math.max(...vertices.map((vertex) => vertex.z))).toBeLessThan(
      preset.groundOffsetMeters + preset.liftMeters + preset.widthMeters,
    );
    // Right at the feet it is still on the walking line.
    const head = vertices.filter((vertex) => vertex.x > x - 0.6);
    expect(Math.max(...head.map((vertex) => Math.abs(vertex.y)))).toBeLessThan(
      preset.widthMeters,
    );
  });

  it("sway and dissolve in an open square", () => {
    const ribbons = createMovementRibbons({ facades: openSquare });
    const { time } = walk(ribbons, { seconds: 6 });
    const { vertices } = drawn(ribbons, time);
    expect(vertices.length).toBeGreaterThan(0);
    // Drifting freely, a little way either side, not to any wall.
    expect(
      Math.max(...vertices.map((vertex) => Math.abs(vertex.y))),
    ).toBeLessThan(preset.freeSwayMeters + preset.widthMeters);
    // It fades sooner than a ribbon on a wall.
    walk(ribbons, { seconds: 0, start: time });
    ribbons.advance(
      time + preset.lifetimeSeconds * preset.freeLifetimeFactor + 0.1,
    );
    expect(ribbons.active()).toBe(false);
  });

  it("stay a plain short ribbon on the walking line without building data", () => {
    const ribbons = createMovementRibbons({ facades: noData });
    const { time, x } = walk(ribbons, { seconds: 6 });
    const { vertices } = drawn(ribbons, time);
    expect(vertices.length).toBeGreaterThan(0);
    expect(
      Math.max(...vertices.map((vertex) => Math.abs(vertex.y))),
    ).toBeLessThan(preset.widthMeters / 2 + 1e-3);
    // Short: what is older than its lifetime is gone.
    const tail = Math.min(...vertices.map((vertex) => vertex.x));
    expect(x - tail).toBeLessThan(1.4 * preset.plainLifetimeSeconds + 0.5);
  });

  it("fade after a stop and leave nothing behind", () => {
    const ribbons = createMovementRibbons({ facades: walls });
    const { time } = walk(ribbons, { seconds: 4 });
    ribbons.advance(time + 1);
    expect(ribbons.active()).toBe(true);
    ribbons.advance(time + preset.lifetimeSeconds + 0.1);
    expect(ribbons.active()).toBe(false);
    expect(drawn(ribbons, time + preset.lifetimeSeconds + 0.1).written).toBe(0);
  });

  it("start over on a jump instead of drawing a blade across it", () => {
    const ribbons = createMovementRibbons({ facades: walls });
    const { time, x } = walk(ribbons, { seconds: 4 });
    const before = ribbons.stats().samples;
    expect(before).toBeGreaterThan(4);
    walk(ribbons, { from: x + 120, start: time, seconds: 1 / 30 });
    expect(ribbons.stats().samples).toBe(1);
    // A fast but continuous step is a jump too.
    const fast = createMovementRibbons({ facades: walls });
    walk(fast, { seconds: 2 });
    fast.observe({
      id: "bond",
      role: "bond",
      lngLat: world.toLngLat([20, 0]),
      groundMeters: 0,
      visible: true,
      reducedMotion: false,
      timeSeconds: 2.05,
    });
    expect(fast.stats().samples).toBe(1);
  });

  it("fill in a fix that lands a few metres on, so the ribbon stays a curve", () => {
    const ribbons = createMovementRibbons({ facades: walls });
    const observe = (x: number, time: number) =>
      ribbons.observe({
        id: "bond",
        role: "bond",
        lngLat: world.toLngLat([x, 0]),
        groundMeters: 0,
        visible: true,
        reducedMotion: false,
        timeSeconds: time,
      });
    observe(0, 0);
    // A location fix four metres on, three seconds later; smoothing settles.
    for (let step = 0; step < 30; step += 1) observe(4, 3 + step / 30);
    expect(ribbons.stats().samples).toBeGreaterThanOrEqual(5);
  });

  it("stop growing while hidden and start afresh when drawn again", () => {
    const ribbons = createMovementRibbons({ facades: walls });
    const { time, x } = walk(ribbons, { seconds: 3 });
    const hidden = (at: number, x: number) =>
      ribbons.observe({
        id: "bond",
        role: "bond",
        lngLat: world.toLngLat([x, 0]),
        groundMeters: 0,
        visible: false,
        reducedMotion: false,
        timeSeconds: at,
      });
    const count = ribbons.stats().samples;
    hidden(time + 0.5, x + 0.7);
    hidden(time + 1, x + 1.4);
    expect(ribbons.stats().samples).toBe(count);
    // Shown again elsewhere: the old ribbon is not joined to the new one.
    walk(ribbons, { from: x + 3, start: time + 1.2, seconds: 1 / 30 });
    expect(ribbons.stats().samples).toBe(1);
  });

  it("keep a short still trace for reduced motion, gone soon after a stop", () => {
    const ribbons = createMovementRibbons({ facades: walls });
    const { time, x } = walk(ribbons, { seconds: 6, reducedMotion: true });
    const { vertices } = drawn(ribbons, time);
    const tail = Math.min(...vertices.map((vertex) => vertex.x));
    expect(x - tail).toBeLessThanOrEqual(preset.reducedTraceMeters + 0.2);
    // Not drawn toward the wall.
    expect(
      Math.max(...vertices.map((vertex) => Math.abs(vertex.y))),
    ).toBeLessThan(preset.widthMeters / 2 + 1e-3);
    ribbons.advance(time + preset.reducedLingerSeconds + 0.05);
    expect(ribbons.active()).toBe(false);
  });

  it("keep at most the capped number of ribbons, dropping the longest unseen", () => {
    const ribbons = createMovementRibbons({ facades: walls });
    let time = 0;
    for (let index = 0; index < preset.maxRibbons + 2; index += 1) {
      ({ time } = walk(ribbons, {
        id: `body-${index}`,
        y: index,
        start: time,
        seconds: 0.5,
      }));
    }
    expect(ribbons.stats().ribbons).toBe(preset.maxRibbons);
    expect(drawn(ribbons, time).written).toBeLessThanOrEqual(preset.maxRibbons);
  });

  it("start a new frame, and drop every ribbon, a long way from the last", () => {
    const ribbons = createMovementRibbons({ facades: walls });
    walk(ribbons, { seconds: 2 });
    const first = ribbons.frame();
    walk(ribbons, {
      id: "avaia",
      role: "avaia",
      from: 5_000,
      start: 2,
      seconds: 1 / 30,
    });
    expect(ribbons.frame()).not.toBe(first);
    expect(ribbons.stats().ribbons).toBe(1);
  });

  it("colour each ribbon by role and never write a non-finite vertex", () => {
    const ribbons = createMovementRibbons({ facades: walls });
    walk(ribbons, { seconds: 3 });
    walk(ribbons, { id: "avaia", role: "avaia", y: -4, seconds: 3 });
    const { out, written } = drawn(ribbons, 6);
    expect(written).toBe(2);
    const roles = new Set<number>();
    for (let vertex = 0; vertex < out.data.length / 4; vertex += 1) {
      if (out.data[vertex * 4 + 2]! > 0) roles.add(out.data[vertex * 4 + 3]!);
    }
    expect([...roles].sort()).toEqual([0, 1]);
    expect(out.positions.every(Number.isFinite)).toBe(true);
    expect(out.data.every(Number.isFinite)).toBe(true);
  });

  it("clear one ribbon or all of them at once", () => {
    const ribbons = createMovementRibbons({ facades: walls });
    walk(ribbons, { seconds: 2 });
    walk(ribbons, { id: "avaia", role: "avaia", seconds: 2 });
    ribbons.remove("bond");
    expect(ribbons.stats().ribbons).toBe(1);
    ribbons.clear();
    expect(ribbons.active()).toBe(false);
  });
});

describe("ribbon buffers", () => {
  it("index every slot as a strip of quads within its own range", () => {
    const indices = ribbonIndices(preset);
    const points = ribbonPointCapacity(preset);
    expect(indices.length).toBe(preset.maxRibbons * (points - 1) * 6);
    expect(Math.max(...indices)).toBe(ribbonVertexCapacity(preset) - 1);
  });

  it("collapse unused points onto the last drawn one, so nothing stray is drawn", () => {
    const ribbons = createMovementRibbons({ facades: walls });
    walk(ribbons, { seconds: 2 });
    const { out } = drawn(ribbons, 2);
    const points = ribbonPointCapacity(preset);
    // The second slot is empty: every vertex sits at the origin, unlit.
    for (let point = points; point < points * 2; point += 1) {
      for (let side = 0; side < 2; side += 1) {
        const vertex = point * 2 + side;
        expect(out.data[vertex * 4 + 2]).toBe(0);
        expect(out.positions[vertex * 3]).toBe(0);
      }
    }
    // The first slot's tail repeats its last lit pair.
    const last = out.positions.slice(
      (points * 2 - 2) * 3,
      (points * 2 - 2) * 3 + 3,
    );
    const before = out.positions.slice(
      (points * 2 - 4) * 3,
      (points * 2 - 4) * 3 + 3,
    );
    expect([...last]).toEqual([...before]);
  });
});

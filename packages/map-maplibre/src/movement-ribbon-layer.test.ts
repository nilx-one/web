// © 2026 aiaiaiai · aiaiaiai.org
// SPDX-License-Identifier: MPL-2.0

import type { AvatarHandle } from "@nilx-one/map-contract";
import { describe, expect, it, vi } from "vitest";

import { createLocalFrame, type LocalPoint } from "./facade-edges";
import {
  createFacadeCache,
  createMovementRibbonLayer,
  MOVEMENT_RIBBON_LAYER_ID,
  type FootprintSource,
} from "./movement-ribbon-layer";

const frame = createLocalFrame(30.5234, 50.4501);
const square = (x: number, y: number) =>
  (
    [
      [x, y],
      [x + 10, y],
      [x + 10, y + 10],
      [x, y + 10],
      [x, y],
    ] satisfies LocalPoint[]
  ).map((point) => frame.toLngLat(point));

describe("facade cache", () => {
  it("reads the footprints once while the body stays inside the box", () => {
    let now = 0;
    const footprints = vi.fn<FootprintSource>(() => [[square(0, 6)]]);
    const facades = createFacadeCache(footprints, () => now);
    expect(facades([0, 0], frame, 14)).toHaveLength(1);
    now = 1;
    facades([20, 0], frame, 14);
    expect(footprints).toHaveBeenCalledTimes(1);
    // Far enough to leave the box: read again around the new point.
    facades([80, 0], frame, 14);
    expect(footprints).toHaveBeenCalledTimes(2);
    // And again once the read is stale, to pick up tiles that came late.
    now = 10;
    facades([80, 0], frame, 14);
    expect(footprints).toHaveBeenCalledTimes(3);
  });

  it("reads a box around the point, in degrees", () => {
    const footprints = vi.fn<FootprintSource>(() => []);
    createFacadeCache(footprints, () => 0)([0, 0], frame, 14);
    const bounds = footprints.mock.calls[0]![0];
    const [west, south] = frame.toLocal([bounds.west, bounds.south]);
    const [east, north] = frame.toLocal([bounds.east, bounds.north]);
    expect(west).toBeCloseTo(-90, 3);
    expect(south).toBeCloseTo(-90, 3);
    expect(east).toBeCloseTo(90, 3);
    expect(north).toBeCloseTo(90, 3);
  });

  it("joins the same building read from two tiles into one", () => {
    const facades = createFacadeCache(
      () => [[square(0, 6)], [square(0, 6)], [square(30, 6)]],
      () => 0,
    );
    expect(facades([0, 0], frame, 14)).toHaveLength(2);
  });

  it("treats unreadable building data as none at all", () => {
    const facades = createFacadeCache(
      () => {
        throw new Error("source gone mid-swap");
      },
      () => 0,
    );
    expect(facades([0, 0], frame, 14)).toBeUndefined();
    expect(
      createFacadeCache(
        () => undefined,
        () => 0,
      )([0, 0], frame, 14),
    ).toBeUndefined();
  });
});

function host() {
  const listeners = new Set<() => void>();
  return {
    visibilityState: "visible" as DocumentVisibilityState,
    listeners,
    addEventListener: (_type: string, listener: () => void) =>
      listeners.add(listener),
    removeEventListener: (_type: string, listener: () => void) =>
      listeners.delete(listener),
  };
}

function body(x: number, overrides: Partial<AvatarHandle> = {}): AvatarHandle {
  return {
    id: "bond",
    modelId: "eva-study",
    lngLat: frame.toLngLat([x, 0]),
    bearingDeg: 90,
    clipId: "walk",
    clipPhase: 0,
    scale: 1,
    visible: true,
    movementRibbon: "bond",
    ...overrides,
  };
}

function walking(
  layer: ReturnType<typeof createMovementRibbonLayer>,
  clock: { now: number },
) {
  for (let step = 0; step < 60; step += 1) {
    clock.now += 1_000 / 30;
    layer.observe(body((step * 1.4) / 30));
  }
}

describe("movement ribbon layer", () => {
  it("is a 3D custom layer of its own", () => {
    const layer = createMovementRibbonLayer({
      document: host() as unknown as Document,
    });
    expect(layer.id).toBe(MOVEMENT_RIBBON_LAYER_ID);
    expect(layer.type).toBe("custom");
    expect(layer.renderingMode).toBe("3d");
    layer.dispose();
  });

  it("traces only bodies that opt in, and clears one that stops opting in", () => {
    const clock = { now: 0 };
    const layer = createMovementRibbonLayer({
      now: () => clock.now,
      document: host() as unknown as Document,
    });
    const { movementRibbon: _none, ...plain } = body(0);
    layer.observe(plain);
    expect(layer.stats().ribbons).toBe(0);
    walking(layer, clock);
    expect(layer.active()).toBe(true);
    layer.observe(plain);
    expect(layer.active()).toBe(false);
    layer.dispose();
  });

  it("drops every ribbon when the host is hidden, and keeps none to bring back", () => {
    const clock = { now: 0 };
    const page = host();
    const layer = createMovementRibbonLayer({
      now: () => clock.now,
      document: page as unknown as Document,
    });
    walking(layer, clock);
    expect(layer.active()).toBe(true);
    page.visibilityState = "hidden";
    for (const listener of page.listeners) listener();
    expect(layer.active()).toBe(false);
    page.visibilityState = "visible";
    for (const listener of page.listeners) listener();
    expect(layer.active()).toBe(false);
    layer.dispose();
    expect(page.listeners.size).toBe(0);
  });

  it("clears what it traced when the map takes it away, as a style swap does", () => {
    const clock = { now: 0 };
    const layer = createMovementRibbonLayer({
      now: () => clock.now,
      document: host() as unknown as Document,
    });
    walking(layer, clock);
    layer.onRemove?.({} as never, {} as never);
    expect(layer.active()).toBe(false);
    layer.dispose();
  });

  it("removes a body's ribbon with the body", () => {
    const clock = { now: 0 };
    const layer = createMovementRibbonLayer({
      now: () => clock.now,
      document: host() as unknown as Document,
    });
    walking(layer, clock);
    layer.remove("bond");
    expect(layer.stats().ribbons).toBe(0);
    layer.dispose();
  });

  it("ignores everything once disposed", () => {
    const clock = { now: 0 };
    const layer = createMovementRibbonLayer({
      now: () => clock.now,
      document: host() as unknown as Document,
    });
    layer.dispose();
    walking(layer, clock);
    expect(layer.stats().ribbons).toBe(0);
  });
});

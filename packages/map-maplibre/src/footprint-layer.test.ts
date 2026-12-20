// © 2026 aiaiaiai · aiaiaiai.org
// SPDX-License-Identifier: MPL-2.0

import type { AvatarHandle } from "@nilx-one/map-contract";
import { describe, expect, it } from "vitest";

import {
  canvasColour,
  createFootprintLayer,
  createFootprintMaterial,
  FOOTPRINT_LAYER_ID,
} from "./footprint-layer";
import { FOOTPRINT_PRESET } from "./footprints";
import { createLocalFrame } from "./local-frame";

const frame = createLocalFrame(30.5234, 50.4501);
const CYCLE = (2 * 0.737) / 1.4;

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

function body(t: number, overrides: Partial<AvatarHandle> = {}): AvatarHandle {
  return {
    id: "bond",
    modelId: "eva-study",
    lngLat: frame.toLngLat([1.4 * t, 0]),
    bearingDeg: 90,
    clipId: "walk",
    clipPhase: (t / CYCLE) % 1,
    scale: 1,
    visible: true,
    footprints: { seat: "bond", footfallPhases: [0.2222, 0.7222] },
    ...overrides,
  };
}

/** Two seconds of walking, sixty updates a second, on the layer's clock. */
function walking(
  layer: ReturnType<typeof createFootprintLayer>,
  clock: { now: number },
  overrides: Partial<AvatarHandle> = {},
) {
  for (let frame = 0; frame <= 120; frame += 1) {
    clock.now = (frame * 1_000) / 60;
    layer.observe(body(frame / 60, overrides));
  }
}

function layerWith(clock: { now: number }, page = host()) {
  return createFootprintLayer({
    now: () => clock.now,
    document: page as unknown as Document,
  });
}

describe("footprint layer", () => {
  it("is a 3D custom layer of its own", () => {
    const layer = layerWith({ now: 0 });
    expect(layer.id).toBe(FOOTPRINT_LAYER_ID);
    expect(layer.type).toBe("custom");
    expect(layer.renderingMode).toBe("3d");
    layer.dispose();
  });

  it("prints only bodies that opt in, and clears one that stops opting in", () => {
    const clock = { now: 0 };
    const layer = layerWith(clock);
    const plainly = (t: number): AvatarHandle => {
      const { footprints: _none, ...plain } = body(t);
      return plain;
    };
    for (let frame = 0; frame <= 120; frame += 1) {
      clock.now = (frame * 1_000) / 60;
      layer.observe(plainly(frame / 60));
    }
    expect(layer.stats().prints).toBe(0);
    walking(layer, clock);
    expect(layer.stats().prints).toBeGreaterThan(2);
    expect(layer.active()).toBe(true);
    layer.observe(plainly(2));
    expect(layer.stats().prints).toBe(0);
    expect(layer.active()).toBe(false);
    layer.dispose();
  });

  it("lays nothing for a body under reduced motion", () => {
    const clock = { now: 0 };
    const layer = layerWith(clock);
    walking(layer, clock, { reducedMotion: true });
    expect(layer.stats().prints).toBe(0);
    layer.dispose();
  });

  it("drops every print when the host is hidden, and keeps none to bring back", () => {
    const clock = { now: 0 };
    const page = host();
    const layer = layerWith(clock, page);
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

  it("clears what it printed when the map takes it away, as a style swap does", () => {
    const clock = { now: 0 };
    const layer = layerWith(clock);
    walking(layer, clock);
    layer.onRemove?.({} as never, {} as never);
    expect(layer.active()).toBe(false);
    layer.dispose();
  });

  it("removes a body's prints with the body, and a hidden body's at once", () => {
    const clock = { now: 0 };
    const layer = layerWith(clock);
    walking(layer, clock);
    layer.remove("bond");
    expect(layer.stats().prints).toBe(0);
    walking(layer, clock);
    layer.observe({ ...body(2), visible: false });
    expect(layer.stats().prints).toBe(0);
    layer.dispose();
  });

  it("lets every print fade out on its own", () => {
    const clock = { now: 0 };
    const layer = layerWith(clock);
    walking(layer, clock);
    expect(layer.active()).toBe(true);
    clock.now += FOOTPRINT_PRESET.lifetimeSeconds * 1_000;
    expect(layer.active()).toBe(false);
    layer.dispose();
  });

  it("ignores everything once disposed", () => {
    const clock = { now: 0 };
    const layer = layerWith(clock);
    layer.dispose();
    walking(layer, clock);
    expect(layer.stats().prints).toBe(0);
  });

  it("paints the palette's own colours, not their linear-light versions", () => {
    const violet = canvasColour(0x7f52ee);
    expect(violet.x).toBeCloseTo(0x7f / 255, 6);
    expect(violet.y).toBeCloseTo(0x52 / 255, 6);
    expect(violet.z).toBeCloseTo(0xee / 255, 6);
  });

  it("draws every print in one pass over the depth the buildings left", () => {
    const material = createFootprintMaterial(
      {
        uTime: { value: 0 },
        uLength: { value: 0.42 },
        uLateral: { value: 0.34 },
        uLife: { value: 7 },
        uHold: { value: 0.3 },
        uAppear: { value: 0.14 },
        uNear: { value: 1.5 },
        uFar: { value: 10 },
        uBodies: { value: new Float32Array(24) },
        uOpacity: { value: 0.8 },
        uGlow: { value: 0 },
        uBond: { value: canvasColour(0x2f9be8) },
        uAvaia: { value: canvasColour(0x7f52ee) },
      },
      6,
    );
    expect(material.transparent).toBe(true);
    expect(material.depthTest).toBe(true);
    expect(material.depthWrite).toBe(false);
    expect(material.defines).toEqual({ MAX_BODIES: 6 });
    // No texture of any kind: the sole is drawn from distance fields.
    expect(
      Object.values(material.uniforms).some(
        (uniform) => (uniform.value as { isTexture?: boolean })?.isTexture,
      ),
    ).toBe(false);
    material.dispose();
  });
});

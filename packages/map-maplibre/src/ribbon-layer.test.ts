// © 2026 aiaiaiai · aiaiaiai.org
// SPDX-License-Identifier: MPL-2.0

import { expect, it, vi, afterEach } from "vitest";
import type { Map as LibreMap } from "maplibre-gl";
import { createRibbonLayer } from "./ribbon-layer";

afterEach(() => {
  vi.useRealTimers();
});
it("draws below buildings, clears access loss and never restores a hidden trail", () => {
  vi.useFakeTimers();
  let mounted = false;
  const map = {
    getStyle: () => ({ layers: [{ id: "buildings" }, { type: "symbol" }] }),
    getSource: () => (mounted ? { setData: vi.fn() } : undefined),
    getLayer: () => mounted,
    addSource: vi.fn(),
    addLayer: vi.fn(() => {
      mounted = true;
    }),
    removeLayer: () => {
      mounted = false;
    },
    removeSource: vi.fn(),
  };
  const layer = createRibbonLayer(map as unknown as LibreMap, () => []);
  const move = (lng: number, visible = true) =>
    layer.observe({
      id: "body",
      subscriptionSubject: "owner",
      visible,
      footprints: { seat: "bond", footfallPhases: [0.22, 0.72] },
      modelId: "adam-study",
      bearingDeg: 0,
      clipId: "walk",
      clipPhase: 0,
      scale: 1,
      ribbonSource: "stance",
      lngLat: [lng, 50],
    });
  try {
    move(30);
    vi.advanceTimersByTime(100);
    expect(mounted).toBe(false);
    move(30.00001);
    vi.advanceTimersByTime(100);
    expect(map.addLayer).toHaveBeenCalledWith(
      expect.objectContaining({ type: "line" }),
      "buildings",
    );
    move(30, false);
    expect(mounted).toBe(false);
    move(30);
    vi.advanceTimersByTime(100);
    move(30.00001);
    vi.advanceTimersByTime(100);
    expect(mounted).toBe(true);
    document.dispatchEvent(new Event("visibilitychange"));
    expect(mounted).toBe(false);
    vi.advanceTimersByTime(3000);
    expect(mounted).toBe(false);
  } finally {
    layer.dispose();
  }
  expect(vi.getTimerCount()).toBe(0);
});

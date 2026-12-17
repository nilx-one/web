// © 2026 aiaiaiai · aiaiaiai.org
// SPDX-License-Identifier: MPL-2.0

import { MAP_BODY_HANDOVER_ZOOM } from "@nilx-one/map-contract";
import type {
  FilterSpecification,
  Map as MapLibreMap,
  MapOptions,
} from "maplibre-gl";
import { describe, expect, it, vi } from "vitest";

import {
  MOTHERLAND_MONUMENT_LOCATION,
  MOTHERLAND_PEDESTAL_HEIGHT_METERS,
  MOTHERLAND_TERRACE_COLORS,
  MOTHERLAND_TERRACES,
  withoutMotherland,
  withoutMotherlandTerraces,
} from "./monument-site";
import { tileBounds, type TileId } from "./road-tiles";

import {
  MOTHERLAND_TERRACE_LAYER_ID,
  BUILDING_DEFAULT_HEIGHT_METERS,
  BUILDING_EXTRUSION_LAYER_ID,
  FOG_MARKS_FILL_LAYER_ID,
  FOG_MARKS_OUTLINE_LAYER_ID,
  FOG_MARKS_SOURCE_ID,
  MAP_BOOTSTRAP_CAMERA,
  MAP_CAMERA_TRANSITION_MS,
  MAP_OPENING_FLIGHT_MS,
  MAP_STYLE_URL,
  MAP_STYLE_URLS,
  TAP_FEEDBACK_COLORS,
  SETTLE_MIN_INTERVAL_MS,
  TAP_FEEDBACK_FADE_MS,
  TAP_FEEDBACK_LIFETIME_MS,
  TERRAIN_EXAGGERATION,
  TERRAIN_SOURCE_ID,
  OBSERVED_POSITION_ACCURACY_LAYER_ID,
  OBSERVED_POSITION_CELL_LAYER_ID,
  OBSERVED_POSITION_CELL_OUTLINE_LAYER_ID,
  OBSERVED_POSITION_EDGE_LAYER_ID,
  OBSERVED_POSITION_POINT_LAYER_ID,
  OBSERVED_POSITION_SOURCE_ID,
  PINNED_LANDMARKS_GLOW_LAYER_ID,
  PINNED_LANDMARKS_POINT_LAYER_ID,
  PINNED_LANDMARKS_SOURCE_ID,
  createMapLibreRenderer,
  resolvePmtilesProtocolUrl,
  type MapLabelMarker,
  type MapLabelBodyPreview,
  type MapLabelMarkerFactory,
  XPING_BEACON_CLASS,
} from "./index";

type FakeListener = (event: {
  readonly error?: unknown;
  readonly originalEvent?: unknown;
}) => void;

interface FakeCamera {
  center: [number, number];
  zoom: number;
  bearing: number;
  pitch: number;
}

interface FakeMap {
  readonly on: (event: string, listener: FakeListener) => FakeMap;
  readonly once: (event: string, listener: FakeListener) => FakeMap;
  readonly remove: ReturnType<typeof vi.fn>;
  readonly setFilter: ReturnType<typeof vi.fn>;
  readonly jumpTo: ReturnType<typeof vi.fn>;
  readonly easeTo: ReturnType<typeof vi.fn>;
  readonly flyTo: ReturnType<typeof vi.fn>;
  readonly resize: ReturnType<typeof vi.fn>;
  readonly triggerRepaint: ReturnType<typeof vi.fn>;
  readonly setStyle: ReturnType<typeof vi.fn>;
  readonly addSource: ReturnType<typeof vi.fn>;
  readonly removeSource: ReturnType<typeof vi.fn>;
  readonly addLayer: ReturnType<typeof vi.fn>;
  readonly removeLayer: ReturnType<typeof vi.fn>;
  readonly setPaintProperty: ReturnType<typeof vi.fn>;
  readonly setLayoutProperty: ReturnType<typeof vi.fn>;
  readonly setTerrain: ReturnType<typeof vi.fn>;
  readonly getSource: (id: string) => unknown;
  readonly getLayer: (id: string) => unknown;
  readonly getCenter: () => { lng: number; lat: number };
  readonly getZoom: () => number;
  readonly getCanvas: () => HTMLCanvasElement;
  /** A projection that is linear in degrees: enough to place a body on screen. */
  readonly project: (lngLat: [number, number]) => { x: number; y: number };
  readonly getBearing: () => number;
  readonly getPitch: () => number;
  readonly camera: FakeCamera;
  readonly sources: Map<string, { setData: ReturnType<typeof vi.fn> }>;
  readonly layers: Map<string, Record<string, unknown>>;
  readonly paint: Map<string, unknown>;
  readonly layout: Map<string, unknown>;
  emit(
    event: string,
    payload?: {
      error?: unknown;
      originalEvent?: unknown;
      point?: { x: number; y: number };
      lngLat?: { lng: number; lat: number };
      tile?: unknown;
      source?: { type?: string };
    },
  ): void;
  /** A style swap discards everything the renderer added, as MapLibre does. */
  reloadStyle(): void;
}

function makeFakeMap(): FakeMap {
  const listeners = new Map<string, FakeListener[]>();
  const sources = new Map<string, { setData: ReturnType<typeof vi.fn> }>();
  const layers = new Map<string, Record<string, unknown>>();
  const paint = new Map<string, unknown>();
  const layout = new Map<string, unknown>();
  const camera: FakeCamera = {
    center: [30.5234, 50.4501],
    zoom: 11,
    bearing: 0,
    pitch: 32,
  };
  const canvas = document.createElement("canvas");
  Object.defineProperties(canvas, {
    clientWidth: { value: 1_024 },
    clientHeight: { value: 800 },
  });
  const remember = (event: string, listener: FakeListener) => {
    listeners.set(event, [...(listeners.get(event) ?? []), listener]);
  };
  const fake: FakeMap = {
    on(event, listener) {
      remember(event, listener);
      return fake;
    },
    once(event, listener) {
      remember(event, (payload) => {
        listeners.set(
          event,
          (listeners.get(event) ?? []).filter((entry) => entry !== listener),
        );
        listener(payload);
      });
      return fake;
    },
    remove: vi.fn(),
    jumpTo: vi.fn(),
    easeTo: vi.fn(),
    flyTo: vi.fn(),
    resize: vi.fn(),
    triggerRepaint: vi.fn(),
    setStyle: vi.fn(),
    addSource: vi.fn((id: string) => {
      sources.set(id, { setData: vi.fn() });
    }),
    removeSource: vi.fn((id: string) => {
      sources.delete(id);
    }),
    addLayer: vi.fn((layer: Record<string, unknown>) => {
      layers.set(String(layer.id), layer);
    }),
    setFilter: vi.fn((id: string, filter: unknown) => {
      const layer = layers.get(id);
      if (layer !== undefined) layers.set(id, { ...layer, filter });
    }),
    removeLayer: vi.fn((id: string) => {
      layers.delete(id);
    }),
    setPaintProperty: vi.fn((id: string, property: string, value: unknown) => {
      paint.set(`${id}.${property}`, value);
    }),
    setLayoutProperty: vi.fn((id: string, property: string, value: unknown) => {
      layout.set(`${id}.${property}`, value);
    }),
    setTerrain: vi.fn(),
    getSource: (id) => sources.get(id),
    getLayer: (id) => layers.get(id),
    getCenter: () => ({ lng: camera.center[0], lat: camera.center[1] }),
    getZoom: () => camera.zoom,
    getCanvas: () => canvas,
    project: ([longitude, latitude]) => ({
      x: 200 + (longitude - camera.center[0]) * 1_000,
      y: 300 - (latitude - camera.center[1]) * 1_000,
    }),
    getBearing: () => camera.bearing,
    getPitch: () => camera.pitch,
    camera,
    sources,
    layers,
    paint,
    layout,
    emit(event, payload) {
      for (const listener of [...(listeners.get(event) ?? [])]) {
        listener(payload ?? {});
      }
    },
    reloadStyle() {
      layers.clear();
      sources.clear();
      fake.emit("styledata");
    },
  };
  return fake;
}

function mountedRenderer(fakeMap: FakeMap) {
  return createMapLibreRenderer({
    createMap: (_options: MapOptions) => fakeMap as unknown as MapLibreMap,
  });
}

describe("resolvePmtilesProtocolUrl", () => {
  it("resolves the portable same-origin PMTiles URL to an absolute browser transport URL", () => {
    expect(
      resolvePmtilesProtocolUrl(
        "pmtiles:///map/0.1.0/basemap.pmtiles",
        "https://nilx.one/",
      ),
    ).toBe("pmtiles://https://nilx.one/map/0.1.0/basemap.pmtiles");
  });

  it("leaves already absolute PMTiles transport URLs unchanged", () => {
    const url = "pmtiles://https://cdn.example/map.pmtiles";
    expect(resolvePmtilesProtocolUrl(url, "https://nilx.one/")).toBe(url);
  });
});

describe("published map style contract", () => {
  it("publishes one versioned same-origin style document per appearance", () => {
    expect(MAP_STYLE_URLS).toEqual({
      light: "/map/0.1.0/style.json",
      dark: "/map/0.1.0/style-dark.json",
    });
    expect(MAP_STYLE_URL).toBe(MAP_STYLE_URLS.light);
  });
});

describe("createMapLibreRenderer", () => {
  it("resizes the mounted map when its Mini App container changes", () => {
    const fakeMap = makeFakeMap();
    const renderer = mountedRenderer(fakeMap);
    const pendingFrames: FrameRequestCallback[] = [];
    let resizeCallback: ResizeObserverCallback | undefined;
    const observe = vi.fn();
    const disconnect = vi.fn();
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(callback: ResizeObserverCallback) {
          resizeCallback = callback;
        }
        observe = observe;
        disconnect = disconnect;
      },
    );
    vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
      pendingFrames.push(callback);
      return pendingFrames.length;
    });
    vi.stubGlobal("cancelAnimationFrame", vi.fn());

    const container = document.createElement("div");
    vi.spyOn(container, "getBoundingClientRect").mockReturnValue({
      width: 320,
      height: 640,
      top: 0,
      right: 320,
      bottom: 640,
      left: 0,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });
    document.body.append(container);
    try {
      renderer.mount(container);
      expect(observe).toHaveBeenCalledOnce();
      expect(resizeCallback).toBeDefined();

      resizeCallback?.([], {} as ResizeObserver);
      resizeCallback?.([], {} as ResizeObserver);
      // The first frame is scheduled by mount and notifications are coalesced.
      expect(pendingFrames).toHaveLength(1);
      pendingFrames.shift()?.(0);
      expect(fakeMap.resize).toHaveBeenCalledOnce();

      renderer.unmount();
      expect(disconnect).toHaveBeenCalledOnce();
      resizeCallback?.([], {} as ResizeObserver);
      expect(pendingFrames).toHaveLength(0);
    } finally {
      renderer.unmount();
      container.remove();
      vi.unstubAllGlobals();
    }
  });
  it("boots the regional presentation camera without changing the shared map contract", () => {
    const fakeMap = makeFakeMap();
    const createMap = vi.fn(
      (_options: MapOptions) => fakeMap as unknown as MapLibreMap,
    );
    const container = document.createElement("div");

    createMapLibreRenderer({ createMap }).mount(container);

    expect(createMap).toHaveBeenCalledWith({
      container,
      style: MAP_STYLE_URL,
      center: [...MAP_BOOTSTRAP_CAMERA.center],
      zoom: MAP_BOOTSTRAP_CAMERA.zoom,
      bearing: MAP_BOOTSTRAP_CAMERA.bearing,
      pitch: MAP_BOOTSTRAP_CAMERA.pitch,
    });
  });

  it("accepts an explicit composition camera", () => {
    const fakeMap = makeFakeMap();
    const createMap = vi.fn(
      (_options: MapOptions) => fakeMap as unknown as MapLibreMap,
    );
    const initialCamera = {
      center: [1, 2] as const,
      zoom: 3,
      bearing: 4,
      pitch: 5,
    };

    createMapLibreRenderer({ createMap, initialCamera }).mount(
      document.createElement("div"),
    );

    expect(createMap.mock.calls[0]?.[0]).toMatchObject({
      center: [1, 2],
      zoom: 3,
      bearing: 4,
      pitch: 5,
    });
  });

  it("requests a paint after style load without requiring camera input", () => {
    const fakeMap = makeFakeMap();
    const renderer = mountedRenderer(fakeMap);
    renderer.mount(document.createElement("div"));
    fakeMap.triggerRepaint.mockClear();
    fakeMap.emit("style.load");
    expect(fakeMap.triggerRepaint).toHaveBeenCalled();
    renderer.unmount();
  });

  it("publishes loading then ready and owns renderer cleanup", () => {
    const fakeMap = makeFakeMap();
    const statuses: string[] = [];
    const createMap = vi.fn(
      (_options: MapOptions) => fakeMap as unknown as MapLibreMap,
    );
    const renderer = createMapLibreRenderer({ createMap });
    renderer.subscribe((status) => statuses.push(status.kind));

    renderer.mount(document.createElement("div"));
    expect(statuses).toEqual(["loading"]);

    fakeMap.emit("load");
    expect(renderer.getStatus()).toEqual({ kind: "ready" });

    renderer.setCamera({
      center: [10, 20],
      zoom: 4,
      bearing: 5,
      pitch: 6,
    });
    expect(fakeMap.jumpTo).toHaveBeenCalledWith({
      center: [10, 20],
      zoom: 4,
      bearing: 5,
      pitch: 6,
    });

    renderer.unmount();
    expect(fakeMap.remove).toHaveBeenCalledOnce();
    expect(renderer.getStatus()).toEqual({ kind: "unmounted" });
  });

  it("fails explicitly when the self-hosted style cannot load", () => {
    const fakeMap = makeFakeMap();
    const renderer = mountedRenderer(fakeMap);

    renderer.mount(document.createElement("div"));
    fakeMap.emit("error");

    expect(renderer.getStatus()).toEqual({
      kind: "unavailable",
      reason: "style-load-failed",
    });
  });

  it("separates a readable style from an unreadable basemap archive", () => {
    const fakeMap = makeFakeMap();
    const renderer = mountedRenderer(fakeMap);

    renderer.mount(document.createElement("div"));
    fakeMap.emit("styledata");
    fakeMap.emit("error");

    expect(renderer.getStatus()).toEqual({
      kind: "unavailable",
      reason: "basemap-load-failed",
    });
  });

  it("keeps a rendering map ready when late tile errors arrive", () => {
    const fakeMap = makeFakeMap();
    const renderer = mountedRenderer(fakeMap);

    renderer.mount(document.createElement("div"));
    fakeMap.emit("load");
    fakeMap.emit("error");

    expect(renderer.getStatus()).toEqual({ kind: "ready" });
  });

  it("mounts the appearance variant requested before the first paint", () => {
    const fakeMap = makeFakeMap();
    const createMap = vi.fn(
      (_options: MapOptions) => fakeMap as unknown as MapLibreMap,
    );
    const renderer = createMapLibreRenderer({ createMap });

    renderer.setAppearance("dark");
    renderer.mount(document.createElement("div"));

    expect(createMap.mock.calls[0]?.[0]).toMatchObject({
      style: MAP_STYLE_URLS.dark,
    });
    expect(fakeMap.setStyle).not.toHaveBeenCalled();
  });

  it("swaps the published style variant on a mounted map without re-mounting", () => {
    const fakeMap = makeFakeMap();
    const renderer = mountedRenderer(fakeMap);

    renderer.mount(document.createElement("div"));
    fakeMap.emit("load");
    renderer.setAppearance("dark");

    expect(fakeMap.setStyle).toHaveBeenCalledWith(MAP_STYLE_URLS.dark);
    expect(fakeMap.remove).not.toHaveBeenCalled();
    expect(renderer.getStatus()).toEqual({ kind: "ready" });
  });

  it("ignores an appearance that is already presented", () => {
    const fakeMap = makeFakeMap();
    const renderer = mountedRenderer(fakeMap);

    renderer.mount(document.createElement("div"));
    fakeMap.emit("load");
    renderer.setAppearance("light");

    expect(fakeMap.setStyle).not.toHaveBeenCalled();
  });

  it("reports a missing appearance variant instead of blanking the map", () => {
    const fakeMap = makeFakeMap();
    const renderer = mountedRenderer(fakeMap);

    renderer.mount(document.createElement("div"));
    fakeMap.emit("load");
    renderer.setAppearance("dark");
    fakeMap.emit("error");

    expect(renderer.getStatus()).toEqual({
      kind: "unavailable",
      reason: "style-load-failed",
    });
  });
});

const OBSERVED = {
  center: [30.5234, 50.4501] as const,
  accuracyMeters: 24,
};

function labelMarkers() {
  const markers: {
    element: HTMLElement;
    center: [number, number];
    removed: boolean;
  }[] = [];

  const createLabelMarker = (
    _map: MapLibreMap,
    element: HTMLElement,
    center: [number, number],
  ): MapLabelMarker => {
    const entry = { element, center, removed: false };
    markers.push(entry);
    return {
      setLngLat: (next) => {
        entry.center = next;
      },
      remove: () => {
        entry.removed = true;
      },
    };
  };

  return { markers, createLabelMarker };
}

function readyRenderer(
  fakeMap: FakeMap,
  createLabelMarker?: MapLabelMarkerFactory,
) {
  const renderer = createMapLibreRenderer({
    createMap: (_options: MapOptions) => fakeMap as unknown as MapLibreMap,
    ...(createLabelMarker === undefined ? {} : { createLabelMarker }),
  });
  renderer.mount(document.createElement("div"));
  fakeMap.emit("load");
  return renderer;
}

describe("observed device position", () => {
  it("adds the point, its edge and a geographic accuracy halo above the basemap", () => {
    const fakeMap = makeFakeMap();
    const renderer = readyRenderer(fakeMap);

    renderer.setObservedPosition(OBSERVED);

    expect(fakeMap.sources.has(OBSERVED_POSITION_SOURCE_ID)).toBe(true);
    expect([...fakeMap.layers.keys()]).toEqual([
      OBSERVED_POSITION_CELL_LAYER_ID,
      OBSERVED_POSITION_CELL_OUTLINE_LAYER_ID,
      OBSERVED_POSITION_ACCURACY_LAYER_ID,
      OBSERVED_POSITION_EDGE_LAYER_ID,
      OBSERVED_POSITION_POINT_LAYER_ID,
    ]);

    const accuracy = fakeMap.layers.get(OBSERVED_POSITION_ACCURACY_LAYER_ID);
    const radius = (accuracy?.paint as Record<string, unknown>)[
      "circle-radius"
    ] as [string, unknown[], ...unknown[]];
    // A ground radius doubles per zoom level, so the halo is interpolated on
    // base 2 rather than pinned to a screen-space size.
    expect(radius[0]).toBe("min");
    expect((radius[1] as unknown[])[1]).toEqual(["exponential", 2]);
  });

  it("updates a live observation in place instead of recreating the source", () => {
    const fakeMap = makeFakeMap();
    const renderer = readyRenderer(fakeMap);

    renderer.setObservedPosition(OBSERVED);
    renderer.setObservedPosition({
      center: [30.524, 50.4503],
      accuracyMeters: 12,
    });

    expect(fakeMap.addSource).toHaveBeenCalledOnce();
    expect(fakeMap.addLayer).toHaveBeenCalledTimes(5);
    expect(
      fakeMap.sources.get(OBSERVED_POSITION_SOURCE_ID)?.setData,
    ).toHaveBeenCalledOnce();
    expect(
      fakeMap.paint.get(`${OBSERVED_POSITION_ACCURACY_LAYER_ID}.circle-radius`),
    ).toBeDefined();
    expect(fakeMap.setStyle).not.toHaveBeenCalled();
    expect(fakeMap.remove).not.toHaveBeenCalled();
  });

  // The marker is always there. A body stands on it, so it has to lie on the
  // ground: pitched into the viewport it would tilt up into the figure and
  // read as a disc pasted across its middle.
  it("lays every mark flat on the ground, at full strength, always", () => {
    const fakeMap = makeFakeMap();
    const renderer = readyRenderer(fakeMap);

    renderer.setObservedPosition(OBSERVED);

    for (const layerId of [
      OBSERVED_POSITION_ACCURACY_LAYER_ID,
      OBSERVED_POSITION_EDGE_LAYER_ID,
      OBSERVED_POSITION_POINT_LAYER_ID,
    ]) {
      const paint = fakeMap.layers.get(layerId)?.paint as Record<
        string,
        unknown
      >;
      expect(paint["circle-pitch-alignment"]).toBe("map");
      // Nothing fades with zoom: a number, never an interpolation.
      expect(typeof paint["circle-opacity"]).toBe("number");
    }
  });

  it("clears every location resource when the observation is withdrawn", () => {
    const fakeMap = makeFakeMap();
    const { markers, createLabelMarker } = labelMarkers();
    const renderer = readyRenderer(fakeMap, createLabelMarker);

    renderer.setObservedPosition(OBSERVED);
    renderer.setObservedPositionLabel({ title: "0x0sky" });
    renderer.setObservedPosition(null);

    expect(fakeMap.layers.size).toBe(0);
    expect(fakeMap.sources.size).toBe(0);
    expect(markers[0]?.removed).toBe(true);
  });

  it("restores the overlay after an appearance style swap", () => {
    const fakeMap = makeFakeMap();
    const renderer = readyRenderer(fakeMap);

    renderer.setObservedPosition(OBSERVED);
    renderer.setAppearance("dark");
    fakeMap.reloadStyle();

    expect(fakeMap.sources.has(OBSERVED_POSITION_SOURCE_ID)).toBe(true);
    expect(fakeMap.layers.size).toBe(5);
  });

  it("releases location resources on unmount", () => {
    const fakeMap = makeFakeMap();
    const { markers, createLabelMarker } = labelMarkers();
    const renderer = readyRenderer(fakeMap, createLabelMarker);

    renderer.setObservedPosition(OBSERVED);
    renderer.setObservedPositionLabel({ title: "0x0sky" });
    renderer.unmount();

    expect(markers[0]?.removed).toBe(true);
    expect(fakeMap.remove).toHaveBeenCalledOnce();
  });
});

describe("observed position label", () => {
  it("presents application-supplied text and follows the observation", () => {
    const fakeMap = makeFakeMap();
    const { markers, createLabelMarker } = labelMarkers();
    const renderer = readyRenderer(fakeMap, createLabelMarker);

    renderer.setObservedPosition(OBSERVED);
    renderer.setObservedPositionLabel({
      title: "0x0sky",
      detail: "Kyiv, Ukraine",
    });
    renderer.setObservedPosition({
      center: [30.53, 50.46],
      accuracyMeters: 18,
    });

    expect(markers).toHaveLength(1);
    expect(markers[0]?.element.textContent).toContain("0x0sky");
    expect(markers[0]?.element.textContent).toContain("Kyiv, Ukraine");
    expect(markers[0]?.center).toEqual([30.53, 50.46]);
  });

  // The card and the body take turns. Close in the body is on the world and
  // speaks for itself; further out it is gone, and the card is what is left.
  it("shows identity context only where no body can stand", () => {
    const fakeMap = makeFakeMap();
    const { markers, createLabelMarker } = labelMarkers();
    const renderer = readyRenderer(fakeMap, createLabelMarker);

    fakeMap.camera.zoom = MAP_BODY_HANDOVER_ZOOM;
    renderer.setObservedPosition(OBSERVED);
    renderer.setObservedPositionLabel({ title: "0x0sky" });

    expect(markers[0]?.element.hidden).toBe(true);
    expect(markers[0]?.element.style.display).toBe("none");

    fakeMap.camera.zoom = MAP_BODY_HANDOVER_ZOOM - 1;
    fakeMap.emit("zoom");

    expect(markers[0]?.element.hidden).toBe(false);
  });

  it("never draws a label without an observation to anchor it to", () => {
    const fakeMap = makeFakeMap();
    const { markers, createLabelMarker } = labelMarkers();
    const renderer = readyRenderer(fakeMap, createLabelMarker);

    renderer.setObservedPositionLabel({ title: "0x0sky" });

    expect(markers).toHaveLength(0);
  });
});

describe("transient ground-tap feedback", () => {
  it("uses Bond cyan and Avaia violet, fading the previous tap on a second tap", () => {
    const fakeMap = makeFakeMap();
    const { markers, createLabelMarker } = labelMarkers();
    const renderer = createMapLibreRenderer({
      createMap: (_options: MapOptions) => fakeMap as unknown as MapLibreMap,
      createTapFeedbackMarker: createLabelMarker,
    });
    renderer.mount(document.createElement("div"));
    fakeMap.emit("load");
    vi.useFakeTimers();
    try {
      renderer.showGroundTapFeedback?.(
        { longitude: 30.5234, latitude: 50.4501 },
        "bond",
      );
      expect(markers).toHaveLength(1);
      expect(markers[0]?.center).toEqual([30.5234, 50.4501]);
      expect(markers[0]?.element.dataset.seat).toBe("bond");
      const firstOrb = markers[0]?.element.querySelector<HTMLElement>(
        ".map-ground-tap-feedback__orb",
      );
      const firstHalo = markers[0]?.element.querySelector<HTMLElement>(
        ".map-ground-tap-feedback__halo",
      );
      expect(firstOrb?.style.backgroundColor).toBe("rgb(242, 253, 255)");
      expect(firstOrb?.style.borderColor).toBe("rgb(55, 215, 229)");
      expect(firstHalo?.style.filter).toBe("blur(2px)");
      expect(TAP_FEEDBACK_COLORS.bond).toBe("#37d7e5");

      vi.advanceTimersByTime(1_000);
      renderer.showGroundTapFeedback?.(
        { longitude: 30.524, latitude: 50.451 },
        "avaia",
      );
      expect(markers).toHaveLength(2);
      expect(markers[0]?.element.style.opacity).toBe("0");
      expect(markers[0]?.removed).toBe(false);
      expect(markers[1]?.center).toEqual([30.524, 50.451]);
      expect(markers[1]?.element.dataset.seat).toBe("avaia");
      const secondOrb = markers[1]?.element.querySelector<HTMLElement>(
        ".map-ground-tap-feedback__orb",
      );
      expect(secondOrb?.style.borderColor).toBe("rgb(155, 108, 250)");
      expect(markers[1]?.element.style.borderStyle).toBe("");
      expect(TAP_FEEDBACK_COLORS.avaia).toBe("#9b6cfa");

      vi.advanceTimersByTime(TAP_FEEDBACK_FADE_MS - 1);
      expect(markers[0]?.removed).toBe(false);
      expect(markers[1]?.removed).toBe(false);
      vi.advanceTimersByTime(1);
      expect(markers[0]?.removed).toBe(true);
      expect(markers[1]?.removed).toBe(false);
      vi.advanceTimersByTime(
        TAP_FEEDBACK_LIFETIME_MS - TAP_FEEDBACK_FADE_MS * 2,
      );
      expect(markers[1]?.element.style.opacity).toBe("0");
      expect(markers[1]?.removed).toBe(false);
      vi.advanceTimersByTime(TAP_FEEDBACK_FADE_MS);
      expect(markers[1]?.removed).toBe(true);
    } finally {
      renderer.unmount();
      vi.useRealTimers();
    }
  });

  it("bounds rapid taps to two markers and clears pending fades on unmount", () => {
    const fakeMap = makeFakeMap();
    const { markers, createLabelMarker } = labelMarkers();
    const renderer = createMapLibreRenderer({
      createMap: (_options: MapOptions) => fakeMap as unknown as MapLibreMap,
      createTapFeedbackMarker: createLabelMarker,
    });
    renderer.mount(document.createElement("div"));
    fakeMap.emit("load");
    vi.useFakeTimers();
    try {
      const point = { longitude: 30.5234, latitude: 50.4501 };
      renderer.showGroundTapFeedback?.(point, "bond");
      renderer.showGroundTapFeedback?.(point, "bond");
      renderer.showGroundTapFeedback?.(point, "bond");
      expect(markers).toHaveLength(3);
      expect(markers[0]?.removed).toBe(true);
      expect(markers[1]?.element.style.opacity).toBe("0");
      expect(markers[2]?.removed).toBe(false);

      renderer.unmount();
      expect(markers[1]?.removed).toBe(true);
      expect(markers[2]?.removed).toBe(true);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      renderer.unmount();
      vi.useRealTimers();
    }
  });
});

describe("camera ownership", () => {
  it("snapshots the actual viewport padding without retaining mutable MapLibre state", () => {
    const padding = { top: 31, right: 12, bottom: 241, left: 8 };
    const fakeMap = Object.assign(makeFakeMap(), { getPadding: () => padding });
    const renderer = readyRenderer(fakeMap);
    const snapshot = renderer.getCameraPadding?.();
    expect(snapshot).toEqual(padding);
    padding.bottom = 400;
    expect(snapshot?.bottom).toBe(241);
    expect(renderer.getCameraPadding?.().bottom).toBe(400);
  });
  it("eases a requested transition and honours viewport padding", () => {
    const fakeMap = makeFakeMap();
    const renderer = readyRenderer(fakeMap);

    renderer.setCamera(
      { center: [30.52, 50.45], zoom: 13, bearing: 0, pitch: 40 },
      {
        motion: "eased",
        padding: { top: 80, right: 16, bottom: 220, left: 16 },
      },
    );

    expect(fakeMap.easeTo).toHaveBeenCalledWith({
      center: [30.52, 50.45],
      zoom: 13,
      bearing: 0,
      pitch: 40,
      padding: { top: 80, right: 16, bottom: 220, left: 16 },
      duration: MAP_CAMERA_TRANSITION_MS,
    });
    expect(fakeMap.jumpTo).not.toHaveBeenCalled();
  });

  it("stages a slower shot when the caller names its length", () => {
    const fakeMap = makeFakeMap();
    const renderer = readyRenderer(fakeMap);

    renderer.setCamera(
      { center: [30.52, 50.45], zoom: 21, bearing: 100, pitch: 58 },
      { motion: "eased", durationMs: 4_500 },
    );

    expect(fakeMap.easeTo).toHaveBeenCalledWith(
      expect.objectContaining({ bearing: 100, duration: 4_500 }),
    );
  });

  it("flies from country overview into local detail", () => {
    const fakeMap = makeFakeMap();
    const renderer = readyRenderer(fakeMap);

    renderer.setCamera(
      { center: [30.5234, 50.4501], zoom: 18.5, bearing: 0, pitch: 48 },
      { motion: "flight" },
    );
    expect(fakeMap.flyTo).toHaveBeenCalledWith({
      center: [30.5234, 50.4501],
      zoom: 18.5,
      bearing: 0,
      pitch: 48,
      duration: MAP_OPENING_FLIGHT_MS,
    });
    expect(fakeMap.easeTo).not.toHaveBeenCalled();
  });

  it("resizes an already mounted canvas when Telegram changes its viewport", () => {
    const fakeMap = makeFakeMap();
    const renderer = mountedRenderer(fakeMap);
    const container = document.createElement("div");
    document.body.append(container);
    const bounds = vi
      .spyOn(container, "getBoundingClientRect")
      .mockReturnValue({
        x: 0,
        y: 0,
        width: 390,
        height: 690,
        top: 0,
        right: 390,
        bottom: 690,
        left: 0,
        toJSON: () => ({}),
      });
    let nextFrame: FrameRequestCallback | undefined;
    vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
      nextFrame = callback;
      return 1;
    });
    vi.stubGlobal("cancelAnimationFrame", vi.fn());
    try {
      renderer.mount(container);
      window.dispatchEvent(new Event("resize"));
      expect(fakeMap.resize).not.toHaveBeenCalled();
      // Resizing is batched until the next frame, not synchronous.
      nextFrame?.(0);
      expect(fakeMap.resize).toHaveBeenCalledOnce();
      renderer.unmount();
      fakeMap.resize.mockClear();
      window.dispatchEvent(new Event("resize"));
      expect(fakeMap.resize).not.toHaveBeenCalled();
    } finally {
      renderer.unmount();
      bounds.mockRestore();
      container.remove();
      vi.unstubAllGlobals();
    }
  });

  it("cuts immediately when motion is not requested", () => {
    const fakeMap = makeFakeMap();
    const renderer = readyRenderer(fakeMap);

    renderer.setCamera({ center: [1, 2], zoom: 3, bearing: 0, pitch: 0 });

    expect(fakeMap.jumpTo).toHaveBeenCalledOnce();
    expect(fakeMap.easeTo).not.toHaveBeenCalled();
  });

  it("separates a person moving the camera from the application moving it", () => {
    const fakeMap = makeFakeMap();
    const renderer = readyRenderer(fakeMap);
    const changes: boolean[] = [];
    renderer.subscribeCamera((change) => changes.push(change.gesture));

    fakeMap.camera.zoom = 15;
    fakeMap.emit("moveend", { originalEvent: { type: "wheel" } });
    fakeMap.emit("moveend");

    expect(changes).toEqual([true, false]);
    expect(renderer.getCamera().zoom).toBe(15);
  });

  it("says when a person's gesture starts and when it settles", () => {
    const fakeMap = makeFakeMap();
    const renderer = readyRenderer(fakeMap);
    const phases: (string | undefined)[] = [];
    renderer.subscribeCamera((change) => phases.push(change.phase));

    fakeMap.emit("movestart", { originalEvent: { type: "mousedown" } });
    fakeMap.emit("moveend", { originalEvent: { type: "mouseup" } });

    expect(phases).toEqual(["start", "end"]);
  });

  it("hands over the world canvas as each frame is drawn, until unsubscribed", () => {
    const fakeMap = makeFakeMap();
    const renderer = readyRenderer(fakeMap);
    const frames: HTMLCanvasElement[] = [];
    const unsubscribe = renderer.subscribeFrame!((frame) => frames.push(frame));

    fakeMap.emit("render");
    unsubscribe();
    fakeMap.emit("render");

    expect(frames).toEqual([fakeMap.getCanvas()]);
  });

  it("holds a background move back while a finger or button is on the map", () => {
    const fakeMap = makeFakeMap();
    const renderer = createMapLibreRenderer({
      createMap: (_options: MapOptions) => fakeMap as unknown as MapLibreMap,
    });
    const container = document.createElement("div");
    renderer.mount(container);
    fakeMap.emit("load");
    const follow = {
      center: [1, 2] as const,
      zoom: 18,
      bearing: 40,
      pitch: 30,
    };
    const pointer = (type: string) =>
      Object.assign(new Event(type, { bubbles: true }), { pointerId: 7 });

    container.dispatchEvent(pointer("pointerdown"));
    renderer.setCamera(follow, { yieldToGesture: true });
    expect(fakeMap.jumpTo).not.toHaveBeenCalled();

    // A move the person asked for still happens while they press.
    renderer.setCamera(follow, { motion: "eased" });
    expect(fakeMap.easeTo).toHaveBeenCalledOnce();

    globalThis.dispatchEvent(pointer("pointerup"));
    renderer.setCamera(follow, { yieldToGesture: true });
    expect(fakeMap.jumpTo).toHaveBeenCalledOnce();
  });

  it("says when a gesture came from a touch screen", () => {
    const fakeMap = makeFakeMap();
    const renderer = readyRenderer(fakeMap);
    const touches: (boolean | undefined)[] = [];
    renderer.subscribeCamera((change) => touches.push(change.touch));

    fakeMap.emit("movestart", { originalEvent: { type: "touchstart" } });
    fakeMap.emit("moveend", {
      originalEvent: { type: "pointerup", pointerType: "touch" },
    });
    fakeMap.emit("movestart", { originalEvent: { type: "wheel" } });
    fakeMap.emit("moveend");

    expect(touches).toEqual([true, true, undefined, undefined]);
  });

  it("closes zoom gestures in on the centre a followed camera keeps", () => {
    const fakeMap = makeFakeMap();
    let scrollOn = true;
    const scrollZoom = {
      isEnabled: () => scrollOn,
      disable: vi.fn(() => {
        scrollOn = false;
      }),
      enable: vi.fn(() => {
        scrollOn = true;
      }),
    };
    const touchZoomRotate = { isEnabled: () => true, enable: vi.fn() };
    Object.assign(fakeMap, { scrollZoom, touchZoomRotate });
    const renderer = readyRenderer(fakeMap);

    renderer.setZoomPivot?.("center");
    expect(scrollZoom.disable).toHaveBeenCalledOnce();
    expect(scrollZoom.enable).toHaveBeenLastCalledWith({ around: "center" });
    expect(touchZoomRotate.enable).toHaveBeenLastCalledWith({
      around: "center",
    });

    renderer.setZoomPivot?.("center");
    expect(scrollZoom.enable).toHaveBeenCalledOnce();

    renderer.setZoomPivot?.("pointer");
    expect(scrollZoom.enable).toHaveBeenLastCalledWith(undefined);
    expect(touchZoomRotate.enable).toHaveBeenLastCalledWith(undefined);
  });

  it("leaves a zoom gesture switched off where it is", () => {
    const fakeMap = makeFakeMap();
    const scrollZoom = {
      isEnabled: () => false,
      disable: vi.fn(),
      enable: vi.fn(),
    };
    Object.assign(fakeMap, { scrollZoom });
    const renderer = readyRenderer(fakeMap);

    renderer.setZoomPivot?.("center");

    expect(scrollZoom.enable).not.toHaveBeenCalled();
  });

  it("stops publishing camera changes after unsubscribe", () => {
    const fakeMap = makeFakeMap();
    const renderer = readyRenderer(fakeMap);
    const listener = vi.fn();

    renderer.subscribeCamera(listener)();
    fakeMap.emit("moveend");

    expect(listener).not.toHaveBeenCalled();
  });
});

describe("presentation dimension", () => {
  it("switches measured terrain and building mass as one depth presentation", () => {
    const fakeMap = makeFakeMap();
    fakeMap.sources.set(TERRAIN_SOURCE_ID, { setData: vi.fn() });
    fakeMap.layers.set(BUILDING_EXTRUSION_LAYER_ID, {
      id: BUILDING_EXTRUSION_LAYER_ID,
    });
    const renderer = readyRenderer(fakeMap);

    // Volumetric is the default and applies the DEM at real scale on load.
    expect(fakeMap.setTerrain).toHaveBeenCalledWith({
      source: TERRAIN_SOURCE_ID,
      exaggeration: TERRAIN_EXAGGERATION,
    });

    renderer.setDimension("flat");

    expect(fakeMap.setTerrain).toHaveBeenLastCalledWith(null);
    expect(
      fakeMap.layout.get(`${BUILDING_EXTRUSION_LAYER_ID}.visibility`),
    ).toBe("none");

    renderer.setDimension("volumetric");

    expect(fakeMap.setTerrain).toHaveBeenLastCalledWith({
      source: TERRAIN_SOURCE_ID,
      exaggeration: TERRAIN_EXAGGERATION,
    });
    expect(
      fakeMap.layout.get(`${BUILDING_EXTRUSION_LAYER_ID}.visibility`),
    ).toBe("visible");
  });

  it("stays deterministic when a compatible style has no DEM source", () => {
    const fakeMap = makeFakeMap();
    const renderer = readyRenderer(fakeMap);

    expect(fakeMap.setTerrain).toHaveBeenLastCalledWith(null);

    renderer.setDimension("flat");
    renderer.setDimension("volumetric");

    expect(fakeMap.setTerrain).toHaveBeenLastCalledWith(null);
  });

  it("keeps terrain detached while an appearance style swap is unresolved", () => {
    const fakeMap = makeFakeMap();
    fakeMap.sources.set(TERRAIN_SOURCE_ID, { setData: vi.fn() });
    const renderer = readyRenderer(fakeMap);
    fakeMap.setTerrain.mockClear();

    renderer.setAppearance("dark");
    renderer.setDimension("flat");
    renderer.setDimension("volumetric");

    expect(fakeMap.setTerrain).toHaveBeenCalledExactlyOnceWith(null);
    expect(fakeMap.setStyle).toHaveBeenCalledWith(MAP_STYLE_URLS.dark);
  });

  it("reapplies the selected dimension after a style reload", () => {
    const fakeMap = makeFakeMap();
    fakeMap.sources.set(TERRAIN_SOURCE_ID, { setData: vi.fn() });
    const renderer = readyRenderer(fakeMap);

    renderer.setDimension("flat");
    fakeMap.layers.set(BUILDING_EXTRUSION_LAYER_ID, {
      id: BUILDING_EXTRUSION_LAYER_ID,
    });
    renderer.setAppearance("dark");
    fakeMap.emit("styledata");

    expect(fakeMap.setTerrain).toHaveBeenLastCalledWith(null);
    expect(
      fakeMap.layout.get(`${BUILDING_EXTRUSION_LAYER_ID}.visibility`),
    ).toBe("none");
  });
});

describe("the card's own body", () => {
  function cardBody() {
    const fakeMap = makeFakeMap();
    const { markers, createLabelMarker } = labelMarkers();
    const preview = {
      show: vi.fn(),
      setPose: vi.fn(),
      setHidden: vi.fn(),
      resize: vi.fn(),
      dispose: vi.fn(),
    } satisfies MapLabelBodyPreview;
    let ready: ((value: boolean) => void) | undefined;
    const createLabelBodyPreview = vi.fn(
      (_canvas: HTMLCanvasElement, options: { onReady: typeof ready }) => {
        ready = options.onReady;
        return Promise.resolve(preview);
      },
    );
    const renderer = createMapLibreRenderer({
      createMap: (_options: MapOptions) => fakeMap as unknown as MapLibreMap,
      createLabelMarker,
      createLabelBodyPreview,
    });
    renderer.mount(document.createElement("div"));
    fakeMap.emit("load");
    const card = () => markers[0]?.element;
    const body = (
      visible: boolean,
      clipId: "idle" | "walk" = "walk",
      clipPhase = 0,
      backpack = false,
    ) =>
      renderer.avatars?.upsert({
        id: "avaia",
        modelId: "kai-study",
        lngLat: [30.5234, 50.4501],
        bearingDeg: 0,
        clipId,
        clipPhase,
        scale: 1,
        visible,
        backpack,
      });
    return {
      renderer,
      preview,
      createLabelBodyPreview,
      card,
      body,
      markReady: () => ready?.(true),
    };
  }

  it("stands the body live only while the world hides it", async () => {
    const { renderer, preview, card, body, markReady } = cardBody();
    renderer.setObservedPosition(OBSERVED);
    renderer.setObservedPositionLabel({ title: "0x0sky", bodyId: "avaia" });
    body(false);
    await vi.waitFor(() => expect(preview.resize).toHaveBeenCalled());
    body(false);
    markReady();

    expect(preview.show).toHaveBeenCalledWith(
      expect.objectContaining({ assetUrl: expect.stringContaining("kai") }),
    );
    expect(preview.setPose).toHaveBeenLastCalledWith("walk", 0);
    expect(preview.setHidden).toHaveBeenLastCalledWith(false);
    expect(card()?.dataset.body).toBe("model");

    body(true);
    expect(preview.setHidden).toHaveBeenLastCalledWith(true);
    expect(card()?.dataset.body).toBe("none");
  });

  it("is made once and only shown and hidden after that", async () => {
    const { renderer, preview, createLabelBodyPreview, body, markReady } =
      cardBody();
    renderer.setObservedPosition(OBSERVED);
    renderer.setObservedPositionLabel({ title: "0x0sky", bodyId: "avaia" });
    body(false);
    await vi.waitFor(() => expect(preview.resize).toHaveBeenCalled());
    markReady();

    for (const visible of [true, false, true, false]) body(visible);
    renderer.setObservedPositionLabel(null);
    renderer.setObservedPositionLabel({ title: "0x0sky", bodyId: "avaia" });
    body(false);

    expect(createLabelBodyPreview).toHaveBeenCalledOnce();
    expect(preview.dispose).not.toHaveBeenCalled();
  });

  // Zooming out mid-stride: the card takes over in the pose the world's body
  // was standing in, not at the start of the clip.
  it("takes the body over mid-clip at the world's own phase", async () => {
    const { renderer, preview, body, markReady } = cardBody();
    renderer.setObservedPosition(OBSERVED);
    renderer.setObservedPositionLabel({ title: "0x0sky", bodyId: "avaia" });
    body(true, "walk", 0.3);
    body(false, "walk", 0.42);
    await vi.waitFor(() => expect(preview.resize).toHaveBeenCalled());
    body(false, "walk", 0.47);
    markReady();

    expect(preview.setPose).toHaveBeenLastCalledWith("walk", 0.47);
    expect(preview.setHidden).toHaveBeenLastCalledWith(false);
    // Handed back, the world seeks its own phase; the card stops drawing.
    body(true, "walk", 0.52);
    expect(preview.setHidden).toHaveBeenLastCalledWith(true);
  });

  it("carries the backpack the world's body carries across the handover", async () => {
    const { renderer, preview, card, body, markReady } = cardBody();
    renderer.setObservedPosition(OBSERVED);
    renderer.setObservedPositionLabel({ title: "0x0sky", bodyId: "avaia" });
    body(true, "walk", 0, true);
    body(false, "walk", 0, true);
    await vi.waitFor(() => expect(preview.resize).toHaveBeenCalled());
    body(false, "walk", 0, true);
    markReady();

    expect(preview.show).toHaveBeenLastCalledWith(
      expect.objectContaining({ backpack: true }),
    );
    expect(card()?.dataset.body).toBe("model");
    body(false, "walk", 0, false);
    expect(preview.show).toHaveBeenLastCalledWith(
      expect.objectContaining({ backpack: false }),
    );
  });

  it("keeps the still while the live body cannot draw", () => {
    const { renderer, card, body } = cardBody();
    renderer.setObservedPosition(OBSERVED);
    renderer.setObservedPositionLabel({
      title: "0x0sky",
      bodyId: "avaia",
      avatarUrl: "/avatars/0.7.0/kai-study.png",
    });
    body(false);

    expect(card()?.dataset.body).toBe("still");
  });
});

describe("reaching for a body on the world", () => {
  const AT_CENTER = { longitude: 30.5234, latitude: 50.4501 };

  function standBody(renderer: ReturnType<typeof readyRenderer>): void {
    renderer.avatars?.upsert({
      id: "bond",
      modelId: "adam-study",
      lngLat: [AT_CENTER.longitude, AT_CENTER.latitude],
      bearingDeg: 0,
      clipId: "idle",
      clipPhase: 0,
      scale: 1,
      visible: true,
    });
  }

  it("tells the application which body a person reached for", () => {
    const fakeMap = makeFakeMap();
    const renderer = readyRenderer(fakeMap);
    const activated = vi.fn();
    renderer.subscribeBodyActivation?.(activated);
    standBody(renderer);

    // The fake projection puts the observation's own coordinate at (200, 300).
    fakeMap.emit("click", { point: { x: 200, y: 296 } });

    expect(activated).toHaveBeenCalledExactlyOnceWith({ id: "bond" });
  });

  it("stays silent for a click on open ground", () => {
    const fakeMap = makeFakeMap();
    const renderer = readyRenderer(fakeMap);
    const activated = vi.fn();
    renderer.subscribeBodyActivation?.(activated);
    standBody(renderer);

    fakeMap.emit("click", { point: { x: 600, y: 600 } });
    fakeMap.emit("click");

    expect(activated).not.toHaveBeenCalled();
  });

  it("stays silent for a body the world is not drawing", () => {
    const fakeMap = makeFakeMap();
    const renderer = readyRenderer(fakeMap);
    const activated = vi.fn();
    renderer.subscribeBodyActivation?.(activated);
    renderer.avatars?.upsert({
      id: "bond",
      modelId: "adam-study",
      lngLat: [AT_CENTER.longitude, AT_CENTER.latitude],
      bearingDeg: 0,
      clipId: "idle",
      clipPhase: 0,
      scale: 1,
      visible: false,
    });

    fakeMap.emit("click", { point: { x: 200, y: 296 } });

    expect(activated).not.toHaveBeenCalled();
  });

  it("stops telling a listener that unsubscribed", () => {
    const fakeMap = makeFakeMap();
    const renderer = readyRenderer(fakeMap);
    const activated = vi.fn();
    const unsubscribe = renderer.subscribeBodyActivation?.(activated);
    standBody(renderer);

    unsubscribe?.();
    fakeMap.emit("click", { point: { x: 200, y: 296 } });

    expect(activated).not.toHaveBeenCalled();
  });
});

describe("pointing at the ground", () => {
  const TAP = { point: { x: 600, y: 600 }, lngLat: { lng: 30.6, lat: 50.4 } };

  function groundMap(painted: readonly string[]) {
    const fakeMap = makeFakeMap();
    for (const id of ["buildings", "buildings-flat", "water", "pois"]) {
      fakeMap.layers.set(id, { id, source: "basemap" });
    }
    fakeMap.sources.set("basemap", { setData: vi.fn() });
    const queryRenderedFeatures = vi.fn(
      (_point: unknown, options: { layers: string[] }) =>
        options.layers.some((layer) => painted.includes(layer))
          ? [{ layer: { id: options.layers[0] } }]
          : [],
    );
    Object.assign(fakeMap, { queryRenderedFeatures });
    return fakeMap;
  }

  function tapWith(
    painted: readonly string[],
    isGroundRevealed?: (point: {
      longitude: number;
      latitude: number;
    }) => boolean,
  ) {
    const fakeMap = groundMap(painted);
    const renderer = createMapLibreRenderer({
      createMap: (_options: MapOptions) => fakeMap as unknown as MapLibreMap,
      ...(isGroundRevealed === undefined ? {} : { isGroundRevealed }),
    });
    renderer.mount(document.createElement("div"));
    fakeMap.emit("load");
    const tapped = vi.fn();
    renderer.subscribeGroundTap?.(tapped);
    fakeMap.emit("click", TAP);
    return tapped;
  }

  it("reports open ground where nothing stands", () => {
    expect(tapWith([])).toHaveBeenCalledExactlyOnceWith({
      longitude: 30.6,
      latitude: 50.4,
      ground: "open",
    });
  });

  it("names what is in the way", () => {
    expect(tapWith(["buildings-flat"]).mock.calls[0]?.[0].ground).toBe(
      "building",
    );
    expect(tapWith(["water"]).mock.calls[0]?.[0].ground).toBe("water");
  });

  it("puts fog before whatever the basemap paints beneath it", () => {
    expect(tapWith(["buildings"], () => false).mock.calls[0]?.[0].ground).toBe(
      "fog",
    );
    expect(tapWith([], () => true).mock.calls[0]?.[0].ground).toBe("open");
  });

  it("leaves a body tap to the body, and an editor tap to the editor", () => {
    const fakeMap = groundMap([]);
    const renderer = readyRenderer(fakeMap);
    const tapped = vi.fn();
    renderer.subscribeGroundTap?.(tapped);
    renderer.avatars?.upsert({
      id: "avaia",
      modelId: "adam-study",
      lngLat: [30.5234, 50.4501],
      bearingDeg: 0,
      clipId: "idle",
      clipPhase: 0,
      scale: 1,
      visible: true,
    });
    fakeMap.emit("click", {
      point: { x: 200, y: 296 },
      lngLat: { lng: 30.5234, lat: 50.4501 },
    });
    const unsubscribe = renderer.subscribePointSelection?.(vi.fn());
    fakeMap.emit("click", TAP);
    unsubscribe?.();

    expect(tapped).not.toHaveBeenCalled();
  });
});

describe("landmarks the basemap draws", () => {
  it("answers the nearest monuments first, and nothing that is not one", () => {
    const fakeMap = makeFakeMap();
    fakeMap.layers.set("pois", { id: "pois", source: "basemap" });
    fakeMap.sources.set("basemap", { setData: vi.fn() });
    const point = (id: number, lng: number, properties: object) => ({
      id,
      geometry: { type: "Point", coordinates: [lng, 50.4501] },
      properties,
    });
    const querySourceFeatures = vi.fn(() => [
      point(1, 30.524, { kind: "monument", name: "Far", min_zoom: 15 }),
      point(2, 30.5235, {
        kind: "memorial",
        name: "Near",
        "name:uk": "Близько",
      }),
      point(2, 30.5235, { kind: "memorial", name: "Near" }),
      point(3, 30.5235, { kind: "cafe", name: "Coffee" }),
      point(4, 30.6, { kind: "monument", name: "Elsewhere" }),
    ]);
    Object.assign(fakeMap, { querySourceFeatures });
    const renderer = readyRenderer(fakeMap);

    const found = renderer.landmarksNear?.(
      { longitude: 30.5234, latitude: 50.4501 },
      100,
    );

    expect(querySourceFeatures).toHaveBeenCalledWith("basemap", {
      sourceLayer: "pois",
    });
    expect(found?.map((landmark) => landmark.id)).toEqual(["poi:2", "poi:1"]);
    expect(found?.[0]).toMatchObject({
      kind: "memorial",
      name: "Near",
      facts: { "name:uk": "Близько" },
    });
    expect(found?.[1]?.facts).toEqual({ min_zoom: 15 });
  });

  it("answers points of the kinds a caller names, nearest first", () => {
    const fakeMap = makeFakeMap();
    fakeMap.layers.set("pois", { id: "pois", source: "basemap" });
    fakeMap.sources.set("basemap", { setData: vi.fn() });
    const point = (id: number, lng: number, properties: object) => ({
      id,
      geometry: { type: "Point", coordinates: [lng, 50.4501] },
      properties,
    });
    Object.assign(fakeMap, {
      querySourceFeatures: vi.fn(() => [
        point(1, 30.5236, { kind: "electronics_repair", name: "Fixlab" }),
        point(2, 30.5235, { kind: "radiotechnics", name: "Радіодеталі" }),
        point(3, 30.5235, { kind: "monument", name: "Not asked for" }),
        point(4, 30.6, { kind: "electronics_repair", name: "Elsewhere" }),
      ]),
    });
    const renderer = readyRenderer(fakeMap);

    const found = renderer.pointsNear?.(
      { longitude: 30.5234, latitude: 50.4501 },
      100,
      new Set(["electronics_repair", "radiotechnics"]),
    );

    expect(found?.map((place) => [place.id, place.kind])).toEqual([
      ["poi:2", "radiotechnics"],
      ["poi:1", "electronics_repair"],
    ]);
  });

  it("says the answer may have changed each time the map settles", () => {
    vi.useFakeTimers();
    try {
      const fakeMap = makeFakeMap();
      const renderer = readyRenderer(fakeMap);
      const changed = vi.fn();
      const unsubscribe = renderer.subscribeLandmarksChanged?.(changed);

      fakeMap.emit("idle");
      // A tile arrives, and the map settles again with more to read.
      vi.advanceTimersByTime(SETTLE_MIN_INTERVAL_MS);
      fakeMap.emit("sourcedata", { tile: {}, source: { type: "vector" } });
      fakeMap.emit("idle");
      unsubscribe?.();
      vi.advanceTimersByTime(SETTLE_MIN_INTERVAL_MS);
      fakeMap.emit("moveend");
      fakeMap.emit("idle");

      expect(changed).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("settles once for a view that stands still, however many frames say idle", () => {
    vi.useFakeTimers();
    try {
      const fakeMap = makeFakeMap();
      const renderer = readyRenderer(fakeMap);
      const changed = vi.fn();
      renderer.subscribeLandmarksChanged?.(changed);

      // The bodies over the map ask for a frame all the time, and MapLibre
      // says "idle" after each one that had nothing to load.
      for (let frame = 0; frame < 600; frame++) {
        vi.advanceTimersByTime(16);
        fakeMap.emit("idle");
      }
      expect(changed).toHaveBeenCalledTimes(1);

      // What the renderer draws into its own sources is not something to read.
      fakeMap.emit("sourcedata", { tile: {}, source: { type: "geojson" } });
      fakeMap.emit("sourcedata", { source: { type: "vector" } });
      fakeMap.emit("idle");
      expect(changed).toHaveBeenCalledTimes(1);

      // The camera came to rest somewhere: a different view to read.
      fakeMap.emit("moveend");
      fakeMap.emit("idle");
      fakeMap.emit("idle");
      expect(changed).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps the settles of a camera that follows a walk apart", () => {
    vi.useFakeTimers();
    try {
      const fakeMap = makeFakeMap();
      const renderer = readyRenderer(fakeMap);
      const changed = vi.fn();
      renderer.subscribeLandmarksChanged?.(changed);
      const repaints = fakeMap.triggerRepaint.mock.calls.length;

      // Two seconds of a camera stepping after a body, one step a frame.
      for (let frame = 0; frame < 120; frame++) {
        fakeMap.emit("moveend");
        fakeMap.emit("idle");
        vi.advanceTimersByTime(1000 / 60);
      }
      expect(changed.mock.calls.length).toBeLessThanOrEqual(
        2_000 / SETTLE_MIN_INTERVAL_MS + 1,
      );
      expect(changed.mock.calls.length).toBeGreaterThanOrEqual(3);

      // The walk ends between settles and nothing draws again: the last view
      // is still read, by a frame the renderer asks for itself.
      const before = changed.mock.calls.length;
      fakeMap.emit("moveend");
      fakeMap.emit("idle");
      expect(changed).toHaveBeenCalledTimes(before);
      vi.advanceTimersByTime(SETTLE_MIN_INTERVAL_MS);
      expect(fakeMap.triggerRepaint.mock.calls.length).toBeGreaterThan(
        repaints,
      );
      fakeMap.emit("idle");
      expect(changed).toHaveBeenCalledTimes(before + 1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("answers nothing before a map is mounted", () => {
    const renderer = createMapLibreRenderer({
      createMap: (_options: MapOptions) =>
        makeFakeMap() as unknown as MapLibreMap,
    });
    expect(
      renderer.landmarksNear?.({ longitude: 30.5, latitude: 50.4 }, 100),
    ).toEqual([]);
  });

  it("adds the landmarks read ahead for an outing, each once", async () => {
    const museum = {
      id: "poi:2",
      longitude: 30.5235,
      latitude: 50.4501,
      kind: "museum",
      name: "Museum",
      facts: {},
    };
    const fetchLandmarkTile = vi.fn(async () => ({
      landmarks: [
        museum,
        { ...museum, id: "poi:9", longitude: 30.53, name: "Farther" },
      ],
      areas: { poiLabels: [], landuse: [], waterLabels: [], water: [] },
    }));
    const fakeMap = makeFakeMap();
    Object.assign(fakeMap, {
      // The view has the same museum loaded: one archive id, one landmark.
      querySourceFeatures: vi.fn(() => [
        {
          id: 2,
          geometry: { type: "Point", coordinates: [30.5235, 50.4501] },
          properties: { kind: "museum", name: "Museum" },
        },
      ]),
    });
    const renderer = createMapLibreRenderer({
      createMap: (_options: MapOptions) => fakeMap as unknown as MapLibreMap,
      fetchLandmarkTile,
    });
    const at = { longitude: 30.5234, latitude: 50.4501 };

    const preload = await renderer.preloadLandmarks?.({
      west: 30.52,
      east: 30.527,
      south: 50.448,
      north: 50.452,
    });
    expect(preload?.fetched).toBeGreaterThan(0);
    for (const [tile] of fetchLandmarkTile.mock.calls as unknown as [
      { z: number },
    ][]) {
      expect(tile.z).toBe(15);
    }
    // Read ahead, answered even before a map is mounted.
    expect(renderer.landmarksNear?.(at, 1_000).map((l) => l.id)).toEqual([
      "poi:2",
      "poi:9",
    ]);
  });

  it("joins areas in reach once, a tile both hold read from the tiles ahead", async () => {
    const at = { longitude: 30.5234, latitude: 50.4501 };
    const holds = (tile: TileId) => {
      const b = tileBounds(tile);
      return (
        b.west <= at.longitude &&
        at.longitude < b.east &&
        b.south <= at.latitude &&
        at.latitude < b.north
      );
    };
    let home: TileId | undefined;
    const rect = (west: number, south: number, east: number, north: number) => [
      [
        [west, south],
        [east, south],
        [east, north],
        [west, north],
        [west, south],
      ] as [number, number][],
    ];
    const fetchLandmarkTile = vi.fn(async (tile: TileId) => {
      if (!holds(tile)) {
        return {
          landmarks: [],
          areas: { poiLabels: [], landuse: [], waterLabels: [], water: [] },
        };
      }
      home = tile;
      const b = tileBounds(tile);
      return {
        landmarks: [],
        areas: {
          poiLabels: [
            {
              id: 7,
              name: "Park",
              point: [at.longitude, at.latitude] as const,
            },
          ],
          landuse: [
            {
              id: 7,
              kind: "park",
              polygons: [rect(b.west, b.south, b.east, b.north)],
              tile,
            },
          ],
          waterLabels: [],
          water: [],
        },
      };
    });
    const fakeMap = makeFakeMap();
    fakeMap.sources.set("basemap", { setData: vi.fn() });
    const querySourceFeatures = vi.fn(
      (_source: string, { sourceLayer }: { sourceLayer: string }) => {
        const b = tileBounds(home!);
        const tile = { _z: home!.z, _x: home!.x, _y: home!.y };
        if (sourceLayer === "pois") {
          return [
            {
              id: 7,
              geometry: {
                type: "Point",
                coordinates: [at.longitude, at.latitude],
              },
              properties: { kind: "park", name: "Park" },
            },
            // A park out of reach: its label is not joined.
            {
              id: 8,
              geometry: { type: "Point", coordinates: [31, 50.4501] },
              properties: { kind: "park", name: "Far" },
            },
          ];
        }
        if (sourceLayer === "landuse") {
          return [
            // The same tile from the view, rounded otherwise and past its edge.
            {
              id: 7,
              ...tile,
              geometry: {
                type: "Polygon",
                coordinates: rect(
                  b.west - 1e-4,
                  b.south,
                  b.east + 1e-7,
                  b.north - 1e-7,
                ),
              },
              properties: { kind: "park" },
            },
            {
              id: 8,
              geometry: {
                type: "Polygon",
                coordinates: rect(30.99, 50.44, 31.01, 50.46),
              },
              properties: { kind: "park" },
            },
            // Housing is never an area.
            {
              id: 9,
              ...tile,
              geometry: {
                type: "Polygon",
                coordinates: rect(b.west, b.south, b.east, b.north),
              },
              properties: { kind: "residential" },
            },
          ];
        }
        return [];
      },
    );
    Object.assign(fakeMap, { querySourceFeatures });
    const renderer = createMapLibreRenderer({
      createMap: (_options: MapOptions) => fakeMap as unknown as MapLibreMap,
      fetchLandmarkTile,
    });
    renderer.mount(document.createElement("div"));
    fakeMap.emit("load");
    await renderer.preloadLandmarks?.({
      west: at.longitude - 0.001,
      east: at.longitude + 0.001,
      south: at.latitude - 0.001,
      north: at.latitude + 0.001,
    });

    const areas = renderer.areasNear?.(at, 500) ?? [];
    renderer.landmarksNear?.(at, 500);

    expect(areas.map((area) => [area.id, area.polygons.length])).toEqual([
      ["poi:7", 1],
    ]);
    const b = tileBounds(home!);
    expect(areas[0]!.polygons[0]![0]![0]).toEqual([b.west, b.south]);
    // Each layer is asked for once, whoever asks in the same turn.
    const layers = querySourceFeatures.mock.calls.map(
      ([, { sourceLayer }]) => sourceLayer,
    );
    expect(layers.sort()).toEqual(["landuse", "pois", "water"]);
  });
});

describe("obstacles the basemap draws", () => {
  const square = (x: number, y: number) => ({
    type: "Polygon",
    coordinates: [
      [
        [x, y],
        [x + 0.0001, y],
        [x + 0.0001, y + 0.0001],
        [x, y + 0.0001],
        [x, y],
      ],
    ],
  });
  const bounds = { west: 30.52, south: 50.44, east: 30.53, north: 50.46 };

  it("answers what the building and water layers paint inside the box", () => {
    const fakeMap = makeFakeMap();
    const filter = ["in", ["get", "kind"], ["literal", ["building"]]];
    fakeMap.layers.set("buildings", {
      id: "buildings",
      source: "basemap",
      sourceLayer: "buildings",
      filter,
    });
    fakeMap.layers.set("buildings-flat", {
      id: "buildings-flat",
      source: "basemap",
      sourceLayer: "buildings",
      filter,
    });
    fakeMap.layers.set("water", {
      id: "water",
      source: "basemap",
      sourceLayer: "water",
    });
    fakeMap.sources.set("basemap", { setData: vi.fn() });
    const querySourceFeatures = vi.fn(
      (_source: string, query: { sourceLayer: string }) =>
        query.sourceLayer === "buildings"
          ? [
              { geometry: square(30.5234, 50.4501), properties: {} },
              // A tower the data measures stands at its own height, and a
              // walkway it carries starts overhead.
              {
                geometry: square(30.5244, 50.4511),
                properties: { height: 48, min_height: 6 },
              },
              // Far outside the box: never an obstacle to this walk.
              { geometry: square(31.5, 51.5), properties: {} },
              // A line is not ground anything stands on.
              {
                geometry: {
                  type: "LineString",
                  coordinates: [
                    [30.5234, 50.4501],
                    [30.5235, 50.4502],
                  ],
                },
                properties: {},
              },
            ]
          : [
              {
                geometry: {
                  type: "MultiPolygon",
                  coordinates: [square(30.525, 50.45).coordinates],
                },
                properties: {},
              },
            ],
    );
    Object.assign(fakeMap, { querySourceFeatures });
    const renderer = readyRenderer(fakeMap);

    const obstacles = renderer.obstaclesWithin?.(bounds);

    // The generic extrusion no longer carries the Motherland's terraces;
    // their own layer does.
    expect(querySourceFeatures).toHaveBeenCalledWith("basemap", {
      sourceLayer: "buildings",
      filter: withoutMotherlandTerraces(filter as FilterSpecification),
    });
    // The flat and the raised layers are the same footprints, asked once.
    expect(
      querySourceFeatures.mock.calls.filter(
        ([, query]) => query.sourceLayer === "buildings",
      ),
    ).toHaveLength(1);
    expect(obstacles?.map((obstacle) => obstacle.kind)).toEqual([
      "building",
      "water",
    ]);
    expect(obstacles?.[0]?.polygons).toEqual([
      square(30.5234, 50.4501).coordinates,
      square(30.5244, 50.4511).coordinates,
    ]);
    // Unmeasured buildings stand as tall as the style raises them.
    expect(obstacles?.[0]?.heights).toEqual([
      BUILDING_DEFAULT_HEIGHT_METERS,
      48,
    ]);
    expect(obstacles?.[0]?.bases).toEqual([0, 6]);
    expect(obstacles?.[1]?.polygons).toHaveLength(1);
    expect(obstacles?.[1]?.heights).toBeUndefined();
  });

  it("answers nothing before a map is mounted", () => {
    const renderer = createMapLibreRenderer({
      createMap: (_options: MapOptions) =>
        makeFakeMap() as unknown as MapLibreMap,
    });
    expect(renderer.obstaclesWithin?.(bounds)).toEqual([]);
  });

  it("answers the green areas the parks layer paints inside the box", () => {
    const fakeMap = makeFakeMap();
    fakeMap.sources.set("basemap", { setData: vi.fn() });
    const querySourceFeatures = vi.fn(() => [
      { geometry: square(30.5234, 50.4501), properties: { kind: "park" } },
      {
        geometry: {
          type: "MultiPolygon",
          coordinates: [
            square(30.524, 50.451).coordinates,
            square(31.5, 51.5).coordinates,
          ],
        },
        properties: { kind: "forest" },
      },
      // Landuse the parks layer does not paint green is no green area.
      { geometry: square(30.525, 50.45), properties: { kind: "industrial" } },
    ]);
    Object.assign(fakeMap, { querySourceFeatures });

    const areas = readyRenderer(fakeMap).greenAreasWithin?.(bounds);

    expect(areas).toEqual([
      { kind: "park", polygon: square(30.5234, 50.4501).coordinates },
      { kind: "forest", polygon: square(30.524, 50.451).coordinates },
    ]);
  });

  it("draws the Motherland's terraces as its own ground, once", () => {
    const fakeMap = makeFakeMap();
    const styleFilter: FilterSpecification = [
      "in",
      ["get", "kind"],
      ["literal", ["building", "building_part"]],
    ];
    fakeMap.layers.set("buildings", {
      id: "buildings",
      source: "basemap",
      sourceLayer: "buildings",
      filter: styleFilter,
    });
    readyRenderer(fakeMap);

    const terraces = fakeMap.layers.get(MOTHERLAND_TERRACE_LAYER_ID);
    expect(terraces).toMatchObject({
      type: "fill-extrusion",
      source: "basemap",
      "source-layer": "buildings",
      filter: ["all", styleFilter, MOTHERLAND_TERRACES],
    });
    expect(
      (terraces?.["paint"] as Record<string, unknown>)["fill-extrusion-color"],
    ).toBe(MOTHERLAND_TERRACE_COLORS.light);
    expect(fakeMap.layers.get("buildings")?.["filter"]).toEqual(
      withoutMotherlandTerraces(styleFilter),
    );

    // Presentation applied again — a style event — adds nothing twice.
    const calls = fakeMap.setFilter.mock.calls.length;
    fakeMap.emit("styledata");
    expect(fakeMap.setFilter.mock.calls.length).toBe(calls);
  });

  it("stands the Motherland plinth in for the drum the cut-out takes away", () => {
    const motherland = {
      west: 30.562,
      south: 50.426,
      east: 30.564,
      north: 50.427,
    };
    const styleFilter: FilterSpecification = [
      "in",
      ["get", "kind"],
      ["literal", ["building", "building_part"]],
    ];
    const answer = (filter: FilterSpecification) => {
      const fakeMap = makeFakeMap();
      fakeMap.layers.set("buildings", {
        id: "buildings",
        source: "basemap",
        sourceLayer: "buildings",
        filter,
      });
      fakeMap.sources.set("basemap", { setData: vi.fn() });
      Object.assign(fakeMap, { querySourceFeatures: vi.fn(() => []) });
      return readyRenderer(fakeMap).obstaclesWithin?.(motherland) ?? [];
    };

    // The basemap's own statue is still drawn: it is the obstacle, alone.
    expect(answer(styleFilter)).toEqual([]);

    const plinth = answer(withoutMotherland(styleFilter));
    expect(plinth).toHaveLength(1);
    expect(plinth[0]?.kind).toBe("building");
    expect(plinth[0]?.heights).toEqual([MOTHERLAND_PEDESTAL_HEIGHT_METERS]);
    const ring = plinth[0]?.polygons[0]?.[0] ?? [];
    const longitudes = ring.map(([longitude]) => longitude);
    expect(Math.min(...longitudes)).toBeLessThan(
      MOTHERLAND_MONUMENT_LOCATION.lng,
    );
    expect(Math.max(...longitudes)).toBeGreaterThan(
      MOTHERLAND_MONUMENT_LOCATION.lng,
    );
  });
});

describe("roads the basemap carries", () => {
  const bounds = { west: 30.52, south: 50.44, east: 30.53, north: 50.46 };

  it("answers the roads layer's lines inside the box, attributes verbatim", () => {
    const fakeMap = makeFakeMap();
    fakeMap.sources.set("basemap", { setData: vi.fn() });
    const querySourceFeatures = vi.fn(() => [
      {
        geometry: {
          type: "LineString",
          coordinates: [
            [30.521, 50.45],
            [30.522, 50.45],
          ],
        },
        properties: { kind: "path", kind_detail: "footway" },
      },
      {
        geometry: {
          type: "MultiLineString",
          coordinates: [
            [
              [30.523, 50.45],
              [30.524, 50.45],
            ],
            // A piece of the same feature far outside the box is left out.
            [
              [31.5, 51.5],
              [31.6, 51.5],
            ],
          ],
        },
        properties: { kind: "minor_road", is_bridge: true },
      },
      // Outside the box altogether.
      {
        geometry: {
          type: "LineString",
          coordinates: [
            [31.5, 51.5],
            [31.6, 51.5],
          ],
        },
        properties: { kind: "path" },
      },
      // No kind, nothing to say how it is walked.
      {
        geometry: {
          type: "LineString",
          coordinates: [
            [30.521, 50.451],
            [30.522, 50.451],
          ],
        },
        properties: {},
      },
    ]);
    Object.assign(fakeMap, { querySourceFeatures });
    const renderer = readyRenderer(fakeMap);

    const roads = renderer.roadsWithin?.(bounds);

    expect(querySourceFeatures).toHaveBeenCalledWith("basemap", {
      sourceLayer: "roads",
    });
    expect(roads).toEqual([
      {
        kind: "path",
        kindDetail: "footway",
        lines: [
          [
            [30.521, 50.45],
            [30.522, 50.45],
          ],
        ],
      },
      {
        kind: "minor_road",
        isBridge: true,
        lines: [
          [
            [30.523, 50.45],
            [30.524, 50.45],
          ],
        ],
      },
    ]);
  });

  it("answers nothing before a map is mounted", () => {
    const renderer = createMapLibreRenderer({
      createMap: (_options: MapOptions) =>
        makeFakeMap() as unknown as MapLibreMap,
    });
    expect(renderer.roadsWithin?.(bounds)).toEqual([]);
  });

  it("adds the roads read ahead for a walk, from the archive only", async () => {
    const fetchRoadTile = vi.fn(async () => [
      {
        kind: "path",
        kindDetail: "footway",
        lines: [
          [
            [30.522, 50.45],
            [30.523, 50.45],
          ] as [number, number][],
        ],
      },
    ]);
    const renderer = createMapLibreRenderer({
      createMap: (_options: MapOptions) =>
        makeFakeMap() as unknown as MapLibreMap,
      fetchRoadTile,
    });

    const preload = await renderer.preloadRoads?.(bounds);
    expect(preload?.fetched).toBeGreaterThan(0);
    expect(fetchRoadTile).toHaveBeenCalledTimes(preload!.fetched);
    for (const [tile] of fetchRoadTile.mock.calls as unknown as [
      { z: number },
    ][]) {
      expect(tile.z).toBe(14);
    }
    // Read ahead, answered even before a map is mounted.
    expect(renderer.roadsWithin?.(bounds)?.length).toBe(preload!.fetched);
  });
});

describe("a card that talks", () => {
  it("opens beneath the title, stands over the body, and stays at close range", () => {
    const fakeMap = makeFakeMap();
    const { markers, createLabelMarker } = labelMarkers();
    const renderer = readyRenderer(fakeMap, createLabelMarker);
    renderer.setObservedPosition(OBSERVED);
    fakeMap.camera.zoom = MAP_BODY_HANDOVER_ZOOM + 0.5;

    renderer.setObservedPositionLabel({
      title: "x0skai",
      detail: "70 m from this device",
      at: [30.5244, 50.4501],
      speech: "Right. That way.",
    });

    const marker = markers.at(-1);
    expect(marker?.center).toEqual([30.5244, 50.4501]);
    const speech = marker?.element.querySelector<HTMLElement>(
      '[data-part="speech"]',
    );
    expect(speech?.textContent).toBe("Right. That way.");
    expect(speech?.style.opacity).toBe("1");
    expect(marker?.element.hidden).toBe(false);

    renderer.setObservedPositionLabel({
      title: "x0skai",
      detail: "This device",
    });
    expect(speech?.style.opacity).toBe("0");
    expect(speech?.style.maxHeight).toBe("0px");
    // Silent again at close range, the body speaks for itself.
    expect(marker?.element.hidden).toBe(true);
    expect(marker?.center).toEqual([30.5234, 50.4501]);
  });
});

describe("pinned landmarks", () => {
  const landmark = (id: string, weight: number, longitude = 30.5636) => ({
    id,
    longitude,
    latitude: 50.4267,
    kind: "monument" as const,
    weight,
    title: id,
  });

  it("draws beneath the observed position and survives a style swap", () => {
    const fakeMap = makeFakeMap();
    const order: string[] = [];
    fakeMap.addLayer.mockImplementation(
      (layer: Record<string, unknown>, before?: string) => {
        const id = String(layer.id);
        fakeMap.layers.set(id, layer);
        const at = before === undefined ? -1 : order.indexOf(before);
        if (at < 0) order.push(id);
        else order.splice(at, 0, id);
      },
    );
    const renderer = readyRenderer(fakeMap, labelMarkers().createLabelMarker);
    renderer.setObservedPosition(OBSERVED);
    renderer.setPinnedLandmarks?.([landmark("kyiv.motherland", 1)]);

    expect(fakeMap.sources.has(PINNED_LANDMARKS_SOURCE_ID)).toBe(true);
    expect(order.indexOf(PINNED_LANDMARKS_POINT_LAYER_ID)).toBeLessThan(
      order.indexOf(OBSERVED_POSITION_POINT_LAYER_ID),
    );

    renderer.setAppearance("dark");
    fakeMap.reloadStyle();
    expect(fakeMap.layers.has(PINNED_LANDMARKS_GLOW_LAYER_ID)).toBe(true);
  });

  it("names a landmark only from the zoom its weight earns", () => {
    const fakeMap = makeFakeMap();
    const { markers, createLabelMarker } = labelMarkers();
    const renderer = readyRenderer(fakeMap, createLabelMarker);
    fakeMap.camera.zoom = 12;
    // Far enough apart on screen that only zoom decides.
    renderer.setPinnedLandmarks?.([
      landmark("heavy", 1),
      landmark("light", 0, 30.9636),
    ]);

    expect(markers).toHaveLength(2);
    expect(markers[0]?.element.hidden).toBe(false);
    expect(markers[1]?.element.hidden).toBe(true);

    fakeMap.camera.zoom = 15;
    fakeMap.emit("zoom");
    expect(markers[1]?.element.hidden).toBe(false);
  });

  it("clears layers and cards with an empty list", () => {
    const fakeMap = makeFakeMap();
    const { markers, createLabelMarker } = labelMarkers();
    const renderer = readyRenderer(fakeMap, createLabelMarker);
    renderer.setPinnedLandmarks?.([landmark("kyiv.motherland", 1)]);
    renderer.setPinnedLandmarks?.([]);

    expect(fakeMap.sources.has(PINNED_LANDMARKS_SOURCE_ID)).toBe(false);
    expect(fakeMap.layers.has(PINNED_LANDMARKS_GLOW_LAYER_ID)).toBe(false);
    expect(markers[0]?.removed).toBe(true);
  });
});

describe("fog marks", () => {
  const cell = {
    id: "8928308280fffff",
    center: { longitude: 30.5234, latitude: 50.4501 },
    boundary: [
      [30.522, 50.449],
      [30.525, 50.449],
      [30.526, 50.451],
      [30.523, 50.452],
    ] as const,
  };

  it("draws marked cells once the map is ready, and keeps them over a style swap", () => {
    const fakeMap = makeFakeMap();
    const renderer = createMapLibreRenderer({
      createMap: (_options: MapOptions) => fakeMap as unknown as MapLibreMap,
    });
    renderer.mount(document.createElement("div"));
    renderer.setFogMarks?.([{ cell, state: "available" }]);
    expect(fakeMap.addSource).not.toHaveBeenCalled();

    fakeMap.emit("load");
    expect(fakeMap.sources.has(FOG_MARKS_SOURCE_ID)).toBe(true);
    expect(fakeMap.layers.has(FOG_MARKS_FILL_LAYER_ID)).toBe(true);
    expect(fakeMap.layers.has(FOG_MARKS_OUTLINE_LAYER_ID)).toBe(true);

    renderer.setFogMarks?.([{ cell, state: "revealing", progress: 0.5 }]);
    const data = fakeMap.sources.get(FOG_MARKS_SOURCE_ID)?.setData.mock
      .calls[0]?.[0] as {
      features: {
        properties: { state: string; progress: number; pulse: number };
        geometry: { coordinates: number[][][] };
      }[];
    };
    const properties = data.features[0]?.properties;
    expect(properties).toEqual({
      state: "revealing",
      progress: 0.5,
      pulse: expect.any(Number),
    });
    expect(properties?.pulse).toBeGreaterThanOrEqual(0);
    expect(properties?.pulse).toBeLessThanOrEqual(1);
    // The ring is closed for the polygon, never left open.
    const ring = data.features[0]?.geometry.coordinates[0] ?? [];
    expect(ring.at(-1)).toEqual(ring[0]);

    renderer.setAppearance("dark");
    fakeMap.reloadStyle();
    expect(fakeMap.layers.has(FOG_MARKS_FILL_LAYER_ID)).toBe(true);
  });

  it("clears every mark with an empty list", () => {
    const fakeMap = makeFakeMap();
    const renderer = readyRenderer(fakeMap);
    renderer.setFogMarks?.([{ cell, state: "available" }]);
    renderer.setFogMarks?.([]);

    expect(fakeMap.sources.has(FOG_MARKS_SOURCE_ID)).toBe(false);
    expect(fakeMap.layers.has(FOG_MARKS_FILL_LAYER_ID)).toBe(false);
    expect(fakeMap.layers.has(FOG_MARKS_OUTLINE_LAYER_ID)).toBe(false);
  });

  it("hands its fog on and answers taps from it", () => {
    const fakeMap = makeFakeMap();
    Object.assign(fakeMap, { queryRenderedFeatures: () => [] });
    let revealed = false;
    const fog = {
      isActive: () => true,
      cellAt: () => cell,
      isRevealed: () => revealed,
      frontier: () => [],
      reveal: vi.fn(),
      subscribe: () => () => undefined,
    };
    const renderer = createMapLibreRenderer({
      createMap: (_options: MapOptions) => fakeMap as unknown as MapLibreMap,
      fog,
    });
    renderer.mount(document.createElement("div"));
    fakeMap.emit("load");
    const tapped = vi.fn();
    renderer.subscribeGroundTap?.(tapped);
    const tap = { point: { x: 10, y: 10 }, lngLat: { lng: 30.6, lat: 50.4 } };

    fakeMap.emit("click", tap);
    revealed = true;
    fakeMap.emit("click", tap);

    expect(renderer.fog).toBe(fog);
    expect(tapped.mock.calls.map(([value]) => value.ground)).toEqual([
      "fog",
      "open",
    ]);
  });
});

describe("bridge structures", () => {
  const line = (...points: [number, number][]) => ({
    geometry: { type: "LineString", coordinates: points },
  });
  function bridgeMap(): FakeMap {
    const fakeMap = makeFakeMap();
    fakeMap.camera.zoom = 16;
    fakeMap.layers.set("roads", { id: "roads", source: "basemap" });
    fakeMap.sources.set("basemap", { setData: vi.fn() });
    Object.assign(fakeMap, {
      querySourceFeatures: vi.fn(() => [
        {
          ...line([30.58, 50.43], [30.585, 50.43], [30.59, 50.43]),
          properties: { kind: "major_road", is_bridge: true },
        },
        {
          ...line([30.575, 50.43], [30.58, 50.43]),
          properties: { kind: "major_road" },
        },
      ]),
    });
    return fakeMap;
  }

  it("raises decks and piers once the view's roads have loaded", () => {
    const fakeMap = bridgeMap();
    readyRenderer(fakeMap);
    expect(fakeMap.sources.has("nilx-one-bridge-structures")).toBe(false);

    fakeMap.emit("idle");

    expect(fakeMap.sources.has("nilx-one-bridge-structures")).toBe(true);
    expect(fakeMap.layers.has("nilx-one-bridge-decks")).toBe(true);
    expect(fakeMap.layers.has("nilx-one-bridge-piers")).toBe(true);
  });

  it("builds nothing zoomed out, where the flat deck says enough", () => {
    const fakeMap = bridgeMap();
    fakeMap.camera.zoom = 12;
    readyRenderer(fakeMap);
    fakeMap.emit("idle");
    expect(fakeMap.sources.has("nilx-one-bridge-structures")).toBe(false);
  });

  it("hides them in flat presentation and restores them after a style swap", () => {
    const fakeMap = bridgeMap();
    const renderer = readyRenderer(fakeMap);
    fakeMap.emit("idle");

    renderer.setDimension("flat");
    expect(fakeMap.layout.get("nilx-one-bridge-decks.visibility")).toBe("none");
    expect(fakeMap.layout.get("nilx-one-bridge-piers.visibility")).toBe("none");

    renderer.setAppearance("dark");
    fakeMap.reloadStyle();
    expect(fakeMap.layers.has("nilx-one-bridge-decks")).toBe(true);
    // Repainted for the new appearance.
    expect(
      (
        fakeMap.layers.get("nilx-one-bridge-decks")?.paint as Record<
          string,
          unknown
        >
      )["fill-extrusion-color"],
    ).toBe("#33474e");
    expect(
      (
        fakeMap.layers.get("nilx-one-bridge-decks")?.layout as {
          visibility?: string;
        }
      )?.visibility,
    ).toBe("none");
  });

  it("does not upload the same bridges again when the view settles unchanged", () => {
    const fakeMap = bridgeMap();
    readyRenderer(fakeMap);
    fakeMap.emit("idle");
    const source = fakeMap.sources.get("nilx-one-bridge-structures");
    fakeMap.emit("idle");
    fakeMap.emit("idle");
    expect(source?.setData).not.toHaveBeenCalled();
  });
});

it("anchors an independent Avaia label without a device observation", () => {
  const fakeMap = makeFakeMap();
  const { markers, createLabelMarker } = labelMarkers();
  const renderer = readyRenderer(fakeMap, createLabelMarker);
  renderer.setObservedPositionLabel({
    title: "x0skai",
    bodyId: "avaia",
    at: [30.52, 50.45],
  });
  expect(markers).toHaveLength(1);
  expect(markers[0]?.center).toEqual([30.52, 50.45]);
  renderer.setObservedPosition(null);
  expect(markers[0]?.removed).toBe(false);
  renderer.setObservedPositionLabel(null);
  expect(markers[0]?.removed).toBe(true);
});

describe("xPing far-view beacon", () => {
  const drone = (
    lngLat: readonly [number, number],
    kind?: "xping" | "street" | "yard",
  ) => ({
    id:
      kind === undefined || kind === "xping"
        ? "system:xPing"
        : `ambient:${kind}`,
    lngLat,
    bearingDeg: 0,
    phase: 0,
    reducedMotion: true,
    ...(kind === undefined ? {} : { kind }),
  });

  it("marks xPing where its true-size body is too small to see, and hands back closer in", () => {
    const fakeMap = makeFakeMap();
    const { markers, createLabelMarker } = labelMarkers();
    const renderer = readyRenderer(fakeMap, createLabelMarker);
    fakeMap.camera.zoom = 15;

    renderer.systemDrone!.upsert(drone([30.45, 50.45]));

    const beacon = markers.find((m) =>
      m.element.classList.contains(XPING_BEACON_CLASS),
    );
    expect(beacon?.center).toEqual([30.45, 50.45]);
    expect(beacon?.element.hidden).toBe(false);

    renderer.systemDrone!.upsert(drone([30.46, 50.46]));
    expect(beacon?.center).toEqual([30.46, 50.46]);

    fakeMap.camera.zoom = MAP_BODY_HANDOVER_ZOOM + 1;
    fakeMap.emit("zoom");
    expect(beacon?.element.hidden).toBe(true);

    renderer.systemDrone!.remove("system:xPing");
    expect(beacon?.removed).toBe(true);
  });

  it("gives ambient drones no beacon", () => {
    const fakeMap = makeFakeMap();
    const { markers, createLabelMarker } = labelMarkers();
    const renderer = readyRenderer(fakeMap, createLabelMarker);
    fakeMap.camera.zoom = 15;

    renderer.systemDrone!.upsert(drone([30.45, 50.45], "street"));

    expect(
      markers.some((m) => m.element.classList.contains(XPING_BEACON_CLASS)),
    ).toBe(false);
  });
});

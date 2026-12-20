// © 2026 aiaiaiai · aiaiaiai.org
// SPDX-License-Identifier: MPL-2.0

import type { AvatarHandle } from "@nilx-one/map-contract";
import type { Map as MapLibreMap } from "maplibre-gl";
import { describe, expect, it, vi } from "vitest";

import type { FootprintSource } from "./movement-ribbon-layer";

const created = vi.hoisted(
  () =>
    [] as {
      footprints: FootprintSource;
      observe: ReturnType<typeof vi.fn>;
      remove: ReturnType<typeof vi.fn>;
      setAppearance: ReturnType<typeof vi.fn>;
      dispose: ReturnType<typeof vi.fn>;
    }[],
);
vi.mock("./movement-ribbon-layer", () => ({
  MOVEMENT_RIBBON_LAYER_ID: "nilx-one-movement-ribbons",
  createMovementRibbonLayer: (options: { footprints: FootprintSource }) => {
    const layer = {
      id: "nilx-one-movement-ribbons",
      type: "custom",
      footprints: options.footprints,
      observe: vi.fn(),
      remove: vi.fn(),
      setAppearance: vi.fn(),
      dispose: vi.fn(),
    };
    created.push(layer);
    return layer;
  },
}));
// The bodies themselves are not under test here.
vi.mock("./avatar-layer", () => ({
  createAvatarLayer: () => ({
    id: "nilx-one-local-avatars",
    type: "custom",
    setCamera: () => undefined,
    upsert: () => undefined,
    remove: () => undefined,
    upsertDrone: () => false,
    upsertAnimal: () => undefined,
    setFlightLoot: () => undefined,
    hasInstances: () => false,
    assetsSettled: () => true,
  }),
}));

import { createMapLibreRenderer } from "./index";

/** The published style's order: a world label first, buildings, then labels. */
const STYLE_LAYERS = [
  { id: "background", type: "background" },
  { id: "world-country-label", type: "symbol" },
  {
    id: "buildings-flat",
    type: "fill",
    source: "basemap",
    sourceLayer: "buildings",
  },
  {
    id: "buildings",
    type: "fill-extrusion",
    source: "basemap",
    sourceLayer: "buildings",
  },
  { id: "pois", type: "circle" },
  { id: "water-labels", type: "symbol" },
  { id: "road-labels-major", type: "symbol" },
];

function styledMap(options: { buildings?: boolean } = {}) {
  const listeners = new Map<string, Set<(payload?: unknown) => void>>();
  const style = STYLE_LAYERS.filter(
    (layer) => options.buildings !== false || !layer.id.startsWith("buildings"),
  );
  const added: { id: string; before: string | undefined }[] = [];
  const building = {
    geometry: {
      type: "Polygon",
      coordinates: [
        [
          [30.5234, 50.4502],
          [30.5236, 50.4502],
          [30.5236, 50.4504],
          [30.5234, 50.4504],
          [30.5234, 50.4502],
        ],
      ],
    },
    properties: { height: 12 },
  };
  const known = {
    on(event: string, listener: (payload?: unknown) => void) {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event)!.add(listener);
      return proxy;
    },
    once(event: string, listener: (payload?: unknown) => void) {
      const once = (payload?: unknown) => {
        listeners.get(event)?.delete(once);
        listener(payload);
      };
      return known.on(event, once);
    },
    getCenter: () => ({ lng: 30.5234, lat: 50.4501 }),
    getZoom: () => 20,
    getBearing: () => 0,
    getPitch: () => 50,
    getPadding: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
    getStyle: () => ({ layers: style }),
    getLayer: (id: string) =>
      style.find((layer) => layer.id === id) ??
      (added.some((layer) => layer.id === id) ? { id } : undefined),
    getSource: (id: string) => (id === "basemap" ? {} : undefined),
    addLayer: (layer: { id: string }, before?: string) => {
      added.push({ id: layer.id, before });
    },
    querySourceFeatures: () => [building],
  };
  const emit = (event: string, payload?: unknown) => {
    for (const listener of [...(listeners.get(event) ?? [])]) listener(payload);
  };
  const proxy: MapLibreMap = new Proxy(known, {
    get: (target, property) =>
      property in target
        ? target[property as keyof typeof target]
        : () => undefined,
  }) as unknown as MapLibreMap;
  return { map: proxy, emit, added };
}

const walking: AvatarHandle = {
  id: "bond",
  modelId: "adam-study",
  lngLat: [30.5234, 50.4501],
  bearingDeg: 0,
  clipId: "walk",
  clipPhase: 0,
  scale: 1,
  visible: true,
  movementRibbon: "bond",
};

async function ready(options?: { buildings?: boolean }) {
  created.length = 0;
  const fake = styledMap(options);
  const renderer = createMapLibreRenderer({ createMap: () => fake.map });
  renderer.mount(document.createElement("div"));
  fake.emit("load");
  return { fake, renderer };
}

describe("movement ribbons in the renderer", () => {
  it("never load for a body that does not ask to be traced", async () => {
    const { renderer } = await ready();
    const { movementRibbon: _none, ...still } = walking;
    renderer.avatars.upsert(still);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(created).toHaveLength(0);
  });

  it("stand above the buildings and beneath the labels drawn over them", async () => {
    const { fake, renderer } = await ready();
    renderer.avatars.upsert(walking);
    await vi.waitFor(() => expect(created).toHaveLength(1));
    await vi.waitFor(() =>
      expect(fake.added).toContainEqual({
        id: "nilx-one-movement-ribbons",
        before: "water-labels",
      }),
    );
  });

  it("are fed the same body updates, removals and appearance as the bodies", async () => {
    const { renderer } = await ready();
    renderer.avatars.upsert(walking);
    await vi.waitFor(() => expect(created).toHaveLength(1));
    const layer = created[0]!;
    // The handle that asked for the layer is replayed once it arrives.
    expect(layer.observe).toHaveBeenCalledWith(walking);
    const next = { ...walking, lngLat: [30.52345, 50.4501] as const };
    renderer.avatars.upsert(next);
    expect(layer.observe).toHaveBeenLastCalledWith(next);
    renderer.avatars.remove("bond");
    expect(layer.remove).toHaveBeenCalledWith("bond");
    renderer.setAppearance("dark");
    expect(layer.setAppearance).toHaveBeenLastCalledWith("dark");
  });

  it("lean only on footprints the map paints, and report none without them", async () => {
    const { renderer } = await ready();
    renderer.avatars.upsert(walking);
    await vi.waitFor(() => expect(created).toHaveLength(1));
    const box = { west: 30.52, south: 50.44, east: 30.53, north: 50.46 };
    expect(created[0]!.footprints(box)).toHaveLength(1);

    const bare = await ready({ buildings: false });
    bare.renderer.avatars.upsert(walking);
    await vi.waitFor(() => expect(created).toHaveLength(1));
    expect(created[0]!.footprints(box)).toBeUndefined();
  });

  it("go with the map when it unmounts, and start afresh on the next mount", async () => {
    const { fake, renderer } = await ready();
    renderer.avatars.upsert(walking);
    await vi.waitFor(() => expect(created).toHaveLength(1));
    renderer.unmount();
    expect(created[0]!.dispose).toHaveBeenCalledTimes(1);

    renderer.mount(document.createElement("div"));
    fake.emit("load");
    renderer.avatars.upsert(walking);
    await vi.waitFor(() => expect(created).toHaveLength(2));
    expect(created[1]!.dispose).not.toHaveBeenCalled();
  });

  it("drop a layer whose code arrives after the map has gone", async () => {
    const { renderer } = await ready();
    renderer.avatars.upsert(walking);
    renderer.unmount();
    await vi.waitFor(() => expect(created).toHaveLength(1));
    expect(created[0]!.dispose).toHaveBeenCalledTimes(1);
  });
});

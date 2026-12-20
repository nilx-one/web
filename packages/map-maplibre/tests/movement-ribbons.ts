// © 2026 aiaiaiai · aiaiaiai.org
// SPDX-License-Identifier: MPL-2.0

import type { AvatarHandle, MapBounds } from "@nilx-one/map-contract";
import {
  Map as MapLibreMap,
  type GeoJSONSource,
  type StyleSpecification,
} from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";

import { createLocalFrame, type LocalPoint } from "../src/facade-edges";
import { createMovementRibbonLayer } from "../src/movement-ribbon-layer";

// The reference scene from the reactive city map direction: a Bond and an
// Avaia walking on opposite pavements of one street of white facades, past a
// corner, into an open square. Everything is a local fixture on a virtual
// clock: no tiles, no network, the same frames on every run.
// Run with `pnpm exec vite --host 127.0.0.1` and open this page, or use
// scripts/check-movement-ribbons-browser.mjs.

const frame = createLocalFrame(30.5234, 50.4501);
const box = (
  west: number,
  south: number,
  east: number,
  north: number,
): LocalPoint[] => [
  [west, south],
  [east, south],
  [east, north],
  [west, north],
  [west, south],
];
const buildings: { ring: LocalPoint[]; height: number }[] = [
  // North side of the street, with two alleys to turn into.
  { ring: box(-75, 9, -36, 30), height: 18 },
  { ring: box(-31, 9, -6, 28), height: 22 },
  { ring: box(-1, 9, 25, 31), height: 16 },
  // South side.
  { ring: box(-75, -30, -41, -9), height: 20 },
  { ring: box(-35, -27, -12, -9), height: 15 },
  { ring: box(-7, -32, 22, -9), height: 19 },
  // The far side of the square, out of a ribbon's reach.
  { ring: box(72, 30, 100, 60), height: 24 },
  { ring: box(78, -45, 105, -20), height: 17 },
];
const lngLatRing = (ring: LocalPoint[]) =>
  ring.map((point) => frame.toLngLat(point));
const buildingFeatures = {
  type: "FeatureCollection" as const,
  features: buildings.map(({ ring, height }) => ({
    type: "Feature" as const,
    properties: { height },
    geometry: { type: "Polygon" as const, coordinates: [lngLatRing(ring)] },
  })),
};

/** Piecewise-linear walks at a steady pace. */
const PACE = 1.4;
const routes: Record<"bond" | "avaia", LocalPoint[]> = {
  bond: [
    [-58, 5.2],
    [28, 5.2],
    [38, 9],
    [52, 19],
  ],
  avaia: [
    [-54, -5.2],
    [26, -5.2],
    [37, -8],
    [55, -13],
  ],
};
function along(
  route: LocalPoint[],
  metres: number,
): {
  point: LocalPoint;
  bearingDeg: number;
} {
  let left = Math.max(0, metres);
  for (let index = 0; index < route.length - 1; index += 1) {
    const [ax, ay] = route[index]!;
    const [bx, by] = route[index + 1]!;
    const length = Math.hypot(bx - ax, by - ay);
    const bearingDeg = (Math.atan2(bx - ax, by - ay) * 180) / Math.PI;
    if (left <= length || index === route.length - 2) {
      const t = Math.min(1, left / length);
      return { point: [ax + (bx - ax) * t, ay + (by - ay) * t], bearingDeg };
    }
    left -= length;
  }
  return { point: route[0]!, bearingDeg: 0 };
}

const params = new URLSearchParams(globalThis.location.search);
const dark = params.get("appearance") === "dark";
// The published styles' own colours for the ground, streets and buildings.
const palette = dark
  ? { ground: "#070c0e", street: "#132126", flat: "#203036", mass: "#26383f" }
  : { ground: "#f7f9fa", street: "#e6edef", flat: "#d8e2e5", mass: "#eef3f4" };

const style: StyleSpecification = {
  version: 8,
  sources: {
    fixture: { type: "geojson", data: buildingFeatures },
    bodies: {
      type: "geojson",
      data: { type: "FeatureCollection", features: [] },
    },
    street: {
      type: "geojson",
      data: {
        type: "FeatureCollection",
        features: [
          {
            type: "Feature",
            properties: {},
            geometry: {
              type: "LineString",
              coordinates: lngLatRing([
                [-90, 0],
                [30, 0],
                [70, 0],
              ]),
            },
          },
        ],
      },
    },
  },
  layers: [
    {
      id: "background",
      type: "background",
      paint: { "background-color": palette.ground },
    },
    {
      id: "roads-secondary",
      type: "line",
      source: "street",
      paint: { "line-color": palette.street, "line-width": 46 },
    },
    {
      id: "buildings-flat",
      type: "fill",
      source: "fixture",
      paint: { "fill-color": palette.flat, "fill-opacity": 0.5 },
    },
    {
      id: "buildings",
      type: "fill-extrusion",
      source: "fixture",
      paint: {
        "fill-extrusion-color": palette.mass,
        "fill-extrusion-height": ["get", "height"],
        "fill-extrusion-opacity": 0.92,
        "fill-extrusion-vertical-gradient": true,
      },
    },
    {
      id: "bodies",
      type: "circle",
      source: "bodies",
      paint: {
        "circle-radius": 7,
        "circle-color": ["get", "colour"],
        "circle-stroke-color": "#ffffff",
        "circle-stroke-width": 2,
        "circle-pitch-alignment": "map",
      },
    },
  ],
};

let clock = 0;
const host = {
  visibilityState: "visible" as DocumentVisibilityState,
  listeners: new Set<() => void>(),
  addEventListener(_type: string, listener: () => void) {
    host.listeners.add(listener);
  },
  removeEventListener(_type: string, listener: () => void) {
    host.listeners.delete(listener);
  },
};
let footprintsAvailable = true;
const layer = createMovementRibbonLayer({
  now: () => clock * 1000,
  document: host as unknown as Document,
  footprints: (bounds: MapBounds) =>
    footprintsAvailable
      ? buildingFeatures.features
          .map((feature) => feature.geometry.coordinates)
          .filter((rings) =>
            rings[0]!.some(
              ([lng, lat]) =>
                lng >= bounds.west &&
                lng <= bounds.east &&
                lat >= bounds.south &&
                lat <= bounds.north,
            ),
          )
      : undefined,
});
layer.setAppearance(dark ? "dark" : "light");

const map = new MapLibreMap({
  container: "map",
  style,
  center: frame.toLngLat([-6, 0]),
  // The follow camera's distance: a body is a few dozen pixels tall here.
  zoom: 20.3,
  pitch: 60,
  bearing: 78,
  canvasContextAttributes: { preserveDrawingBuffer: true, antialias: true },
  fadeDuration: 0,
  attributionControl: false,
});

let reducedMotion = false;
const renderTimes: number[] = [];
const originalRender = layer.render!.bind(layer);
layer.render = (gl, input) => {
  const start = performance.now();
  originalRender(gl, input);
  renderTimes.push(performance.now() - start);
};

function handle(
  id: "bond" | "avaia",
  metres: number,
  visible = true,
): AvatarHandle {
  const { point, bearingDeg } = along(routes[id], metres);
  return {
    id,
    modelId: id === "bond" ? "eva-study" : "avaia",
    lngLat: frame.toLngLat(point),
    bearingDeg,
    clipId: "walk",
    clipPhase: 0,
    scale: 1,
    visible,
    reducedMotion,
    movementRibbon: id,
  };
}

let distances = { bond: 0, avaia: 0 };
/** Keep the camera on the pair, a few metres ahead, as the follow camera does. */
let follow = true;
function followPair(): void {
  if (!follow) return;
  const bond = along(routes.bond, distances.bond);
  const avaia = along(routes.avaia, distances.avaia);
  const heading = ((bond.bearingDeg + avaia.bearingDeg) / 2) * (Math.PI / 180);
  map.jumpTo({
    center: frame.toLngLat([
      (bond.point[0] + avaia.point[0]) / 2 + Math.sin(heading) * 3,
      (bond.point[1] + avaia.point[1]) / 2 + Math.cos(heading) * 3,
    ]),
  });
}
function drawBodies(): void {
  (map.getSource("bodies") as GeoJSONSource).setData({
    type: "FeatureCollection",
    features: (["bond", "avaia"] as const).map((id) => ({
      type: "Feature",
      properties: { colour: id === "bond" ? "#1f5f8f" : "#55339a" },
      geometry: {
        type: "Point",
        coordinates: frame.toLngLat(along(routes[id], distances[id]).point),
      },
    })),
  });
}

function frameRendered(): Promise<void> {
  return new Promise((resolve) => {
    map.once("render", () => resolve());
    map.triggerRepaint();
  });
}

/** Advance the virtual clock, walking (or not) at 30 updates a second. */
async function advance(seconds: number, walking: boolean): Promise<void> {
  const steps = Math.round(seconds * 30);
  for (let step = 0; step < steps; step += 1) {
    clock += 1 / 30;
    if (walking) {
      distances = {
        bond: distances.bond + PACE / 30,
        avaia: distances.avaia + PACE / 30,
      };
      layer.observe(handle("bond", distances.bond));
      layer.observe(handle("avaia", distances.avaia));
    }
  }
  drawBodies();
  followPair();
  await frameRendered();
  await frameRendered();
}

/** Count ribbon-coloured pixels: blue-dominant and violet-dominant. */
function probe(): {
  blue: number;
  violet: number;
  blueCentroid: [number, number] | null;
  violetCentroid: [number, number] | null;
  bondPixel: [number, number];
  avaiaPixel: [number, number];
} {
  const canvas = map.getCanvas();
  const scratch = document.createElement("canvas");
  scratch.width = canvas.width;
  scratch.height = canvas.height;
  const context = scratch.getContext("2d")!;
  context.drawImage(canvas, 0, 0);
  const { data } = context.getImageData(0, 0, scratch.width, scratch.height);
  const ratio = scratch.width / canvas.clientWidth;
  const pixel = (id: "bond" | "avaia"): [number, number] => {
    const { x, y } = map.project(
      frame.toLngLat(along(routes[id], distances[id]).point),
    );
    return [x * ratio, y * ratio];
  };
  const bodies = [pixel("bond"), pixel("avaia")];
  // The body stand-ins' antialiased rims are blue and violet too: they are
  // the bodies, not ribbons, and are left out.
  const onBody = (x: number, y: number) =>
    bodies.some(([bx, by]) => Math.hypot(x - bx, y - by) < 12 * ratio);
  let blue = 0;
  let violet = 0;
  const sums = { blue: [0, 0], violet: [0, 0] };
  for (let index = 0; index < data.length; index += 4) {
    const r = data[index]!;
    const g = data[index + 1]!;
    const b = data[index + 2]!;
    const at = index / 4;
    if (onBody(at % scratch.width, Math.floor(at / scratch.width))) continue;
    if (b - r > 28 && g - r > 8 && b > g) {
      blue += 1;
      const pixel = index / 4;
      sums.blue[0]! += pixel % scratch.width;
      sums.blue[1]! += Math.floor(pixel / scratch.width);
    } else if (b - g > 28 && r - g > 10) {
      violet += 1;
      const pixel = index / 4;
      sums.violet[0]! += pixel % scratch.width;
      sums.violet[1]! += Math.floor(pixel / scratch.width);
    }
  }
  return {
    bondPixel: bodies[0]!,
    avaiaPixel: bodies[1]!,
    blue,
    violet,
    blueCentroid:
      blue === 0 ? null : [sums.blue[0]! / blue, sums.blue[1]! / blue],
    violetCentroid:
      violet === 0
        ? null
        : [sums.violet[0]! / violet, sums.violet[1]! / violet],
  };
}

const scene = {
  ready: new Promise<void>((resolve) =>
    map.once("load", () => {
      // Above the buildings, as the renderer inserts it beneath its labels.
      map.addLayer(layer, "bodies");
      drawBodies();
      resolve();
    }),
  ),
  advance,
  probe,
  stats: () => layer.stats(),
  renderTimes: () => {
    const times = [...renderTimes];
    renderTimes.length = 0;
    return times;
  },
  /** Whether the camera keeps to the pair as they walk. */
  follow(next: boolean) {
    follow = next;
  },
  /** Start the walk over from the top of the street. */
  restart(options: { reducedMotion?: boolean; footprints?: boolean } = {}) {
    reducedMotion = options.reducedMotion === true;
    footprintsAvailable = options.footprints !== false;
    distances = { bond: 0, avaia: 0 };
    layer.clear();
    clock += 30;
  },
  walkTo(metres: number) {
    distances = { bond: metres, avaia: metres };
  },
  camera(options: {
    center?: LocalPoint;
    zoom?: number;
    bearing?: number;
    pitch?: number;
  }) {
    map.jumpTo({
      ...(options.center === undefined
        ? {}
        : { center: frame.toLngLat(options.center) }),
      ...(options.zoom === undefined ? {} : { zoom: options.zoom }),
      ...(options.bearing === undefined ? {} : { bearing: options.bearing }),
      ...(options.pitch === undefined ? {} : { pitch: options.pitch }),
    });
  },
  hide() {
    host.visibilityState = "hidden";
    for (const listener of host.listeners) listener();
  },
  show() {
    host.visibilityState = "visible";
    for (const listener of host.listeners) listener();
  },
};
(globalThis as unknown as { ribbonScene: typeof scene }).ribbonScene = scene;

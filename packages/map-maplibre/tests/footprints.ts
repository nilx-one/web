// © 2026 aiaiaiai · aiaiaiai.org
// SPDX-License-Identifier: MPL-2.0

import type { AvatarHandle } from "@nilx-one/map-contract";
import {
  Map as MapLibreMap,
  type GeoJSONSource,
  type StyleSpecification,
} from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";

import { createRibbonLayer } from "../src/ribbon-layer";
import { createFootprintLayer } from "../src/footprint-layer";
import { createLocalFrame, type LocalPoint } from "../src/local-frame";

// The footprint reference scene: a Bond and an Avaia walking the opposite
// pavements of one street of white facades and into an open square, each
// leaving steps that fade behind them. Everything is a local fixture on a
// virtual clock: no tiles, no network, the same frames on every run.
// Run with `pnpm exec vite --host 127.0.0.1` and open this page, or use
// scripts/check-footprints-browser.mjs.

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
  // North side of the street, with two alleys.
  { ring: box(-75, 9, -36, 30), height: 18 },
  { ring: box(-31, 9, -6, 28), height: 22 },
  { ring: box(-1, 9, 25, 31), height: 16 },
  // South side.
  { ring: box(-75, -30, -41, -9), height: 20 },
  { ring: box(-35, -27, -12, -9), height: 15 },
  { ring: box(-7, -32, 22, -9), height: 19 },
  // The far side of the square.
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

/** Walking pace, and the ground one foot sweeps in a step of the clip. */
const PACE = 1.4;
const STEP_METERS = 0.72;
/** The published walk clip's footfalls, right foot first. */
const FOOTFALLS = [0.2222, 0.7222] as const;
type Seat = "bond" | "avaia";
const withRibbons = new URLSearchParams(location.search).has("ribbons");
const sidewalk = withRibbons ? 6 : 4;
const routes: Record<Seat, LocalPoint[]> = {
  bond: [
    [-58, sidewalk],
    [28, sidewalk],
    [36, 6],
    [56, 16],
  ],
  avaia: [
    [-55, -sidewalk],
    [26, -sidewalk],
    [36, -7],
    [56, -12],
  ],
};
function along(
  route: LocalPoint[],
  metres: number,
): { point: LocalPoint; bearingDeg: number } {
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
      // Neutral stand-ins for the bodies, so no pixel of theirs reads as a
      // print: the real studies are not what this scene is about.
      id: "bodies",
      type: "circle",
      source: "bodies",
      paint: {
        "circle-radius": 6,
        "circle-color": dark ? "#c9d2d6" : "#39464c",
        "circle-stroke-color": dark ? "#39464c" : "#ffffff",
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
const layer = createFootprintLayer({
  now: () => clock * 1000,
  document: host as unknown as Document,
});
layer.setAppearance(dark ? "dark" : "light");

const map = new MapLibreMap({
  container: "map",
  style,
  center: frame.toLngLat([-6, 0]),
  zoom: 20.8,
  pitch: 55,
  bearing: 90,
  canvasContextAttributes: { preserveDrawingBuffer: true, antialias: true },
  fadeDuration: 0,
  attributionControl: false,
});

let reducedMotion = false;
/** Set for one frame to read the map exactly as it is without any print. */
let withoutPrints = false;
const renderTimes: number[] = [];
const originalRender = layer.render!.bind(layer);
layer.render = (gl, input) => {
  if (withoutPrints) return;
  const start = performance.now();
  originalRender(gl, input);
  renderTimes.push(performance.now() - start);
};

let distances: Record<Seat, number> = { bond: 0, avaia: 0 };
function handle(id: Seat): AvatarHandle {
  const { point, bearingDeg } = along(routes[id], distances[id]);
  return {
    id,
    modelId: id === "bond" ? "adam-study" : "avaia",
    lngLat: frame.toLngLat(point),
    bearingDeg,
    clipId: reducedMotion ? "idle" : "walk",
    // The clip is paced by the ground walked, as the product paces it.
    clipPhase: (distances[id] / (2 * STEP_METERS)) % 1,
    scale: 1,
    visible: true,
    reducedMotion,
    footprints: { seat: id, footfallPhases: FOOTFALLS },
  };
}

/** Keep the camera on the pair, a few metres ahead, as the follow camera does. */
let follow = true;
function followPair(): void {
  if (!follow) return;
  const bond = along(routes.bond, distances.bond);
  const avaia = along(routes.avaia, distances.avaia);
  const heading = ((bond.bearingDeg + avaia.bearingDeg) / 2) * (Math.PI / 180);
  map.jumpTo({
    center: frame.toLngLat([
      (bond.point[0] + avaia.point[0]) / 2 + Math.sin(heading) * 4,
      (bond.point[1] + avaia.point[1]) / 2 + Math.cos(heading) * 4,
    ]),
  });
}
function drawBodies(): void {
  (map.getSource("bodies") as GeoJSONSource).setData({
    type: "FeatureCollection",
    features: (["bond", "avaia"] as const).map((id) => ({
      type: "Feature",
      properties: {},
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

/** Advance the virtual clock, walking (or not) at 60 updates a second. */
async function advance(seconds: number, walking: boolean): Promise<void> {
  const steps = Math.round(seconds * 60);
  for (let step = 0; step < steps; step += 1) {
    clock += 1 / 60;
    if (walking) {
      distances = {
        bond: distances.bond + PACE / 60,
        avaia: distances.avaia + PACE / 60,
      };
      layer.observe(handle("bond"));
      layer.observe(handle("avaia"));
    }
  }
  if (walking && ribbons)
    for (const seat of ["bond", "avaia"] as const)
      ribbons.observe({
        ...handle(seat),
        ribbonSource: "stance",
        subscriptionSubject: seat,
      });
  drawBodies();
  followPair();
  await frameRendered();
  await frameRendered();
}

interface Blob {
  readonly x: number;
  readonly y: number;
  readonly pixels: number;
  /** How far the colour stands out from the ground: a proxy for opacity. */
  readonly strength: number;
}

/** The drawn frame, read straight from the map's own WebGL framebuffer. */
function readFrame(): { data: Uint8Array; width: number; height: number } {
  const gl = map.getCanvas().getContext("webgl2")!;
  const width = gl.drawingBufferWidth;
  const height = gl.drawingBufferHeight;
  const data = new Uint8Array(width * height * 4);
  // Read the default framebuffer and give MapLibre back whatever it had.
  const bound = gl.getParameter(gl.FRAMEBUFFER_BINDING) as WebGLFramebuffer;
  if (bound !== null) gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, data);
  if (bound !== null) gl.bindFramebuffer(gl.FRAMEBUFFER, bound);
  return { data, width, height };
}

/**
 * What the prints alone add to the frame: the same frame drawn without them
 * and with them, compared pixel by pixel, then split into separate blobs of
 * Bond blue and Avaia violet. A print darkens a pale ground and lights a dark
 * one, so the colour is told by the change itself: Bond blue moves green
 * further than red, Avaia violet moves red further than green.
 */
async function probe(): Promise<{
  blue: number;
  violet: number;
  blueBlobs: Blob[];
  violetBlobs: Blob[];
  bondPixel: [number, number];
  avaiaPixel: [number, number];
}> {
  withoutPrints = true;
  await frameRendered();
  const before = readFrame();
  withoutPrints = false;
  await frameRendered();
  const { data, width, height } = readFrame();
  const ratio = width / map.getCanvas().clientWidth;
  const pixel = (id: Seat): [number, number] => {
    const { x, y } = map.project(
      frame.toLngLat(along(routes[id], distances[id]).point),
    );
    return [x * ratio, y * ratio];
  };
  // 0 none, 1 blue, 2 violet; rows top-down, as the screen reads.
  const kind = new Uint8Array(width * height);
  const strength = new Float32Array(width * height);
  let blue = 0;
  let violet = 0;
  for (let row = 0; row < height; row += 1) {
    const source = (height - 1 - row) * width * 4;
    for (let column = 0; column < width; column += 1) {
      const index = source + column * 4;
      const dr = data[index]! - before.data[index]!;
      const dg = data[index + 1]! - before.data[index + 1]!;
      const db = data[index + 2]! - before.data[index + 2]!;
      const change = Math.max(Math.abs(dr), Math.abs(dg), Math.abs(db));
      if (change < 10) continue;
      const at = row * width + column;
      const lean = (dg - dr) / change;
      if (lean > 0.2) {
        kind[at] = 1;
        blue += 1;
      } else if (lean < -0.1) {
        kind[at] = 2;
        violet += 1;
      } else continue;
      strength[at] = change;
    }
  }
  const blobs = (wanted: 1 | 2): Blob[] => {
    const seen = new Uint8Array(width * height);
    const found: Blob[] = [];
    const stack: number[] = [];
    for (let start = 0; start < kind.length; start += 1) {
      if (kind[start] !== wanted || seen[start] === 1) continue;
      let count = 0;
      let sx = 0;
      let sy = 0;
      let ss = 0;
      stack.push(start);
      seen[start] = 1;
      while (stack.length > 0) {
        const at = stack.pop()!;
        const x = at % width;
        const y = (at - x) / width;
        count += 1;
        sx += x;
        sy += y;
        ss += strength[at]!;
        for (let dy = -1; dy <= 1; dy += 1)
          for (let dx = -1; dx <= 1; dx += 1) {
            const nx = x + dx;
            const ny = y + dy;
            if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
            const next = ny * width + nx;
            if (kind[next] !== wanted || seen[next] === 1) continue;
            seen[next] = 1;
            stack.push(next);
          }
      }
      if (count >= 3)
        found.push({
          x: sx / count,
          y: sy / count,
          pixels: count,
          strength: ss / count,
        });
    }
    return found;
  };
  return {
    blue,
    violet,
    blueBlobs: blobs(1),
    violetBlobs: blobs(2),
    bondPixel: pixel("bond"),
    avaiaPixel: pixel("avaia"),
  };
}

const ribbons = withRibbons
  ? createRibbonLayer(map, () => buildings.map((b) => [lngLatRing(b.ring)]))
  : undefined;
const scene = {
  ribbonColors: () =>
    map.getLayer("nilx-movement-ribbons")
      ? Array.from(
          new Set(
            map
              .queryRenderedFeatures({ layers: ["nilx-movement-ribbons"] })
              .map((f) => f.properties?.["color"]),
          ),
        )
      : [],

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
  restart(options: { reducedMotion?: boolean } = {}) {
    reducedMotion = options.reducedMotion === true;
    distances = { bond: 0, avaia: 0 };
    ribbons?.remove("bond");
    ribbons?.remove("avaia");
    layer.clear();
    clock += 30;
  },
  walkTo(metres: number) {
    distances = { bond: metres, avaia: metres };
    // A body put somewhere is not a body that walked there.
    layer.remove("bond");
    layer.remove("avaia");
  },
  /** Look closely at the ground just behind one body. */
  closeUp(id: Seat, options: { behind: number; zoom: number; pitch: number }) {
    follow = false;
    const { point, bearingDeg } = along(routes[id], distances[id]);
    const heading = (bearingDeg * Math.PI) / 180;
    map.jumpTo({
      center: frame.toLngLat([
        point[0] - Math.sin(heading) * options.behind,
        point[1] - Math.cos(heading) * options.behind,
      ]),
      zoom: options.zoom,
      pitch: options.pitch,
      bearing: bearingDeg,
    });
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
    if (ribbons) document.dispatchEvent(new Event("visibilitychange"));
    host.visibilityState = "hidden";
    for (const listener of host.listeners) listener();
  },
  show() {
    host.visibilityState = "visible";
    for (const listener of host.listeners) listener();
  },
};
(globalThis as unknown as { footprintScene: typeof scene }).footprintScene =
  scene;

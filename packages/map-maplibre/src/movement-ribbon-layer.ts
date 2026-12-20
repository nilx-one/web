// © 2026 aiaiaiai · aiaiaiai.org
// SPDX-License-Identifier: MPL-2.0

import type {
  AvatarHandle,
  MapAppearance,
  MapBounds,
} from "@nilx-one/map-contract";
import {
  MercatorCoordinate,
  type CustomLayerInterface,
  type CustomRenderMethodInput,
  type Map as MapLibreMap,
} from "maplibre-gl";
import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  DynamicDrawUsage,
  Matrix4,
  Mesh,
  NormalBlending,
  PerspectiveCamera,
  Scene,
  ShaderMaterial,
  WebGLRenderer,
} from "three";

import {
  facadeRing,
  type FacadeRing,
  type LocalFrame,
  type LocalPoint,
} from "./facade-edges";
import {
  createMovementRibbons,
  MOVEMENT_RIBBON_PRESET,
  ribbonIndices,
  ribbonVertexCapacity,
  type FacadeSource,
  type MovementRibbonPreset,
} from "./movement-ribbon";
import { loadedTerrainElevationMeters } from "./terrain-elevation";

export const MOVEMENT_RIBBON_LAYER_ID = "nilx-one-movement-ribbons";

/**
 * Building footprints the map already paints in a box, outer ring first.
 * `undefined` when the renderer has no building data to read at all.
 */
export type FootprintSource = (
  bounds: MapBounds,
) =>
  readonly (readonly (readonly (readonly [number, number])[])[])[] | undefined;

export interface MovementRibbonLayer extends CustomLayerInterface {
  /** Feed one body update; a handle without `movementRibbon` clears its ribbon. */
  observe(handle: AvatarHandle): void;
  remove(id: string): void;
  /** Drop every ribbon at once. */
  clear(): void;
  setAppearance(appearance: MapAppearance): void;
  /** Whether a ribbon is drawn now, so the map keeps animating. */
  active(): boolean;
  stats(): { readonly ribbons: number; readonly samples: number };
  dispose(): void;
}

/** How far around a body the walls are read at once, and when to read again. */
const FACADE_CACHE_HALF_METERS = 90;
const FACADE_CACHE_INNER_METERS = 55;
const FACADE_CACHE_SECONDS = 4;

/**
 * Walls near a point, read from the painted footprints in a box around it and
 * reused while the body stays well inside that box. Tiles arriving late are
 * picked up on the next read, a few seconds on.
 */
export function createFacadeCache(
  footprints: FootprintSource,
  now: () => number,
): FacadeSource {
  let cache:
    | {
        readonly frame: LocalFrame;
        readonly center: LocalPoint;
        readonly time: number;
        readonly rings: readonly FacadeRing[] | undefined;
      }
    | undefined;
  return (point, frame) => {
    const time = now();
    if (
      cache !== undefined &&
      cache.frame === frame &&
      time - cache.time < FACADE_CACHE_SECONDS &&
      Math.abs(point[0] - cache.center[0]) < FACADE_CACHE_INNER_METERS &&
      Math.abs(point[1] - cache.center[1]) < FACADE_CACHE_INNER_METERS
    )
      return cache.rings;
    const [west, south] = frame.toLngLat([
      point[0] - FACADE_CACHE_HALF_METERS,
      point[1] - FACADE_CACHE_HALF_METERS,
    ]);
    const [east, north] = frame.toLngLat([
      point[0] + FACADE_CACHE_HALF_METERS,
      point[1] + FACADE_CACHE_HALF_METERS,
    ]);
    let polygons: ReturnType<FootprintSource>;
    try {
      polygons = footprints({ west, south, east, north });
    } catch {
      // Unreadable building data is no building data: the ribbon stays plain.
      polygons = undefined;
    }
    let rings: FacadeRing[] | undefined;
    if (polygons !== undefined) {
      const seen = new Set<string>();
      rings = [];
      for (const polygon of polygons) {
        const outer = polygon[0];
        if (outer === undefined) continue;
        const ring = facadeRing(outer, frame);
        if (ring === undefined || seen.has(ring.key)) continue;
        seen.add(ring.key);
        rings.push(ring);
      }
    }
    cache = { frame, center: point, time, rings };
    return rings;
  };
}

type RibbonUniforms = {
  uTime: { value: number };
  uOpacity: { value: number };
  uGlow: { value: number };
  uBond: { value: Color };
  uAvaia: { value: Color };
};

/**
 * Satin, not neon: a soft-edged band with a brighter spine and a few fine
 * fibres that weave across it and drift toward the tail. Everything is
 * procedural, so there is no texture to fetch, decode or keep in memory, and
 * it reads the same at any zoom because it is measured in metres.
 */
export function createRibbonMaterial(uniforms: RibbonUniforms): ShaderMaterial {
  return new ShaderMaterial({
    uniforms,
    transparent: true,
    blending: NormalBlending,
    depthWrite: false,
    depthTest: true,
    side: DoubleSide,
    toneMapped: false,
    vertexShader: `
      attribute vec4 aRibbon;
      varying vec4 vRibbon;
      void main() {
        vRibbon = aRibbon;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      precision highp float;
      varying vec4 vRibbon;
      uniform float uTime;
      uniform float uOpacity;
      uniform float uGlow;
      uniform vec3 uBond;
      uniform vec3 uAvaia;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
      }
      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
                   mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
                   f.y);
      }

      void main() {
        float along = vRibbon.x;
        float y = vRibbon.y;
        float alpha = vRibbon.z;
        if (alpha <= 0.002) discard;
        vec3 tint = mix(uBond, uAvaia, step(0.5, vRibbon.w));
        float edge = 1.0 - smoothstep(0.3, 1.0, abs(y));
        float spine = exp(-y * y * 9.0);
        float fibres = 0.0;
        for (int i = 0; i < 3; i++) {
          float f = float(i);
          float centre = 0.62 * sin(along * (0.85 + 0.27 * f) - uTime * (0.7 + 0.2 * f) + f * 2.1);
          float d = (y - centre) * 6.5;
          fibres += exp(-d * d);
        }
        fibres *= edge;
        float flow = along * 1.6 - uTime * 0.9;
        float grain = noise(vec2(flow * 2.2, y * 2.6 + along * 0.4));
        float sheen = 0.78 + 0.22 * grain;
        float a = alpha * uOpacity
                * clamp(edge * 0.62 * sheen + spine * 0.3 + fibres * 0.22, 0.0, 1.0);
        if (a < 0.004) discard;
        // Ink on a pale city: the spine keeps the full colour, the fibres
        // catch a satin highlight, the edges thin out rather than whiten.
        vec3 colour = mix(tint, vec3(1.0), fibres * 0.22 + (1.0 - edge) * 0.08);
        colour += tint * uGlow * (spine * 0.45 + fibres * 0.35);
        gl_FragColor = vec4(colour, a);
      }
    `,
  });
}

export function createMovementRibbonLayer(
  options: {
    readonly footprints?: FootprintSource;
    readonly now?: () => number;
    readonly preset?: MovementRibbonPreset;
    readonly document?: Pick<
      Document,
      "addEventListener" | "removeEventListener" | "visibilityState"
    >;
  } = {},
): MovementRibbonLayer {
  const preset = options.preset ?? MOVEMENT_RIBBON_PRESET;
  const nowMs = options.now ?? (() => globalThis.performance.now());
  const seconds = () => nowMs() / 1000;
  const host = options.document ?? globalThis.document;
  const ribbons = createMovementRibbons({
    preset,
    facades:
      options.footprints === undefined
        ? () => undefined
        : createFacadeCache(options.footprints, seconds),
  });

  const capacity = ribbonVertexCapacity(preset);
  const positions = new Float32Array(capacity * 3);
  const data = new Float32Array(capacity * 4);
  const geometry = new BufferGeometry();
  const positionAttribute = new BufferAttribute(positions, 3).setUsage(
    DynamicDrawUsage,
  );
  const ribbonAttribute = new BufferAttribute(data, 4).setUsage(
    DynamicDrawUsage,
  );
  geometry.setAttribute("position", positionAttribute);
  geometry.setAttribute("aRibbon", ribbonAttribute);
  geometry.setIndex(new BufferAttribute(ribbonIndices(preset), 1));
  const uniforms: RibbonUniforms = {
    uTime: { value: 0 },
    uOpacity: { value: preset.opacity },
    uGlow: { value: 0 },
    uBond: { value: new Color(preset.palette.bond) },
    uAvaia: { value: new Color(preset.palette.avaia) },
  };
  const material = createRibbonMaterial(uniforms);
  const mesh = new Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.matrixAutoUpdate = false;
  mesh.visible = false;
  const frameMatrix = new Matrix4();
  const scene = new Scene();
  scene.add(mesh);
  const camera = new PerspectiveCamera();
  let renderer: WebGLRenderer | undefined;
  let map: MapLibreMap | undefined;
  let frozen = false;
  let disposed = false;

  function onVisibility(): void {
    // A hidden host keeps no ribbon to bring back later: when it shows
    // again, only movement from then on is traced.
    if (host?.visibilityState === "hidden") ribbons.clear();
  }
  host?.addEventListener("visibilitychange", onVisibility);

  function groundOf(handle: AvatarHandle): number {
    if (handle.altitudeMeters !== undefined) return handle.altitudeMeters;
    return (
      (loadedTerrainElevationMeters(map, handle.lngLat) ?? 0) +
      (handle.liftMeters ?? 0)
    );
  }

  const layer: MovementRibbonLayer = {
    id: MOVEMENT_RIBBON_LAYER_ID,
    type: "custom",
    renderingMode: "3d",

    onAdd(mountedMap, gl) {
      map = mountedMap;
      renderer = new WebGLRenderer({
        canvas: mountedMap.getCanvas(),
        context: gl,
        antialias: true,
      });
      renderer.autoClear = false;
    },

    render(_gl: WebGL2RenderingContext, frame: CustomRenderMethodInput) {
      if (renderer === undefined || disposed) return;
      const now = seconds();
      ribbons.advance(now);
      const local = ribbons.frame();
      if (!ribbons.active() || local === undefined) {
        mesh.visible = false;
        return;
      }
      const written = ribbons.write({ positions, data }, now);
      mesh.visible = written > 0;
      if (!mesh.visible) return;
      positionAttribute.needsUpdate = true;
      ribbonAttribute.needsUpdate = true;
      if (!frozen) uniforms.uTime.value = now % 3_600;
      // Vertices stay in the frame's metres. Its anchor and scale are folded
      // into the projection in double precision, as the avatar layer does: a
      // metre east is MapLibre's metre at that latitude, north is Mercator's
      // -y, and the GPU never adds a metre to a whole-world coordinate.
      const anchor = MercatorCoordinate.fromLngLat(
        { lng: local.longitude, lat: local.latitude },
        0,
      );
      const metre = anchor.meterInMercatorCoordinateUnits();
      frameMatrix
        .makeScale(metre, -metre, metre)
        .setPosition(anchor.x, anchor.y, anchor.z);
      camera.projectionMatrix
        .fromArray(frame.defaultProjectionData.mainMatrix)
        .multiply(frameMatrix);
      camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
      camera.matrixWorld.identity();
      camera.matrixWorldInverse.identity();
      renderer.resetState();
      renderer.render(scene, camera);
      renderer.resetState();
      map?.triggerRepaint();
    },

    onRemove() {
      renderer?.dispose();
      renderer = undefined;
      map = undefined;
      // A style swap re-adds the layer; what was traced before it is gone.
      ribbons.clear();
    },

    observe(handle) {
      if (disposed) return;
      if (handle.movementRibbon === undefined) {
        ribbons.remove(handle.id);
        return;
      }
      frozen = handle.reducedMotion === true;
      ribbons.observe({
        id: handle.id,
        role: handle.movementRibbon,
        lngLat: handle.lngLat,
        groundMeters: groundOf(handle),
        visible: handle.visible,
        reducedMotion: handle.reducedMotion === true,
        timeSeconds: seconds(),
      });
      if (ribbons.active()) map?.triggerRepaint();
    },

    remove(id) {
      ribbons.remove(id);
      map?.triggerRepaint();
    },

    clear() {
      ribbons.clear();
      map?.triggerRepaint();
    },

    setAppearance(appearance) {
      // On the pale city the colour is ink on paper; on the dark one the
      // spine and fibres carry a little light of their own.
      uniforms.uGlow.value = appearance === "dark" ? 0.6 : 0;
      uniforms.uOpacity.value =
        appearance === "dark" ? preset.opacity * 0.85 : preset.opacity;
      map?.triggerRepaint();
    },

    active: () => ribbons.active(),
    stats: () => ribbons.stats(),

    dispose() {
      if (disposed) return;
      disposed = true;
      host?.removeEventListener("visibilitychange", onVisibility);
      ribbons.clear();
      geometry.dispose();
      material.dispose();
      renderer?.dispose();
      renderer = undefined;
      map = undefined;
    },
  };
  return layer;
}

// © 2026 aiaiaiai · aiaiaiai.org
// SPDX-License-Identifier: MPL-2.0

import type { AvatarHandle, MapAppearance } from "@nilx-one/map-contract";
import {
  MercatorCoordinate,
  type CustomLayerInterface,
  type CustomRenderMethodInput,
  type Map as MapLibreMap,
} from "maplibre-gl";
import {
  BufferAttribute,
  DoubleSide,
  DynamicDrawUsage,
  InstancedBufferGeometry,
  InstancedInterleavedBuffer,
  InterleavedBufferAttribute,
  Matrix4,
  Mesh,
  NormalBlending,
  PerspectiveCamera,
  Scene,
  ShaderMaterial,
  Vector3,
  WebGLRenderer,
} from "three";

import {
  createFootprints,
  FOOTPRINT_PRESET,
  FOOTPRINT_STRIDE,
  printLengthMeters,
  type FootprintPreset,
} from "./footprints";
import { loadedTerrainElevationMeters } from "./terrain-elevation";

export const FOOTPRINT_LAYER_ID = "nilx-one-footprints";

export interface FootprintLayer extends CustomLayerInterface {
  /** Feed one body update; a handle without `footprints` clears its prints. */
  observe(handle: AvatarHandle): void;
  remove(id: string): void;
  /** Drop every print at once. */
  clear(): void;
  setAppearance(appearance: MapAppearance): void;
  /** Whether a print is drawn now, so the map keeps animating. */
  active(): boolean;
  stats(): { readonly prints: number; readonly bodies: number };
  dispose(): void;
}

type FootprintUniforms = {
  uTime: { value: number };
  uLength: { value: number };
  uLateral: { value: number };
  uLife: { value: number };
  uHold: { value: number };
  uAppear: { value: number };
  uNear: { value: number };
  uFar: { value: number };
  uBodies: { value: Float32Array };
  uOpacity: { value: number };
  uGlow: { value: number };
  uBond: { value: Vector3 };
  uAvaia: { value: Vector3 };
};

/**
 * A palette colour as the canvas takes it. MapLibre writes its own colours
 * to the canvas as they are, and this shader does too, so the hex goes in
 * unconverted: three's `Color` would turn it into linear light first and
 * draw a darker, colder print than the palette names.
 */
export function canvasColour(hex: number): Vector3 {
  return new Vector3(
    ((hex >> 16) & 0xff) / 255,
    ((hex >> 8) & 0xff) / 255,
    (hex & 0xff) / 255,
  );
}

/**
 * A sole pressed into the ground, not a sticker laid on it: a heel and the
 * ball of the foot drawn as one soft shape, deepest where the weight fell,
 * thinning to nothing at its edge, with a faint rim where the ground was
 * pushed aside. It is all distance fields, so there is no texture to fetch
 * or keep, and it stays smooth from a few pixels up to a close look.
 *
 * Age and distance from the body that made it fade a print in the vertex
 * stage; a print that has faded is moved off screen there, so the GPU never
 * shades it.
 */
export function createFootprintMaterial(
  uniforms: FootprintUniforms,
  maxBodies: number,
): ShaderMaterial {
  return new ShaderMaterial({
    uniforms,
    defines: { MAX_BODIES: maxBodies },
    transparent: true,
    blending: NormalBlending,
    depthWrite: false,
    depthTest: true,
    side: DoubleSide,
    toneMapped: false,
    vertexShader: `
      attribute vec2 corner;
      attribute vec4 aPrint;
      attribute vec4 aMeta;
      uniform float uTime;
      uniform float uLength;
      uniform float uLateral;
      uniform float uLife;
      uniform float uHold;
      uniform float uAppear;
      uniform float uNear;
      uniform float uFar;
      uniform vec4 uBodies[MAX_BODIES];
      varying vec2 vQ;
      varying float vAlpha;
      varying float vSide;
      varying float vSeat;

      void main() {
        float age = uTime - aMeta.y;
        vec4 body = uBodies[int(aMeta.z + 0.5)];
        vec2 hip = aPrint.xy;
        float appear = smoothstep(0.0, uAppear, age);
        float fadeTime = 1.0 - smoothstep(uHold * uLife, uLife, age);
        float fadeNear = 1.0 - smoothstep(uNear, uFar, distance(hip, body.xy));
        float alive = step(0.0, age) * (1.0 - step(uLife, age)) * body.z;
        vAlpha = alive * appear * fadeTime * fadeNear;
        vSide = aMeta.x;
        vSeat = aMeta.w;
        vQ = corner * vec2(0.27, 0.57);
        if (vAlpha <= 0.002) {
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          return;
        }
        vec2 forward = vec2(sin(aPrint.w), cos(aPrint.w));
        vec2 right = vec2(forward.y, -forward.x);
        // A fresh print settles into the ground rather than popping onto it.
        float settle = 1.0 + 0.12 * (1.0 - appear);
        vec2 centre = hip + right * aMeta.x * uLateral * uLength;
        vec2 ground = centre + (right * vQ.x + forward * vQ.y) * uLength * settle;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(ground, aPrint.z, 1.0);
      }
    `,
    fragmentShader: `
      precision highp float;
      varying vec2 vQ;
      varying float vAlpha;
      varying float vSide;
      varying float vSeat;
      uniform float uOpacity;
      uniform float uGlow;
      uniform vec3 uBond;
      uniform vec3 uAvaia;

      float ellipse(vec2 p, vec2 centre, vec2 radii) {
        return (length((p - centre) / radii) - 1.0) * min(radii.x, radii.y);
      }
      float smin(float a, float b, float k) {
        float h = max(k - abs(a - b), 0.0) / k;
        return min(a, b) - h * h * k * 0.25;
      }
      float smax(float a, float b, float k) {
        return -smin(-a, -b, k);
      }
      // Two circles joined by the lines that touch both: a heel and the
      // ball of the foot as one tapering sole.
      float taper(vec2 p, vec2 from, float r1, vec2 to, float r2) {
        vec2 axis = to - from;
        float h = length(axis);
        vec2 along = axis / h;
        vec2 q = vec2(abs(dot(p - from, vec2(along.y, -along.x))), dot(p - from, along));
        float b = (r1 - r2) / h;
        float a = sqrt(1.0 - b * b);
        float k = dot(q, vec2(-b, a));
        if (k < 0.0) return length(q) - r1;
        if (k > a * h) return length(q - vec2(0.0, h)) - r2;
        return dot(q, vec2(a, b)) - r1;
      }

      void main() {
        // In print lengths, heel at -0.5 and toe at +0.5; mirrored so the big
        // toe and the arch of either foot face the line the body walked.
        vec2 p = vec2(vQ.x * vSide, vQ.y);
        float sole = taper(p, vec2(0.0, -0.36), 0.13, vec2(-0.015, 0.2), 0.175);
        sole = smin(sole, ellipse(p, vec2(-0.03, 0.33), vec2(0.15, 0.16)), 0.06);
        // The inner arch lifts off the ground.
        sole = smax(sole, -ellipse(p, vec2(-0.215, -0.07), vec2(0.085, 0.17)), 0.04);
        float aa = fwidth(sole) * 1.2 + 0.004;
        float inside = 1.0 - smoothstep(-aa, aa, sole);
        // Weight falls on the ball and the heel; the arch barely touches, and
        // the colour thins toward it.
        float ballCore = 1.0 - smoothstep(0.0, 1.0, length((p - vec2(-0.03, 0.2)) / vec2(0.21, 0.27)));
        float heelCore = 1.0 - smoothstep(0.0, 1.0, length((p - vec2(0.0, -0.34)) / vec2(0.15, 0.17)));
        float pressure = max(ballCore, heelCore);
        // Where the sole's edge pressed in, a firmer line.
        float rim = smoothstep(-0.06, -0.012, sole) * inside;
        // Fine grooves of a tread, only once a print is large enough to hold
        // them without shimmering.
        float grooveScale = 13.0;
        float grooveFade = 1.0 - smoothstep(0.18, 0.4, fwidth(p.y) * grooveScale);
        float groove = 1.0 - 0.16 * grooveFade * (0.5 + 0.5 * cos(p.y * grooveScale * 6.2831853));
        float density = clamp(0.5 + 0.3 * pressure + 0.28 * rim, 0.0, 1.0) * groove;
        float halo = (1.0 - smoothstep(0.0, 0.08, sole)) * (1.0 - inside);
        float a = vAlpha * uOpacity * (inside * density + halo * 0.45 * uGlow);
        if (a < 0.004) discard;
        vec3 tint = mix(uBond, uAvaia, step(0.5, vSeat));
        vec3 colour = mix(tint, tint * 0.88, pressure * 0.6);
        colour = mix(colour, mix(tint, vec3(1.0), 0.3), rim * 0.45);
        colour += tint * uGlow * (0.3 * pressure + 0.25 * rim + 0.7 * halo);
        gl_FragColor = vec4(colour, a);
      }
    `,
  });
}

/** Two triangles, corner by corner, that every print is drawn from. */
function printQuad(): {
  readonly corners: BufferAttribute;
  readonly index: BufferAttribute;
} {
  return {
    corners: new BufferAttribute(
      new Float32Array([-1, -1, 1, -1, 1, 1, -1, 1]),
      2,
    ),
    index: new BufferAttribute(new Uint16Array([0, 1, 2, 0, 2, 3]), 1),
  };
}

export function createFootprintLayer(
  options: {
    readonly now?: () => number;
    readonly preset?: FootprintPreset;
    readonly document?: Pick<
      Document,
      "addEventListener" | "removeEventListener" | "visibilityState"
    >;
  } = {},
): FootprintLayer {
  const preset = options.preset ?? FOOTPRINT_PRESET;
  const nowMs = options.now ?? (() => globalThis.performance.now());
  const seconds = () => nowMs() / 1000;
  const host = options.document ?? globalThis.document;
  const footprints = createFootprints({ preset });

  const geometry = new InstancedBufferGeometry();
  const quad = printQuad();
  geometry.setAttribute("corner", quad.corners);
  geometry.setIndex(quad.index);
  const store = new InstancedInterleavedBuffer(
    footprints.prints,
    FOOTPRINT_STRIDE,
  ).setUsage(DynamicDrawUsage);
  geometry.setAttribute("aPrint", new InterleavedBufferAttribute(store, 4, 0));
  geometry.setAttribute("aMeta", new InterleavedBufferAttribute(store, 4, 4));
  geometry.instanceCount = 0;
  const uniforms: FootprintUniforms = {
    uTime: { value: 0 },
    uLength: { value: preset.lifeLengthMeters * preset.exaggeration },
    uLateral: { value: preset.lateralRatio },
    uLife: { value: preset.lifetimeSeconds },
    uHold: { value: preset.holdShare },
    uAppear: { value: preset.appearSeconds },
    uNear: { value: preset.nearMeters },
    uFar: { value: preset.farMeters },
    uBodies: { value: footprints.bodies },
    uOpacity: { value: preset.opacity },
    uGlow: { value: 0 },
    uBond: { value: canvasColour(preset.palette.bond) },
    uAvaia: { value: canvasColour(preset.palette.avaia) },
  };
  const material = createFootprintMaterial(uniforms, preset.maxBodies);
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
  let disposed = false;

  function onVisibility(): void {
    // A hidden host keeps no print to bring back later: when it shows
    // again, only the steps taken from then on are drawn.
    if (host?.visibilityState === "hidden") footprints.clear();
  }
  host?.addEventListener("visibilitychange", onVisibility);

  function groundOf(handle: AvatarHandle): number {
    if (handle.altitudeMeters !== undefined) return handle.altitudeMeters;
    return (
      (loadedTerrainElevationMeters(map, handle.lngLat) ?? 0) +
      (handle.liftMeters ?? 0)
    );
  }

  /** Send only the prints laid or changed since the last frame. */
  function upload(): void {
    const dirty = footprints.takeDirty();
    if (dirty === undefined) return;
    store.clearUpdateRanges();
    store.addUpdateRange(
      dirty.start * FOOTPRINT_STRIDE,
      dirty.count * FOOTPRINT_STRIDE,
    );
    store.needsUpdate = true;
  }

  const layer: FootprintLayer = {
    id: FOOTPRINT_LAYER_ID,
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
      // A new context holds none of the prints: send them all again.
      store.clearUpdateRanges();
      store.needsUpdate = true;
    },

    render(_gl: WebGL2RenderingContext, frame: CustomRenderMethodInput) {
      if (renderer === undefined || disposed || map === undefined) return;
      const now = seconds();
      const local = footprints.frame();
      if (!footprints.active(now) || local === undefined) {
        mesh.visible = false;
        return;
      }
      upload();
      geometry.instanceCount = footprints.count();
      mesh.visible = true;
      uniforms.uTime.value = now - footprints.epoch();
      uniforms.uLength.value = printLengthMeters(
        preset,
        map.getZoom(),
        local.latitude,
      );
      // Prints stay in the frame's metres. Its anchor and scale are folded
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
      map.triggerRepaint();
    },

    onRemove() {
      renderer?.dispose();
      renderer = undefined;
      map = undefined;
      // A style swap re-adds the layer; the steps taken before it are gone.
      footprints.clear();
    },

    observe(handle) {
      if (disposed) return;
      const opted = handle.footprints;
      if (opted === undefined) {
        footprints.remove(handle.id);
        return;
      }
      footprints.observe({
        id: handle.id,
        seat: opted.seat,
        lngLat: handle.lngLat,
        groundMeters: groundOf(handle),
        bearingDeg: handle.bearingDeg,
        clipId: handle.clipId,
        clipPhase: handle.clipPhase,
        footfallPhases: opted.footfallPhases,
        visible: handle.visible,
        reducedMotion: handle.reducedMotion === true,
        timeSeconds: seconds(),
      });
      if (footprints.active(seconds())) map?.triggerRepaint();
    },

    remove(id) {
      footprints.remove(id);
      map?.triggerRepaint();
    },

    clear() {
      footprints.clear();
      map?.triggerRepaint();
    },

    setAppearance(appearance) {
      // On the pale city a print is ink pressed into paper; on the dark one
      // it keeps a little light of its own.
      uniforms.uGlow.value = appearance === "dark" ? 0.55 : 0;
      uniforms.uOpacity.value =
        appearance === "dark" ? preset.opacity * 0.9 : preset.opacity;
      map?.triggerRepaint();
    },

    active: () => footprints.active(seconds()),
    stats: () => footprints.stats(seconds()),

    dispose() {
      if (disposed) return;
      disposed = true;
      host?.removeEventListener("visibilitychange", onVisibility);
      footprints.clear();
      geometry.dispose();
      material.dispose();
      renderer?.dispose();
      renderer = undefined;
      map = undefined;
    },
  };
  return layer;
}

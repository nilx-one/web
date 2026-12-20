// © 2026 aiaiaiai · aiaiaiai.org
// SPDX-License-Identifier: MPL-2.0

import {
  mapMetersPerPixel,
  type AvatarClipId,
  type FootprintSeat,
} from "@nilx-one/map-contract";

import { createLocalFrame, type LocalFrame } from "./local-frame";

/**
 * The look of a body's footprints, versioned so the Web and native clients
 * can be tuned against the same reference scene. These are presentation
 * values, not protocol constants: nothing outside a client ever reads them.
 */
export const FOOTPRINT_PRESET = {
  version: "1.0.0",
  palette: {
    bond: 0x2f9be8,
    avaia: 0x7f52ee,
  },
  /** A shoe, heel to toe, at true size. */
  lifeLengthMeters: 0.28,
  /** Drawn a little larger than life, so a step reads at street scale… */
  exaggeration: 1.7,
  /** …and never shorter than this on screen, in CSS pixels… */
  minPixels: 6,
  /** …nor longer than this on the ground, however far out the camera is. */
  maxLengthMeters: 1.2,
  /** How far each foot lands beside the line the hips walk, per print length. */
  lateralRatio: 0.34,
  /** Feet point a little outward from the way the body walks. */
  toeOutDegrees: 6,
  /**
   * How far past its footfall, as a share of the stride, the hips stand over
   * a planted foot. A print is laid there, under the hips, so it lies where
   * the foot is rather than where the heel first touched.
   */
  midStanceShare: 0.3,
  lifetimeSeconds: 7,
  /** A print keeps its full strength for this share of its life, then fades. */
  holdShare: 0.3,
  /** Prints this close to their body are at full strength… */
  nearMeters: 1.5,
  /** …and gone by this far from it. */
  farMeters: 10,
  /** A print settles into the ground over this long. */
  appearSeconds: 0.14,
  opacity: 0.88,
  /** Above the drawn ground, so a print never fights it for depth. */
  groundOffsetMeters: 0.03,
  maxPrints: 160,
  maxBodies: 6,
  /** A jump this long between two updates is a teleport, not a step. */
  teleportMeters: 6,
  maxSpeedMetersPerSecond: 14,
  /**
   * Slower than this is a walk clip played on the spot, as the ambient
   * rhythm of a standing body does: it goes nowhere, so it prints nothing.
   */
  minSpeedMetersPerSecond: 0.25,
  /** Updates further apart than this lose the stride they would interpolate. */
  maxGapSeconds: 0.5,
  /** A clip that moved on by more than this in one update skipped frames. */
  maxPhaseStep: 0.45,
  /** Two prints of the same foot closer than this are one foot standing. */
  minStrideMeters: 0.15,
  frameRadiusMeters: 1_000,
} as const;

type Widen<T> = T extends string
  ? string
  : T extends number
    ? number
    : { readonly [K in keyof T]: Widen<T[K]> };

/** A preset's shape: the version-1 values are its defaults, not its only values. */
export type FootprintPreset = Widen<typeof FOOTPRINT_PRESET>;

/** One body update, as the layer reads it off an avatar handle. */
export interface FootprintObservation {
  readonly id: string;
  readonly seat: FootprintSeat;
  readonly lngLat: readonly [number, number];
  /** Metres above sea level of the ground the body stands on. */
  readonly groundMeters: number;
  readonly bearingDeg: number;
  readonly clipId: AvatarClipId;
  readonly clipPhase: number;
  readonly footfallPhases: readonly [right: number, left: number];
  readonly visible: boolean;
  readonly reducedMotion: boolean;
  readonly timeSeconds: number;
}

/**
 * Floats per print: east, north, height, yaw (a compass bearing in radians),
 * side (+1 right foot, -1 left), birth (seconds since the epoch), body slot,
 * seat (0 Bond, 1 Avaia). East and north are on the line the hips walked;
 * the foot's own offset from it is drawn by the shader, because it grows
 * with the print.
 */
export const FOOTPRINT_STRIDE = 8;

/** The birth of a print that is gone: older than any lifetime. */
const DEAD = -1e6;

const RADIANS = Math.PI / 180;

/**
 * How strong a print is at an age and a distance from its body: the CPU
 * mirror of the shader, so the fade can be held to its rule in tests.
 */
export function printStrength(
  preset: FootprintPreset,
  ageSeconds: number,
  distanceMeters: number,
): number {
  if (ageSeconds < 0 || ageSeconds >= preset.lifetimeSeconds) return 0;
  const appear = smoothstep(0, preset.appearSeconds, ageSeconds);
  const time =
    1 -
    smoothstep(
      preset.holdShare * preset.lifetimeSeconds,
      preset.lifetimeSeconds,
      ageSeconds,
    );
  const distance =
    1 - smoothstep(preset.nearMeters, preset.farMeters, distanceMeters);
  return appear * time * distance;
}

/**
 * How long a print is drawn at a zoom: larger than life by the preset's
 * factor, never shorter than its few pixels, never longer than its cap.
 */
export function printLengthMeters(
  preset: FootprintPreset,
  zoom: number,
  latitude: number,
): number {
  const metresPerPixel = mapMetersPerPixel(latitude, zoom);
  return Math.min(
    preset.maxLengthMeters,
    Math.max(
      preset.lifeLengthMeters * preset.exaggeration,
      preset.minPixels * metresPerPixel,
    ),
  );
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function fract(x: number): number {
  return x - Math.floor(x);
}

/** The shorter way round from `from` to `to`, in degrees. */
function turnDegrees(from: number, to: number): number {
  return ((((to - from) % 360) + 540) % 360) - 180;
}

interface Stance {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly bearingDeg: number;
  readonly phase: number;
  readonly time: number;
  readonly walking: boolean;
}

interface Body {
  readonly slot: number;
  seat: FootprintSeat;
  last: Stance | undefined;
  /** Where each foot was last laid, right then left, to drop a standing foot. */
  readonly lastPrint: [
    right: readonly [number, number] | undefined,
    left: readonly [number, number] | undefined,
  ];
}

export interface Footprints {
  /** Feed one body update. A hidden body loses its prints at once. */
  observe(observation: FootprintObservation): void;
  remove(id: string): void;
  /** Drop every print and every stride at once: the viewer went away. */
  clear(): void;
  /** Whether any print is still drawn at `nowSeconds`. */
  active(nowSeconds: number): boolean;
  frame(): LocalFrame | undefined;
  /** Seconds the stored births count from: the first update seen. */
  epoch(): number;
  /** The print store, `FOOTPRINT_STRIDE` floats each; `count()` are in use. */
  readonly prints: Float32Array;
  count(): number;
  /** The prints written since the last call, or `undefined` for none. */
  takeDirty(): { readonly start: number; readonly count: number } | undefined;
  /** East, north, alive (1 or 0) and a spare float per body slot. */
  readonly bodies: Float32Array;
  stats(nowSeconds: number): {
    readonly prints: number;
    readonly bodies: number;
  };
}

export function createFootprints(
  options: { readonly preset?: FootprintPreset } = {},
): Footprints {
  const preset: FootprintPreset = options.preset ?? FOOTPRINT_PRESET;
  const prints = new Float32Array(preset.maxPrints * FOOTPRINT_STRIDE);
  const bodies = new Float32Array(preset.maxBodies * 4);
  const byId = new Map<string, Body>();
  const freeSlots: number[] = [];
  for (let slot = preset.maxBodies - 1; slot >= 0; slot -= 1)
    freeSlots.push(slot);
  let frame: LocalFrame | undefined;
  let epoch: number | undefined;
  let used = 0;
  let next = 0;
  let dirtyStart = Number.POSITIVE_INFINITY;
  let dirtyEnd = -1;
  /** The newest birth still alive, so `active` needs no scan. */
  let newest = DEAD;

  function touch(index: number): void {
    if (index < dirtyStart) dirtyStart = index;
    if (index > dirtyEnd) dirtyEnd = index;
  }

  function recomputeNewest(): void {
    newest = DEAD;
    for (let index = 0; index < used; index += 1) {
      const birth = prints[index * FOOTPRINT_STRIDE + 5]!;
      if (birth > newest) newest = birth;
    }
  }

  function kill(slot: number): void {
    for (let index = 0; index < used; index += 1) {
      const offset = index * FOOTPRINT_STRIDE;
      if (prints[offset + 6] !== slot || prints[offset + 5] === DEAD) continue;
      prints[offset + 5] = DEAD;
      touch(index);
    }
    recomputeNewest();
  }

  function release(id: string): void {
    const body = byId.get(id);
    if (body === undefined) return;
    kill(body.slot);
    byId.delete(id);
    bodies.fill(0, body.slot * 4, body.slot * 4 + 4);
    freeSlots.push(body.slot);
  }

  /**
   * Keep the frame near the bodies, so float32 offsets stay small. A body
   * that wandered off re-anchors it, and every stored point moves with it.
   */
  function reframe(lngLat: readonly [number, number]): LocalFrame {
    if (frame !== undefined) {
      const [x, y] = frame.toLocal(lngLat);
      if (Math.hypot(x, y) <= preset.frameRadiusMeters) return frame;
    }
    const previous = frame;
    const next = createLocalFrame(lngLat[0], lngLat[1]);
    frame = next;
    if (previous === undefined) return next;
    const move = (x: number, y: number) =>
      next.toLocal(previous.toLngLat([x, y]));
    for (let index = 0; index < used; index += 1) {
      const offset = index * FOOTPRINT_STRIDE;
      const [x, y] = move(prints[offset]!, prints[offset + 1]!);
      prints[offset] = x;
      prints[offset + 1] = y;
      touch(index);
    }
    for (const body of byId.values()) {
      const offset = body.slot * 4;
      const [x, y] = move(bodies[offset]!, bodies[offset + 1]!);
      bodies[offset] = x;
      bodies[offset + 1] = y;
      if (body.last !== undefined) {
        const [lx, ly] = move(body.last.x, body.last.y);
        body.last = { ...body.last, x: lx, y: ly };
      }
      body.lastPrint[0] = undefined;
      body.lastPrint[1] = undefined;
    }
    return next;
  }

  function lay(
    body: Body,
    side: 1 | -1,
    x: number,
    y: number,
    z: number,
    bearingDeg: number,
    birth: number,
  ): void {
    const foot = side === 1 ? 0 : 1;
    const previous = body.lastPrint[foot];
    if (
      previous !== undefined &&
      Math.hypot(x - previous[0], y - previous[1]) < preset.minStrideMeters
    )
      return;
    body.lastPrint[foot] = [x, y];
    const offset = next * FOOTPRINT_STRIDE;
    prints[offset] = x;
    prints[offset + 1] = y;
    prints[offset + 2] = z + preset.groundOffsetMeters;
    prints[offset + 3] = (bearingDeg + side * preset.toeOutDegrees) * RADIANS;
    prints[offset + 4] = side;
    prints[offset + 5] = birth;
    prints[offset + 6] = body.slot;
    prints[offset + 7] = body.seat === "avaia" ? 1 : 0;
    touch(next);
    if (birth > newest) newest = birth;
    next = (next + 1) % preset.maxPrints;
    used = Math.min(used + 1, preset.maxPrints);
  }

  /**
   * The prints a stride laid between two updates: one for every foot whose
   * mid-stance phase the walk clip passed, at the point the hips had reached
   * then. A body that jumped, stalled or skipped frames lays nothing.
   */
  function stride(
    body: Body,
    from: Stance,
    to: Stance,
    footfalls: readonly [number, number],
  ): void {
    const dt = to.time - from.time;
    if (dt <= 0 || dt > preset.maxGapSeconds) return;
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const distance = Math.hypot(dx, dy);
    if (distance > preset.teleportMeters) return;
    const speed = distance / dt;
    if (speed > preset.maxSpeedMetersPerSecond) return;
    if (speed < preset.minSpeedMetersPerSecond) return;
    const step = fract(to.phase - from.phase);
    if (step <= 0 || step > preset.maxPhaseStep) return;
    const crossed: { readonly at: number; readonly side: 1 | -1 }[] = [];
    for (const [foot, footfall] of footfalls.entries()) {
      const at = fract(fract(footfall + preset.midStanceShare) - from.phase);
      if (at > 0 && at <= step)
        crossed.push({ at: at / step, side: foot === 0 ? 1 : -1 });
    }
    crossed.sort((a, b) => a.at - b.at);
    const turn = turnDegrees(from.bearingDeg, to.bearingDeg);
    for (const { at, side } of crossed)
      lay(
        body,
        side,
        from.x + dx * at,
        from.y + dy * at,
        from.z + (to.z - from.z) * at,
        from.bearingDeg + turn * at,
        from.time + dt * at,
      );
  }

  return {
    prints,
    bodies,

    observe(observation) {
      if (!observation.visible) {
        // A body nobody sees leaves nothing behind it on the map.
        release(observation.id);
        return;
      }
      let body = byId.get(observation.id);
      if (body === undefined) {
        const slot = freeSlots.pop();
        // More bodies than slots: the extra ones simply leave no prints.
        if (slot === undefined) return;
        body = {
          slot,
          seat: observation.seat,
          last: undefined,
          lastPrint: [undefined, undefined],
        };
        byId.set(observation.id, body);
      }
      if (body.seat !== observation.seat) {
        // A body that changed colour is another trail, not the same one.
        kill(body.slot);
        body.seat = observation.seat;
        body.last = undefined;
      }
      epoch ??= observation.timeSeconds;
      const local = reframe(observation.lngLat);
      const [x, y] = local.toLocal(observation.lngLat);
      const offset = body.slot * 4;
      bodies[offset] = x;
      bodies[offset + 1] = y;
      bodies[offset + 2] = 1;
      const stance: Stance = {
        x,
        y,
        z: observation.groundMeters,
        bearingDeg: observation.bearingDeg,
        phase: fract(observation.clipPhase),
        time: observation.timeSeconds - epoch,
        // Reduced motion draws no stride, so it lays no footprint either.
        walking: observation.clipId === "walk" && !observation.reducedMotion,
      };
      if (stance.walking && body.last?.walking === true)
        stride(body, body.last, stance, observation.footfallPhases);
      body.last = stance;
    },

    remove: release,

    clear() {
      used = 0;
      next = 0;
      newest = DEAD;
      prints.fill(0);
      dirtyStart = Number.POSITIVE_INFINITY;
      dirtyEnd = -1;
      for (const body of byId.values()) {
        body.last = undefined;
        body.lastPrint[0] = undefined;
        body.lastPrint[1] = undefined;
      }
    },

    active(nowSeconds) {
      if (epoch === undefined || used === 0) return false;
      return nowSeconds - epoch - newest < preset.lifetimeSeconds;
    },

    frame: () => frame,
    epoch: () => epoch ?? 0,
    count: () => used,

    takeDirty() {
      if (dirtyEnd < dirtyStart) return undefined;
      const range = { start: dirtyStart, count: dirtyEnd - dirtyStart + 1 };
      dirtyStart = Number.POSITIVE_INFINITY;
      dirtyEnd = -1;
      return range;
    },

    stats(nowSeconds) {
      let live = 0;
      const now = nowSeconds - (epoch ?? 0);
      for (let index = 0; index < used; index += 1) {
        const birth = prints[index * FOOTPRINT_STRIDE + 5]!;
        if (now - birth < preset.lifetimeSeconds && birth !== DEAD) live += 1;
      }
      return { prints: live, bodies: byId.size };
    },
  };
}

// © 2026 aiaiaiai · aiaiaiai.org
// SPDX-License-Identifier: MPL-2.0

import type { MovementRibbonRole } from "@nilx-one/map-contract";

import {
  besideWall,
  createLocalFrame,
  nearestFacade,
  ringContact,
  walkFacade,
  type FacadeContact,
  type FacadeRing,
  type LocalFrame,
  type LocalPoint,
} from "./facade-edges";

/**
 * The look of a movement ribbon, versioned so the Web and native clients can
 * be tuned against the same reference scene. These are presentation values,
 * not protocol constants: nothing outside a client ever reads them.
 */
export const MOVEMENT_RIBBON_PRESET = {
  version: "1.0.0",
  palette: {
    bond: 0x2f9be8,
    avaia: 0x7f52ee,
  },
  widthMeters: 0.9,
  opacity: 0.88,
  /** Emit a sample at most this far apart along the way walked. */
  sampleSpacingMeters: 0.7,
  /** …and at least this often while there is any movement at all. */
  sampleIntervalSeconds: 0.25,
  lifetimeSeconds: 7,
  /** The short ribbon drawn where no building data can be read. */
  plainLifetimeSeconds: 2.6,
  /** A ribbon in an open square dissolves sooner than one on a wall. */
  freeLifetimeFactor: 0.75,
  maxSamples: 40,
  maxRibbons: 6,
  facadeRadiusMeters: 14,
  /** A building's corner, rather than its wall, pulls only from this close. */
  facadeCornerReachMeters: 2.5,
  /**
   * Past the end of a block the ribbon keeps to the wall it was on, round
   * the corner, letting go over this many metres of walking.
   */
  facadeReleaseMeters: 4,
  facadeGapMeters: 1.1,
  /** Keep the wall being followed this long before a nearer one may take over. */
  facadeHoldSeconds: 1.2,
  /**
   * How fast a ribbon on a wall slides along it, with the walk. Well under a
   * walking pace, or the ribbon bunches up behind the body.
   */
  followMetersPerSecond: 0.3,
  /** How far a ribbon on a wall leans up it: 0 flat on the ground, 1 upright. */
  facadeStand: 0.5,
  groundOffsetMeters: 0.22,
  liftMeters: 0.7,
  freeSwayMeters: 1.1,
  /** A step farther than this between two updates is a jump, not a walk. */
  teleportMeters: 30,
  maxSpeedMetersPerSecond: 14,
  smoothingSeconds: 0.08,
  /** Reduced motion: a still trace this long, gone shortly after a stop. */
  reducedTraceMeters: 3,
  reducedLingerSeconds: 0.8,
  /** A frame farther than this from its anchor starts over. */
  frameRadiusMeters: 1_000,
} as const;

type Widen<T> = T extends string
  ? string
  : T extends number
    ? number
    : { readonly [K in keyof T]: Widen<T[K]> };

/** A preset's shape: the version-1 values are its defaults, not its only values. */
export type MovementRibbonPreset = Widen<typeof MOVEMENT_RIBBON_PRESET>;

/**
 * Where the walls near a point are. `undefined` means the renderer cannot
 * tell — no building layer, data not readable — and the ribbon stays plain.
 * An empty list is an open square: nothing to lean on.
 */
export type FacadeSource = (
  point: LocalPoint,
  frame: LocalFrame,
  radiusMeters: number,
) => readonly FacadeRing[] | undefined;

/** One update of a body the application chose to trace. */
export interface RibbonObservation {
  readonly id: string;
  readonly role: MovementRibbonRole;
  readonly lngLat: readonly [number, number];
  /** Metres above sea level of the ground the body stands on. */
  readonly groundMeters: number;
  readonly visible: boolean;
  readonly reducedMotion: boolean;
  readonly timeSeconds: number;
}

type SampleMode = "facade" | "free" | "plain";

interface Sample {
  readonly point: LocalPoint;
  readonly ground: number;
  readonly time: number;
  readonly heading: LocalPoint;
  readonly speed: number;
  readonly mode: SampleMode;
  readonly contact?: FacadeContact;
  readonly direction: 1 | -1;
  /** How strongly the wall pulls, fading out toward the edge of its reach. */
  readonly strength: number;
  /** Metres already walked along the wall from `contact`: past a block's end. */
  readonly ahead: number;
  readonly seed: number;
}

interface Trail {
  readonly id: string;
  readonly role: MovementRibbonRole;
  readonly reduced: boolean;
  /** Oldest first. */
  samples: Sample[];
  smoothed?: LocalPoint;
  ground: number;
  lastRaw?: { readonly point: LocalPoint; readonly time: number };
  lastEmit?: { readonly point: LocalPoint; readonly time: number };
  lastMove: number;
  lastSeen: number;
  /** Not drawn now: its ribbon fades and is never added to again. */
  detached: boolean;
  wall?: { readonly key: string; readonly since: number };
  /** The last wall a sample leaned on, to carry round the end of its block. */
  leaned?: {
    readonly contact: FacadeContact;
    readonly direction: 1 | -1;
    readonly strength: number;
  };
  /** Metres walked so far: the phase of a free ribbon's sway follows it. */
  travelled: number;
  readonly phase: number;
}

/** What `write` fills: vertices in the frame's metres, and their look. */
export interface RibbonBuffers {
  /** x east, y north, z altitude: three floats per vertex. */
  readonly positions: Float32Array;
  /** along (m from the head), across (-1, 1), alpha, role (0 bond, 1 avaia). */
  readonly data: Float32Array;
}

/** Segments each pair of samples is smoothed into. */
export const RIBBON_SUBDIVISIONS = 4;

export function ribbonPointCapacity(preset: MovementRibbonPreset): number {
  // The samples and the live head, joined by smoothed segments.
  return preset.maxSamples * RIBBON_SUBDIVISIONS + 1;
}

export function ribbonVertexCapacity(preset: MovementRibbonPreset): number {
  return preset.maxRibbons * ribbonPointCapacity(preset) * 2;
}

/**
 * The triangles of every ribbon slot. They never change: a slot's unused
 * tail collapses onto its last point, so it draws nothing.
 */
export function ribbonIndices(preset: MovementRibbonPreset): Uint32Array {
  const points = ribbonPointCapacity(preset);
  const indices = new Uint32Array(preset.maxRibbons * (points - 1) * 6);
  let cursor = 0;
  for (let slot = 0; slot < preset.maxRibbons; slot += 1) {
    const base = slot * points * 2;
    for (let point = 0; point < points - 1; point += 1) {
      const a = base + point * 2;
      indices.set([a, a + 1, a + 2, a + 1, a + 3, a + 2], cursor);
      cursor += 6;
    }
  }
  return indices;
}

const smoothstep = (edge0: number, edge1: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
};

const distance = (a: LocalPoint, b: LocalPoint) =>
  Math.hypot(a[0] - b[0], a[1] - b[1]);

export interface MovementRibbons {
  observe(observation: RibbonObservation): void;
  /** Clear one body's ribbon at once. */
  remove(id: string): void;
  /** Clear everything at once: the source went away, or the viewer did. */
  clear(): void;
  /** Age every ribbon to `nowSeconds`, dropping what has faded. */
  advance(nowSeconds: number): void;
  /** Whether anything is still drawn, so the map keeps animating. */
  active(): boolean;
  frame(): LocalFrame | undefined;
  /** Fill the buffers for `nowSeconds`; returns the ribbons written. */
  write(buffers: RibbonBuffers, nowSeconds: number): number;
  stats(): { readonly ribbons: number; readonly samples: number };
}

export function createMovementRibbons(options: {
  readonly facades: FacadeSource;
  readonly preset?: MovementRibbonPreset;
}): MovementRibbons {
  const preset: MovementRibbonPreset = options.preset ?? MOVEMENT_RIBBON_PRESET;
  const trails = new Map<string, Trail>();
  let frame: LocalFrame | undefined;

  function lifetime(sample: Sample): number {
    switch (sample.mode) {
      case "plain":
        return preset.plainLifetimeSeconds;
      case "free":
        return preset.lifetimeSeconds * preset.freeLifetimeFactor;
      case "facade":
        return preset.lifetimeSeconds;
    }
  }

  function newTrail(observation: RibbonObservation): Trail {
    return {
      id: observation.id,
      role: observation.role,
      reduced: observation.reducedMotion,
      samples: [],
      ground: observation.groundMeters,
      lastMove: observation.timeSeconds,
      lastSeen: observation.timeSeconds,
      detached: false,
      travelled: 0,
      phase: (trails.size + 1) * 2.399,
    };
  }

  /** Drop the trail seen longest ago, so a new one fits under the cap. */
  function makeRoom(): void {
    while (trails.size >= preset.maxRibbons) {
      let oldest: Trail | undefined;
      for (const trail of trails.values())
        if (oldest === undefined || trail.lastSeen < oldest.lastSeen)
          oldest = trail;
      if (oldest === undefined) return;
      trails.delete(oldest.id);
    }
  }

  /**
   * The wall a new sample leans on. The one already followed is kept for a
   * moment, unless it is out of reach or a clearly nearer one appears, so
   * the ribbon does not twitch between two walls of a narrow street.
   */
  function chooseWall(
    trail: Trail,
    rings: readonly FacadeRing[],
    point: LocalPoint,
    heading: LocalPoint,
    time: number,
  ): FacadeContact | undefined {
    const radius = preset.facadeRadiusMeters;
    const nearest = nearestFacade(
      rings,
      point,
      radius,
      heading,
      preset.facadeCornerReachMeters,
    );
    const held =
      trail.wall === undefined
        ? undefined
        : rings.find((ring) => ring.key === trail.wall!.key);
    if (held !== undefined && nearest?.ring.key !== held.key) {
      const current = ringContact(held, point, heading);
      const keep =
        current.distance <= radius * 1.15 &&
        besideWall(current, preset.facadeCornerReachMeters) &&
        (time - trail.wall!.since < preset.facadeHoldSeconds ||
          nearest === undefined ||
          nearest.distance > current.distance * 0.7);
      if (keep) return current;
    }
    if (nearest === undefined) {
      delete trail.wall;
      return undefined;
    }
    if (trail.wall?.key !== nearest.ring.key)
      trail.wall = { key: nearest.ring.key, since: time };
    return nearest;
  }

  function emit(
    trail: Trail,
    point: LocalPoint,
    time: number,
    heading: LocalPoint,
    speed: number,
  ): void {
    if (frame === undefined) return;
    let mode: SampleMode = "plain";
    let contact: FacadeContact | undefined;
    let direction: 1 | -1 = 1;
    let strength = 0;
    let ahead = 0;
    if (!trail.reduced) {
      const rings = options.facades(point, frame, preset.facadeRadiusMeters);
      if (rings !== undefined) {
        contact = chooseWall(trail, rings, point, heading, time);
        mode = contact === undefined ? "free" : "facade";
      }
    }
    if (
      contact === undefined &&
      mode === "free" &&
      trail.leaned !== undefined
    ) {
      const carried = roundTheCorner(trail.leaned, point);
      if (carried !== undefined) {
        ({ contact, direction, ahead, strength } = carried);
        mode = "facade";
      } else delete trail.leaned;
    } else if (contact !== undefined) {
      const { points } = contact.ring;
      const [ax, ay] = points[contact.edge]!;
      const [bx, by] = points[(contact.edge + 1) % points.length]!;
      direction = (bx - ax) * heading[0] + (by - ay) * heading[1] >= 0 ? 1 : -1;
      strength =
        1 -
        smoothstep(
          preset.facadeRadiusMeters * 0.65,
          preset.facadeRadiusMeters,
          contact.distance,
        );
      trail.leaned = { contact, direction, strength };
    } else delete trail.leaned;
    trail.samples.push({
      point,
      ground: trail.ground,
      time,
      heading,
      speed,
      mode,
      ...(contact === undefined ? {} : { contact }),
      direction,
      strength,
      ahead,
      seed: trail.phase + trail.travelled * 0.35,
    });
    if (trail.samples.length > preset.maxSamples) trail.samples.shift();
    trail.lastEmit = { point, time };
  }

  /**
   * A body that has walked past the end of the wall it was beside: the
   * ribbon keeps to that wall, as if it ran on round the corner, and lets
   * go of it over the release distance.
   */
  function roundTheCorner(
    leaned: NonNullable<Trail["leaned"]>,
    point: LocalPoint,
  ):
    | {
        contact: FacadeContact;
        direction: 1 | -1;
        ahead: number;
        strength: number;
      }
    | undefined {
    const { contact, direction } = leaned;
    const { points } = contact.ring;
    const a = points[contact.edge]!;
    const b = points[(contact.edge + 1) % points.length]!;
    const [from, corner] = direction === 1 ? [a, b] : [b, a];
    const length = Math.hypot(corner[0] - from[0], corner[1] - from[1]) || 1;
    const tangent: LocalPoint = [
      (corner[0] - from[0]) / length,
      (corner[1] - from[1]) / length,
    ];
    const ahead =
      (point[0] - corner[0]) * tangent[0] + (point[1] - corner[1]) * tangent[1];
    if (ahead <= 0 || ahead >= preset.facadeReleaseMeters) return undefined;
    const lateral = Math.abs(
      (point[0] - corner[0]) * tangent[1] - (point[1] - corner[1]) * tangent[0],
    );
    if (lateral > preset.facadeRadiusMeters) return undefined;
    return {
      contact: {
        ring: contact.ring,
        edge: contact.edge,
        t: direction === 1 ? 1 : 0,
        distance: Math.hypot(point[0] - corner[0], point[1] - corner[1]),
      },
      direction,
      ahead,
      strength:
        leaned.strength *
        (1 - smoothstep(0, preset.facadeReleaseMeters, ahead)),
    };
  }

  function observe(observation: RibbonObservation): void {
    const time = observation.timeSeconds;
    let trail = trails.get(observation.id);
    if (
      trail !== undefined &&
      (trail.role !== observation.role ||
        trail.reduced !== observation.reducedMotion)
    ) {
      trails.delete(observation.id);
      trail = undefined;
    }
    if (!observation.visible) {
      // Hidden: what is drawn fades; nothing is added until it is drawn
      // again, and then it starts afresh rather than joining across the gap.
      if (trail !== undefined) trail.detached = true;
      return;
    }
    if (trail?.detached === true) {
      trails.delete(observation.id);
      trail = undefined;
    }
    let point = frame?.toLocal(observation.lngLat);
    if (
      frame === undefined ||
      point === undefined ||
      Math.hypot(point[0], point[1]) > preset.frameRadiusMeters
    ) {
      // A new frame is a new place: every ribbon drawn in the old one ends.
      trails.clear();
      trail = undefined;
      frame = createLocalFrame(observation.lngLat[0], observation.lngLat[1]);
      point = frame.toLocal(observation.lngLat);
    }
    if (trail === undefined) {
      makeRoom();
      trail = newTrail(observation);
      trails.set(observation.id, trail);
    }
    trail.lastSeen = time;
    trail.ground = observation.groundMeters;

    const last = trail.lastRaw;
    if (last !== undefined) {
      const step = distance(point, last.point);
      const elapsed = time - last.time;
      const jump =
        step > preset.teleportMeters ||
        (step > 2 &&
          (elapsed <= 0 || step / elapsed > preset.maxSpeedMetersPerSecond));
      if (jump || elapsed < 0) {
        // A teleport, a new source, a clock gone backwards: start over here.
        trail.samples = [];
        delete trail.smoothed;
        delete trail.lastEmit;
        delete trail.wall;
        delete trail.leaned;
      }
    }
    const previousRaw = trail.lastRaw;
    trail.lastRaw = { point, time };
    if (trail.smoothed === undefined) {
      trail.smoothed = point;
    } else if (previousRaw !== undefined && time > previousRaw.time) {
      const blend =
        1 - Math.exp(-(time - previousRaw.time) / preset.smoothingSeconds);
      trail.smoothed = [
        trail.smoothed[0] + (point[0] - trail.smoothed[0]) * blend,
        trail.smoothed[1] + (point[1] - trail.smoothed[1]) * blend,
      ];
    }
    const head = trail.smoothed;
    if (previousRaw !== undefined && distance(point, previousRaw.point) > 0.02)
      trail.lastMove = time;

    const emitted = trail.lastEmit;
    if (emitted === undefined) {
      emit(trail, head, time, [0, 0], 0);
      return;
    }
    const moved = distance(head, emitted.point);
    const elapsed = time - emitted.time;
    if (
      moved < preset.sampleSpacingMeters &&
      !(moved >= 0.08 && elapsed >= preset.sampleIntervalSeconds)
    )
      return;
    const heading: LocalPoint = [
      (head[0] - emitted.point[0]) / moved,
      (head[1] - emitted.point[1]) / moved,
    ];
    const speed = elapsed > 0 ? Math.min(moved / elapsed, 10) : 0;
    const start = trail.travelled;
    // A fix that lands a few metres on is filled in along the way, so the
    // ribbon stays a curve instead of one long straight blade.
    const steps = Math.max(1, Math.floor(moved / preset.sampleSpacingMeters));
    for (let index = 1; index <= steps; index += 1) {
      const fraction = index / steps;
      trail.travelled = start + moved * fraction;
      emit(
        trail,
        [
          emitted.point[0] + (head[0] - emitted.point[0]) * fraction,
          emitted.point[1] + (head[1] - emitted.point[1]) * fraction,
        ],
        emitted.time + elapsed * fraction,
        heading,
        speed,
      );
    }
  }

  function advance(now: number): void {
    for (const trail of [...trails.values()]) {
      if (trail.reduced) {
        if (
          trail.detached ||
          now - trail.lastMove > preset.reducedLingerSeconds
        )
          trail.samples = [];
      } else {
        trail.samples = trail.samples.filter(
          (sample) => now - sample.time < lifetime(sample),
        );
      }
      if (trail.samples.length === 0 && trail.detached) trails.delete(trail.id);
    }
  }

  /** Where one sample is drawn `age` seconds after it was laid. */
  function place(sample: Sample, age: number, reduced: boolean): ControlPoint {
    const [px, py] = sample.point;
    const base = sample.ground + preset.groundOffsetMeters;
    if (reduced)
      return { x: px, y: py, z: base, alpha: 1, stand: 0, wall: NO_WALL };
    const life = lifetime(sample);
    const alpha = 1 - smoothstep(life * 0.5, life, age);
    if (sample.mode === "plain")
      return { x: px, y: py, z: base, alpha, stand: 0, wall: NO_WALL };
    if (sample.mode === "free" || sample.contact === undefined) {
      // An open square: a slow sway sideways and a little rise, dissolving.
      const [hx, hy] = sample.heading;
      const grow = Math.pow(smoothstep(0, life, age), 1.2);
      const sway =
        preset.freeSwayMeters * grow * Math.sin(sample.seed + age * 1.3);
      return {
        x: px - hy * sway,
        y: py + hx * sway,
        z: base + preset.liftMeters * 0.5 * smoothstep(life * 0.2, life, age),
        alpha,
        stand: 0,
        wall: NO_WALL,
      };
    }
    // A long, eased approach: the ribbon bends over to the wall in a curve,
    // not a corner, and reaches it about halfway through its life.
    const lean = smoothstep(life * 0.04, life * 0.55, age) * sample.strength;
    const follow =
      Math.min(preset.followMetersPerSecond, 0.3 * sample.speed) *
      Math.max(0, age - life * 0.2);
    const path = walkFacade(
      sample.contact,
      sample.direction,
      sample.ahead + follow,
      preset.facadeGapMeters,
    );
    const [qx, qy] = path.point;
    // Toward the wall from the path: the band's upper edge leans that way.
    const [tx, ty] = path.tangent;
    const wall: LocalPoint = sample.direction === 1 ? [-ty, tx] : [ty, -tx];
    return {
      x: px + (qx - px) * lean,
      y: py + (qy - py) * lean,
      z:
        base +
        preset.liftMeters *
          lean *
          (0.4 + 0.6 * smoothstep(life * 0.3, life * 0.9, age)),
      // Where it had to let go of the wall, it fades out in place.
      alpha: alpha * (1 - smoothstep(0, 1.5, path.overshoot)),
      stand: lean * preset.facadeStand,
      wall,
    };
  }

  function write(buffers: RibbonBuffers, now: number): number {
    const pointsPerSlot = ribbonPointCapacity(preset);
    const { positions, data } = buffers;
    let slot = 0;
    for (const trail of trails.values()) {
      if (slot >= preset.maxRibbons) break;
      const control: ControlPoint[] = [];
      // The live head keeps the ribbon on the body between samples; once the
      // body stops, it fades first, and the rest follows on its own clock.
      if (!trail.detached && trail.smoothed !== undefined) {
        const still = now - trail.lastMove;
        const headAlpha = trail.reduced ? 1 : 1 - smoothstep(0, 0.6, still);
        const newest = trail.samples.at(-1);
        if (
          headAlpha > 0 &&
          (newest === undefined ||
            distance(newest.point, trail.smoothed) > 0.01)
        ) {
          control.push({
            x: trail.smoothed[0],
            y: trail.smoothed[1],
            z: trail.ground + preset.groundOffsetMeters,
            alpha: headAlpha,
            stand: 0,
            wall: NO_WALL,
          });
        }
      }
      for (let index = trail.samples.length - 1; index >= 0; index -= 1) {
        const sample = trail.samples[index]!;
        control.push(
          place(sample, Math.max(0, now - sample.time), trail.reduced),
        );
      }
      if (control.length < 2) continue;
      relax(control);

      const base = slot * pointsPerSlot;
      const role = trail.role === "avaia" ? 1 : 0;
      let count = 0;
      let along = 0;
      let previous: [number, number, number] | undefined;
      const curve: {
        p: [number, number, number];
        alpha: number;
        stand: number;
        wall: LocalPoint;
        along: number;
      }[] = [];
      for (let segment = 0; segment < control.length - 1; segment += 1) {
        const p0 = control[Math.max(0, segment - 1)]!;
        const p1 = control[segment]!;
        const p2 = control[segment + 1]!;
        const p3 = control[Math.min(control.length - 1, segment + 2)]!;
        const last = segment === control.length - 2;
        for (
          let step = 0;
          step < RIBBON_SUBDIVISIONS + (last ? 1 : 0);
          step += 1
        ) {
          const t = step / RIBBON_SUBDIVISIONS;
          const t2 = t * t;
          const t3 = t2 * t;
          // Uniform Catmull-Rom: through every sample, smooth between them.
          const cr = (a: number, b: number, c: number, d: number) =>
            0.5 *
            (2 * b +
              (-a + c) * t +
              (2 * a - 5 * b + 4 * c - d) * t2 +
              (-a + 3 * b - 3 * c + d) * t3);
          const p: [number, number, number] = [
            cr(p0.x, p1.x, p2.x, p3.x),
            cr(p0.y, p1.y, p2.y, p3.y),
            cr(p0.z, p1.z, p2.z, p3.z),
          ];
          if (previous !== undefined)
            along += Math.hypot(
              p[0] - previous[0],
              p[1] - previous[1],
              p[2] - previous[2],
            );
          previous = p;
          curve.push({
            p,
            alpha: p1.alpha + (p2.alpha - p1.alpha) * t,
            stand: p1.stand + (p2.stand - p1.stand) * t,
            wall: p1.stand >= p2.stand ? p1.wall : p2.wall,
            along,
          });
        }
      }
      const reducedLimit = trail.reduced ? preset.reducedTraceMeters : Infinity;
      const total = Math.min(along, reducedLimit);
      if (total <= 0.05) continue;
      const half = preset.widthMeters / 2;
      const used = Math.min(
        pointsPerSlot,
        curve.findIndex((point) => point.along > reducedLimit) >>> 0,
        curve.length,
      );
      // The band's sideways direction at each point: across the curve, on
      // the ground. Which way round it lies is settled next.
      const across: LocalPoint[] = [];
      for (let index = 0; index < used; index += 1) {
        const before = curve[Math.max(0, index - 1)]!.p;
        const after = curve[Math.min(curve.length - 1, index + 1)]!.p;
        const tx = after[0] - before[0];
        const ty = after[1] - before[1];
        const tl = Math.hypot(tx, ty) || 1;
        across.push([-ty / tl, tx / tl]);
      }
      // Where it leans hardest on a wall, the band lies with its upper edge
      // toward that wall, so it faces the street. Everywhere else it
      // carries on the way its neighbour lies: the band never twists
      // through itself where it rounds a corner, leaves a wall or doubles
      // back.
      const flips = new Int8Array(used);
      let anchor = 0;
      for (let index = 1; index < used; index += 1)
        if (curve[index]!.stand > curve[anchor]!.stand) anchor = index;
      if (used > 0) {
        const { stand, wall } = curve[anchor]!;
        const [hx, hy] = across[anchor]!;
        flips[anchor] =
          stand >= 0.12 && hx * wall[0] + hy * wall[1] < 0 ? -1 : 1;
      }
      const follow = (index: number, from: number) => {
        const [hx, hy] = across[index]!;
        const [px, py] = across[from]!;
        flips[index] = (hx * px + hy * py) * flips[from]! < 0 ? -1 : 1;
      };
      for (let index = anchor - 1; index >= 0; index -= 1)
        follow(index, index + 1);
      for (let index = anchor + 1; index < used; index += 1)
        follow(index, index - 1);
      // A band wider than the bend it takes folds over on its inside edge
      // and darkens there: hold each half-width under the local radius of
      // curvature, eased over its neighbours so the width never pops.
      const bend = new Float32Array(used).fill(Infinity);
      for (let index = 1; index < used - 1; index += 1) {
        const a = curve[index - 1]!.p;
        const b = curve[index]!.p;
        const c = curve[index + 1]!.p;
        const ux = b[0] - a[0];
        const uy = b[1] - a[1];
        const vx = c[0] - b[0];
        const vy = c[1] - b[1];
        const lu = Math.hypot(ux, uy);
        const lv = Math.hypot(vx, vy);
        if (lu < 1e-4 || lv < 1e-4) continue;
        const turn = Math.acos(
          Math.max(-1, Math.min(1, (ux * vx + uy * vy) / (lu * lv))),
        );
        if (turn > 1e-3) bend[index] = (0.5 * (lu + lv)) / turn;
      }
      const roomy = new Float32Array(used);
      for (let index = 0; index < used; index += 1) {
        let radius = Infinity;
        for (
          let near = Math.max(0, index - 3);
          near <= Math.min(used - 1, index + 3);
          near += 1
        )
          radius = Math.min(radius, bend[near]!);
        roomy[index] = radius;
      }
      for (let index = 0; index < used; index += 1) {
        const point = curve[index]!;
        const [hx, hy] = across[index]!;
        const flip = flips[index]!;
        // Flat on the ground near the body, leaning up against the wall it
        // follows: the band turns from across the street to up the facade.
        let wx = hx * flip * (1 - point.stand);
        let wy = hy * flip * (1 - point.stand);
        let wz = point.stand;
        const wl = Math.hypot(wx, wy, wz) || 1;
        wx /= wl;
        wy /= wl;
        wz /= wl;
        const u = point.along / total;
        // Full just behind the feet, thinning to a fine tail — never to a
        // hairline before the alpha has already let it go.
        const taper =
          (0.35 + 0.65 * smoothstep(0, 0.6, point.along)) *
          (0.22 + 0.78 * Math.pow(Math.max(0, 1 - u), 0.45));
        const width = Math.min(half * taper, 0.75 * roomy[index]!);
        const alpha = point.alpha * smoothstep(0, 0.45, point.along);
        for (let side = 0; side < 2; side += 1) {
          const sign = side === 0 ? -1 : 1;
          const vertex = (base + count) * 2 + side;
          positions[vertex * 3] = point.p[0] + wx * width * sign;
          positions[vertex * 3 + 1] = point.p[1] + wy * width * sign;
          positions[vertex * 3 + 2] = point.p[2] + wz * width * sign;
          data[vertex * 4] = point.along;
          data[vertex * 4 + 1] = sign;
          data[vertex * 4 + 2] = alpha;
          data[vertex * 4 + 3] = role;
        }
        count += 1;
      }
      collapse(buffers, base, count, pointsPerSlot);
      slot += 1;
    }
    for (let empty = slot; empty < preset.maxRibbons; empty += 1)
      collapse(buffers, empty * pointsPerSlot, 0, pointsPerSlot);
    return slot;
  }

  return {
    observe,
    remove(id) {
      trails.delete(id);
    },
    clear() {
      trails.clear();
    },
    advance,
    active() {
      for (const trail of trails.values())
        if (trail.samples.length > 0) return true;
      return false;
    },
    frame: () => frame,
    write,
    stats() {
      let samples = 0;
      for (const trail of trails.values()) samples += trail.samples.length;
      return { ribbons: trails.size, samples };
    },
  };
}

interface ControlPoint {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly alpha: number;
  /** How far the band leans up, 0 flat, toward `wall`. */
  readonly stand: number;
  /** Unit direction toward the wall it leans on; zero when on open ground. */
  readonly wall: LocalPoint;
}

const NO_WALL: LocalPoint = [0, 0];

/**
 * Two light passes of a 1-2-1 filter over the drifted samples, the head and
 * the tail held: neighbours that lean on different walls, or on a wall and
 * open ground, meet in a curve instead of a kink.
 */
function relax(control: ControlPoint[]): void {
  for (let pass = 0; pass < 2; pass += 1) {
    const source = control.slice();
    for (let index = 1; index < source.length - 1; index += 1) {
      const a = source[index - 1]!;
      const b = source[index]!;
      const c = source[index + 1]!;
      const mix = (x: number, y: number, z: number) =>
        0.25 * x + 0.5 * y + 0.25 * z;
      control[index] = {
        ...b,
        x: mix(a.x, b.x, c.x),
        y: mix(a.y, b.y, c.y),
        z: mix(a.z, b.z, c.z),
        stand: mix(a.stand, b.stand, c.stand),
      };
    }
  }
}

/** Fold a slot's unused tail onto its last point: zero-area, nothing drawn. */
function collapse(
  { positions, data }: RibbonBuffers,
  base: number,
  used: number,
  capacity: number,
): void {
  const anchor = used === 0 ? undefined : (base + used - 1) * 2;
  for (let point = used; point < capacity; point += 1) {
    for (let side = 0; side < 2; side += 1) {
      const vertex = (base + point) * 2 + side;
      const from = anchor === undefined ? undefined : anchor + side;
      positions[vertex * 3] = from === undefined ? 0 : positions[from * 3]!;
      positions[vertex * 3 + 1] =
        from === undefined ? 0 : positions[from * 3 + 1]!;
      positions[vertex * 3 + 2] =
        from === undefined ? 0 : positions[from * 3 + 2]!;
      data[vertex * 4 + 2] = 0;
    }
  }
}

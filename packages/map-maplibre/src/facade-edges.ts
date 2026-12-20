// © 2026 aiaiaiai · aiaiaiai.org
// SPDX-License-Identifier: MPL-2.0

/**
 * The outer walls of the buildings near a body, in a flat local frame of
 * metres, for an effect to lean against. It is presentation geometry read
 * from footprints the map already paints: it never decides where anybody can
 * walk, and it invents no wall the data does not have.
 */

/** East, north: metres from a frame's anchor. */
export type LocalPoint = readonly [east: number, north: number];

/**
 * A flat equirectangular frame around one anchor. Its radius is MapLibre's,
 * so a metre here is a metre of `MercatorCoordinate.meterInMercatorCoordinateUnits`
 * at the anchor. Over the few hundred metres an effect spans, the difference
 * from the true ground is millimetres.
 */
export interface LocalFrame {
  readonly longitude: number;
  readonly latitude: number;
  toLocal(lngLat: readonly [number, number]): LocalPoint;
  toLngLat(point: LocalPoint): [longitude: number, latitude: number];
}

const EARTH_RADIUS_METERS = 6_371_008.8;
const RADIANS = Math.PI / 180;

export function createLocalFrame(
  longitude: number,
  latitude: number,
): LocalFrame {
  const north = EARTH_RADIUS_METERS * RADIANS;
  const east = north * Math.cos(latitude * RADIANS);
  return {
    longitude,
    latitude,
    toLocal: ([lng, lat]) => [
      (lng - longitude) * east,
      (lat - latitude) * north,
    ],
    toLngLat: ([x, y]) => [longitude + x / east, latitude + y / north],
  };
}

/** One building's outer ring, counter-clockwise, without a closing vertex. */
export interface FacadeRing {
  readonly key: string;
  readonly points: readonly LocalPoint[];
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
}

/** Shorter edges are corners of the data, not walls to follow. */
const MIN_EDGE_METERS = 0.05;

function signedArea(points: readonly LocalPoint[]): number {
  let area = 0;
  for (let index = 0; index < points.length; index += 1) {
    const [x1, y1] = points[index]!;
    const [x2, y2] = points[(index + 1) % points.length]!;
    area += x1 * y2 - x2 * y1;
  }
  return area / 2;
}

/**
 * A ring as walls: duplicates and the closing vertex dropped, wound
 * counter-clockwise so the outside is always on an edge's right. A ring too
 * small or too broken to have an outside is no wall at all.
 */
export function facadeRing(
  ring: readonly (readonly [number, number])[],
  frame: LocalFrame,
): FacadeRing | undefined {
  const points: LocalPoint[] = [];
  for (const vertex of ring) {
    if (!Number.isFinite(vertex[0]) || !Number.isFinite(vertex[1])) continue;
    const point = frame.toLocal(vertex);
    const last = points.at(-1);
    if (
      last !== undefined &&
      Math.hypot(point[0] - last[0], point[1] - last[1]) < MIN_EDGE_METERS
    )
      continue;
    points.push(point);
  }
  while (points.length > 1) {
    const first = points[0]!;
    const last = points.at(-1)!;
    if (Math.hypot(first[0] - last[0], first[1] - last[1]) >= MIN_EDGE_METERS)
      break;
    points.pop();
  }
  if (points.length < 3) return undefined;
  const area = signedArea(points);
  if (Math.abs(area) < 0.5) return undefined;
  if (area < 0) points.reverse();
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const [x, y] of points) {
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  }
  // The same footprint read from two tiles, or twice, is one building.
  const [kx, ky] = points.reduce(
    (sum, [x, y]) => [sum[0] + x, sum[1] + y],
    [0, 0],
  );
  const key = `${Math.round(kx / points.length)}:${Math.round(ky / points.length)}:${Math.round(area)}`;
  return { key, points, minX, minY, maxX, maxY };
}

export function pointInRing(ring: FacadeRing, [x, y]: LocalPoint): boolean {
  if (x < ring.minX || x > ring.maxX || y < ring.minY || y > ring.maxY)
    return false;
  let inside = false;
  const { points } = ring;
  for (let i = 0, j = points.length - 1; i < points.length; j = i, i += 1) {
    const [xi, yi] = points[i]!;
    const [xj, yj] = points[j]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi)
      inside = !inside;
  }
  return inside;
}

/** Where a point meets the nearest wall of one ring. */
export interface FacadeContact {
  readonly ring: FacadeRing;
  /** The edge from `points[edge]` to the next vertex. */
  readonly edge: number;
  /** How far along that edge, 0 to 1. */
  readonly t: number;
  readonly distance: number;
}

function edgeContact(
  ring: FacadeRing,
  edge: number,
  [x, y]: LocalPoint,
): { t: number; distance: number } {
  const [ax, ay] = ring.points[edge]!;
  const [bx, by] = ring.points[(edge + 1) % ring.points.length]!;
  const dx = bx - ax;
  const dy = by - ay;
  const lengthSquared = dx * dx + dy * dy;
  const t =
    lengthSquared === 0
      ? 0
      : Math.max(
          0,
          Math.min(1, ((x - ax) * dx + (y - ay) * dy) / lengthSquared),
        );
  return { t, distance: Math.hypot(ax + dx * t - x, ay + dy * t - y) };
}

/** Two contacts this close are the same corner, seen from two edges. */
const CORNER_TIE_METERS = 0.05;

function alignment(ring: FacadeRing, edge: number, [hx, hy]: LocalPoint) {
  const [ax, ay] = ring.points[edge]!;
  const [bx, by] = ring.points[(edge + 1) % ring.points.length]!;
  const length = Math.hypot(bx - ax, by - ay) || 1;
  return Math.abs(((bx - ax) * hx + (by - ay) * hy) / length);
}

/**
 * The nearest wall of one ring to a point. At a corner both edges are as
 * near; the one running most nearly the way the body walks is the one to
 * follow, so a ribbon at the end of a block turns the corner ahead of it
 * instead of doubling back along the side street.
 */
export function ringContact(
  ring: FacadeRing,
  point: LocalPoint,
  heading: LocalPoint = [0, 0],
): FacadeContact {
  let best: FacadeContact = { ring, edge: 0, t: 0, distance: Infinity };
  for (let edge = 0; edge < ring.points.length; edge += 1) {
    const contact = edgeContact(ring, edge, point);
    if (contact.distance < best.distance - CORNER_TIE_METERS) {
      best = { ring, edge, ...contact };
    } else if (
      Math.abs(contact.distance - best.distance) <= CORNER_TIE_METERS &&
      alignment(ring, edge, heading) > alignment(ring, best.edge, heading)
    ) {
      best = { ring, edge, ...contact };
    }
  }
  return best;
}

/**
 * Whether a contact is a wall beside the point, not just a corner it has
 * walked past. A corner seen from afar pulls radially, fanning a ribbon out
 * across a side street; it only counts close up.
 */
export function besideWall(
  contact: FacadeContact,
  cornerReachMeters: number,
): boolean {
  const atCorner = contact.t <= 1e-6 || contact.t >= 1 - 1e-6;
  return !atCorner || contact.distance <= cornerReachMeters;
}

/**
 * The nearest outside wall within reach. A point standing inside a footprint
 * — a terrace, a courtyard the data closed — leans on nothing: the wall it
 * would find is one it is already through.
 */
export function nearestFacade(
  rings: readonly FacadeRing[],
  point: LocalPoint,
  radiusMeters: number,
  heading: LocalPoint = [0, 0],
  cornerReachMeters = Infinity,
): FacadeContact | undefined {
  let best: FacadeContact | undefined;
  const [x, y] = point;
  for (const ring of rings) {
    if (
      x < ring.minX - radiusMeters ||
      x > ring.maxX + radiusMeters ||
      y < ring.minY - radiusMeters ||
      y > ring.maxY + radiusMeters
    )
      continue;
    const contact = ringContact(ring, point, heading);
    if (contact.distance > radiusMeters) continue;
    if (!besideWall(contact, cornerReachMeters)) continue;
    if (best !== undefined && contact.distance >= best.distance) continue;
    if (pointInRing(ring, point)) return undefined;
    best = contact;
  }
  return best;
}

/** A point on the path that runs outside a ring's walls, a gap away. */
export interface FacadePathPoint {
  readonly point: LocalPoint;
  /** Unit direction of travel along the wall. */
  readonly tangent: LocalPoint;
  /**
   * Metres of the walk left over where it had to stop — an inside corner, or
   * too many corners — and let go of the wall. Zero while it follows.
   */
  readonly overshoot: number;
}

/** How many corners one sample may turn before it lets go anyway. */
const MAX_CORNERS = 3;

/**
 * Walk `distance` metres along the outside of a ring from a contact, `gap`
 * metres off the wall, in `direction` (+1 with the ring's winding, -1
 * against it). An outside corner is rounded on the gap's radius, so the
 * path curls around the building; an inside corner stops it there, so it
 * never cuts through the wall it was following.
 */
export function walkFacade(
  contact: FacadeContact,
  direction: 1 | -1,
  distance: number,
  gap: number,
): FacadePathPoint {
  const { points } = contact.ring;
  const count = points.length;
  // Walking against the winding is walking a clockwise ring, whose outside
  // is on each edge's left.
  const side = direction;
  const vertex = (index: number) => points[((index % count) + count) % count]!;
  const edgeFrom = (edge: number): [LocalPoint, LocalPoint] =>
    direction === 1
      ? [vertex(edge), vertex(edge + 1)]
      : [vertex(edge + 1), vertex(edge)];
  const unit = ([ax, ay]: LocalPoint, [bx, by]: LocalPoint) => {
    const length = Math.hypot(bx - ax, by - ay);
    return {
      length,
      d: (length === 0 ? [0, 0] : [(bx - ax) / length, (by - ay) / length]) as [
        number,
        number,
      ],
    };
  };
  const outward = ([dx, dy]: LocalPoint): LocalPoint => [side * dy, -side * dx];

  let edge = contact.edge;
  // Progress along the current edge, measured in the direction walked.
  let along = direction === 1 ? contact.t : 1 - contact.t;
  let remaining = Math.max(0, distance);
  for (let corner = 0; corner <= MAX_CORNERS; corner += 1) {
    const [a, b] = edgeFrom(edge);
    const { length, d } = unit(a, b);
    const n = outward(d);
    const left = (1 - along) * length;
    if (remaining <= left || corner === MAX_CORNERS) {
      const travelled = along * length + Math.min(remaining, left);
      return {
        point: [
          a[0] + d[0] * travelled + n[0] * gap,
          a[1] + d[1] * travelled + n[1] * gap,
        ],
        tangent: d,
        overshoot: Math.max(0, remaining - left),
      };
    }
    remaining -= left;
    const nextEdge = edge + direction;
    const [, c] = edgeFrom(nextEdge);
    const next = unit(b, c).d;
    const turn = d[0] * next[1] - d[1] * next[0];
    const convex = side * turn > 0;
    if (!convex) {
      return {
        point: [b[0] + n[0] * gap, b[1] + n[1] * gap],
        tangent: d,
        overshoot: remaining,
      };
    }
    // Round the outside corner on the gap's radius: the normal turns with
    // the direction of travel, from this edge's to the next one's.
    const angle = Math.acos(
      Math.max(-1, Math.min(1, d[0] * next[0] + d[1] * next[1])),
    );
    const arc = angle * gap;
    if (remaining <= arc) {
      const swept = (gap === 0 ? angle : remaining / gap) * Math.sign(turn);
      const cos = Math.cos(swept);
      const sin = Math.sin(swept);
      const normal: LocalPoint = [
        n[0] * cos - n[1] * sin,
        n[0] * sin + n[1] * cos,
      ];
      const tangent: LocalPoint = [
        d[0] * cos - d[1] * sin,
        d[0] * sin + d[1] * cos,
      ];
      return {
        point: [b[0] + normal[0] * gap, b[1] + normal[1] * gap],
        tangent,
        overshoot: 0,
      };
    }
    remaining -= arc;
    edge = (nextEdge + count) % count;
    along = 0;
  }
  // Unreachable: the loop returns on its last corner.
  return { point: [0, 0], tangent: [1, 0], overshoot: 0 };
}

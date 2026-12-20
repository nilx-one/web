// © 2026 aiaiaiai · aiaiaiai.org
// SPDX-License-Identifier: MPL-2.0

import { describe, expect, it } from "vitest";

import {
  besideWall,
  createLocalFrame,
  facadeRing,
  nearestFacade,
  pointInRing,
  ringContact,
  walkFacade,
  type FacadeRing,
  type LocalPoint,
} from "./facade-edges";

const frame = createLocalFrame(30.5234, 50.4501);
const lngLat = (points: LocalPoint[]) =>
  points.map((point) => frame.toLngLat(point));
/** A 10 × 6 m block, south-west corner at the origin, given clockwise. */
const block = (): FacadeRing =>
  facadeRing(
    lngLat([
      [0, 0],
      [0, 6],
      [10, 6],
      [10, 0],
      [0, 0],
    ]),
    frame,
  )!;
const near = (a: LocalPoint, b: LocalPoint, digits = 3) => {
  expect(a[0]).toBeCloseTo(b[0], digits);
  expect(a[1]).toBeCloseTo(b[1], digits);
};

describe("local frame", () => {
  it("round-trips a point and measures metres", () => {
    const [lng, lat] = frame.toLngLat([120, -80]);
    near(frame.toLocal([lng, lat]), [120, -80], 6);
    // One degree of latitude is about 111 km on MapLibre's sphere.
    expect(frame.toLocal([30.5234, 51.4501])[1]).toBeCloseTo(111_195, -2);
  });
});

describe("facadeRing", () => {
  it("winds a footprint counter-clockwise and drops its closing vertex", () => {
    const ring = block();
    expect(ring.points).toHaveLength(4);
    let area = 0;
    for (let i = 0; i < ring.points.length; i += 1) {
      const [x1, y1] = ring.points[i]!;
      const [x2, y2] = ring.points[(i + 1) % ring.points.length]!;
      area += x1 * y2 - x2 * y1;
    }
    expect(area / 2).toBeCloseTo(60, 1);
  });

  it("drops duplicate vertices and refuses a ring with no inside", () => {
    const ring = facadeRing(
      lngLat([
        [0, 0],
        [0, 0],
        [4, 0],
        [4, 4],
        [4, 4.01],
        [0, 4],
      ]),
      frame,
    )!;
    expect(ring.points).toHaveLength(4);
    expect(
      facadeRing(
        lngLat([
          [0, 0],
          [5, 0],
          [10, 0],
        ]),
        frame,
      ),
    ).toBeUndefined();
    expect(facadeRing([[Number.NaN, 0]], frame)).toBeUndefined();
  });

  it("gives the same footprint read twice the same key", () => {
    expect(block().key).toBe(block().key);
  });
});

describe("nearestFacade", () => {
  it("finds the wall beside a point within reach", () => {
    const contact = nearestFacade([block()], [4, -3], 5)!;
    expect(contact.distance).toBeCloseTo(3, 3);
    expect(contact.t).toBeGreaterThan(0);
    expect(contact.t).toBeLessThan(1);
    expect(nearestFacade([block()], [4, -8], 5)).toBeUndefined();
  });

  it("leans on nothing from inside a footprint", () => {
    expect(pointInRing(block(), [5, 3])).toBe(true);
    expect(nearestFacade([block()], [5, 3], 10)).toBeUndefined();
  });

  it("lets a corner pull only from close up", () => {
    // Past the block's south-east corner, out along the side street.
    const far = ringContact(block(), [14, -3]);
    expect(besideWall(far, 2.5)).toBe(false);
    expect(nearestFacade([block()], [14, -3], 10, [1, 0], 2.5)).toBeUndefined();
    expect(nearestFacade([block()], [11, -1], 10, [1, 0], 2.5)).toBeDefined();
  });

  it("at a corner, follows the edge running the way the body walks", () => {
    const ring = block();
    // Diagonally off the south-east corner: both edges are as near.
    const east = ringContact(ring, [11, -1], [1, 0]);
    const north = ringContact(ring, [11, -1], [0, 1]);
    const along = (edge: number) => {
      const [ax, ay] = ring.points[edge]!;
      const [bx, by] = ring.points[(edge + 1) % ring.points.length]!;
      return [Math.sign(Math.round(bx - ax)), Math.sign(Math.round(by - ay))];
    };
    expect(Math.abs(along(east.edge)[0]!)).toBe(1);
    expect(Math.abs(along(north.edge)[1]!)).toBe(1);
  });
});

describe("walkFacade", () => {
  const ring = block();
  const south = ringContact(ring, [3, -2]);

  it("runs along the wall, a gap off it", () => {
    const path = walkFacade(south, 1, 4, 1);
    near(path.point, [7, -1]);
    near(path.tangent, [1, 0]);
    expect(path.overshoot).toBe(0);
    near(walkFacade(south, -1, 2, 1).point, [1, -1]);
  });

  it("curls around an outside corner on the gap's radius", () => {
    // 7 m to the corner, then a quarter turn of radius 1.
    const quarter = walkFacade(south, 1, 7 + Math.PI / 4, 1);
    const [x, y] = quarter.point;
    expect(Math.hypot(x - 10, y)).toBeCloseTo(1, 3);
    near(quarter.point, [10 + Math.SQRT1_2, -Math.SQRT1_2]);
    // Past the turn it runs up the east wall.
    const up = walkFacade(south, 1, 7 + Math.PI / 2 + 2, 1);
    near(up.point, [11, 2]);
    near(up.tangent, [0, 1]);
    // And the other way, round the south-west corner and up the west wall.
    near(walkFacade(south, -1, 3 + Math.PI / 2 + 1, 1).point, [-1, 1]);
  });

  it("stops at an inside corner instead of cutting through the wall", () => {
    // An L: walking its inner wall meets the re-entrant corner at (4, 4).
    const ell = facadeRing(
      lngLat([
        [0, 0],
        [10, 0],
        [10, 4],
        [4, 4],
        [4, 10],
        [0, 10],
      ]),
      frame,
    )!;
    const contact = ringContact(ell, [7, 5]);
    const stopped = walkFacade(contact, 1, 8, 1);
    near(stopped.point, [4, 5]);
    expect(stopped.overshoot).toBeCloseTo(5, 3);
  });
});

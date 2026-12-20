// © 2026 aiaiaiai · aiaiaiai.org
// SPDX-License-Identifier: MPL-2.0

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

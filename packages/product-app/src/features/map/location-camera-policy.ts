// © 2026 aiaiaiai · aiaiaiai.org
// SPDX-License-Identifier: MPL-2.0

import {
  MAP_BODY_HANDOVER_ZOOM,
  MAP_SCALE_ZOOM,
  mapMetersPerPixel,
  type MapCamera,
  type MapCameraMotion,
  type MapCameraPadding,
  type MapDimension,
  type MapScale,
} from "@nilx-one/map-contract";
import type { ObservedGeolocation } from "@nilx-one/host-contract";

import type { ShellSafeArea } from "../../shell/app-shell";
import type { ShellPresentation } from "../../shell/shell-presentation";

/**
 * Camera policy for observed device location.
 *
 * A camera centred on a coordinate is presentation. It is never evidence that
 * a Bond is present there, and none of this writes shared-world state.
 */

/** Accurate GPS observations retain the established local-cell opening scale. */
export const FIRST_FIX_ZOOM = 18.5;

/** A manually declared coordinate can frame a readable body, not a GPS fix. */
export const DECLARED_OPENING_ZOOM = 20.25;

/** Above this uncertainty, keep more of the real surrounding world in frame. */
export const OPENING_ACCURACY_BASE_METERS = 50;

/**
 * A coarse GPS observation cannot justify the same tight framing as a precise
 * one. Every doubling of uncertainty widens the opening camera by one zoom
 * level; neighborhood scale is the lowest level needed for a local landing.
 * A manual position is a deliberate coordinate, not device sensor evidence.
 */
function openingCameraZoom(position: ObservedGeolocation): number {
  if (position.declared === true) return DECLARED_OPENING_ZOOM;
  if (!Number.isFinite(position.accuracyMeters))
    return MAP_SCALE_ZOOM.neighborhood;
  const uncertainty = Math.max(
    1,
    position.accuracyMeters / OPENING_ACCURACY_BASE_METERS,
  );
  return Math.max(
    MAP_SCALE_ZOOM.neighborhood,
    FIRST_FIX_ZOOM - Math.log2(uncertainty),
  );
}

/** Recentering never leaves the camera further out than useful local context. */
export const RECENTER_MIN_SCALE: MapScale = "neighborhood";

/** Focusing an identity goes as close as the published styles stay legible. */
export const CLOSE_UP_SCALE: MapScale = "building";

/**
 * The scale a body is drawn from. Taking the wheel lands at least this close so
 * that the identity which just took it is actually standing on the world rather
 * than being announced by a card.
 */
export const BODY_VISIBLE_SCALE: MapScale = "street";

/**
 * A narrow viewport shows less ground at the same zoom, so it starts slightly
 * wider to keep the same amount of context around the observation.
 */
const PRESENTATION_ZOOM_OFFSET: Readonly<Record<ShellPresentation, number>> = {
  compact: -0.5,
  regular: 0,
  wide: 0.25,
};

/**
 * Foreground chrome the observation must not hide behind: room for the card
 * over the body above, the Dock below it or, on a wide viewport, to the left,
 * and the shell gutters elsewhere. Safe-area insets are added on top of these
 * by `locationCameraPadding`. The Dock's own numbers stand in only until it
 * can be measured.
 */
const CHROME_INSETS: Readonly<Record<ShellPresentation, MapCameraPadding>> = {
  compact: { top: 64, right: 16, bottom: 232, left: 16 },
  regular: { top: 72, right: 24, bottom: 248, left: 24 },
  wide: { top: 88, right: 32, bottom: 32, left: 512 },
};

/**
 * Pitch rises with zoom so one world becomes progressively more dimensional
 * instead of switching into a separate building view. Explicit 2D keeps the
 * same geography flat and is never overridden by this ramp.
 */
export function locationCameraPitch(
  zoom: number,
  dimension: MapDimension,
): number {
  if (dimension === "flat") {
    return 0;
  }
  if (zoom <= MAP_SCALE_ZOOM.city) {
    return 0;
  }
  if (zoom >= MAP_SCALE_ZOOM.building) {
    return 48;
  }

  const span = MAP_SCALE_ZOOM.building - MAP_SCALE_ZOOM.city;
  const progress = (zoom - MAP_SCALE_ZOOM.city) / span;
  return Math.round(progress * 48);
}

export function locationCameraZoom(
  scale: MapScale,
  presentation: ShellPresentation,
): number {
  return MAP_SCALE_ZOOM[scale] + PRESENTATION_ZOOM_OFFSET[presentation];
}

export interface LocationCameraContext {
  readonly presentation: ShellPresentation;
  readonly dimension: MapDimension;
  readonly safeArea: ShellSafeArea;
  /**
   * What covers the world from below and from the left, as it is laid out
   * right now. It already stands clear of the safe area.
   */
  readonly chrome?: { readonly bottom: number; readonly left: number };
}

export function locationCameraPadding(
  context: LocationCameraContext,
): MapCameraPadding {
  const insets = CHROME_INSETS[context.presentation];
  const resting = {
    top: insets.top + context.safeArea.top,
    right: insets.right + context.safeArea.right,
    bottom: insets.bottom + context.safeArea.bottom,
    left: insets.left + context.safeArea.left,
  };
  const { chrome } = context;
  if (chrome === undefined) return resting;
  // What is measured replaces the guess for the Dock; where nothing covers
  // that edge, the gutter is still kept.
  const gutter = insets.right;
  return {
    ...resting,
    bottom: Math.max(chrome.bottom, gutter + context.safeArea.bottom),
    left: Math.max(chrome.left, gutter + context.safeArea.left),
  };
}

/** Where the camera goes when the first observation of a world resolves. */
export function firstFixCamera(
  position: ObservedGeolocation,
  context: LocationCameraContext,
): MapCamera {
  const zoom = openingCameraZoom(position);
  return {
    center: [position.longitude, position.latitude],
    zoom,
    bearing: 0,
    pitch: locationCameraPitch(zoom, context.dimension),
  };
}

/**
 * Recentering respects where the person already is: their zoom, bearing and
 * pitch survive unless they are so far out that the observation would carry no
 * local context. Only a zoom this policy had to raise brings the pitch ramp
 * with it; a camera the person built keeps the pitch they chose.
 */
export function recenterCamera(
  position: ObservedGeolocation,
  current: MapCamera,
  context: LocationCameraContext,
): MapCamera {
  const minimum = locationCameraZoom(RECENTER_MIN_SCALE, context.presentation);
  const raised = current.zoom < minimum;
  const zoom = raised ? minimum : current.zoom;

  return {
    center: [position.longitude, position.latitude],
    zoom,
    bearing: current.bearing,
    pitch:
      context.dimension === "flat"
        ? 0
        : raised
          ? locationCameraPitch(zoom, "volumetric")
          : current.pitch,
  };
}

/**
 * The closest the world goes on purpose. Focusing an identity is a deliberate
 * "take me to it", so it lands close enough for the body to stand on the world
 * rather than preserving the zoom the person happened to be at.
 */
export function closeUpCamera(
  position: ObservedGeolocation,
  context: LocationCameraContext,
): MapCamera {
  const zoom = Math.max(
    MAP_BODY_HANDOVER_ZOOM,
    locationCameraZoom(CLOSE_UP_SCALE, context.presentation),
  );
  return {
    center: [position.longitude, position.latitude],
    zoom,
    bearing: 0,
    pitch: locationCameraPitch(zoom, context.dimension),
  };
}

/**
 * Where the camera goes when an identity takes the wheel.
 *
 * It comes in far enough to see the body that just arrived, and no further: a
 * camera already closer than that is where a person put it, so it is left
 * alone rather than pulled back to a policy's idea of the right distance.
 */
export function bodyVisibleCamera(
  position: ObservedGeolocation,
  current: MapCamera,
  context: LocationCameraContext,
): MapCamera {
  // A narrow viewport is normally given a little more ground, but here that
  // offset would put the camera under the zoom a body is drawn from — and a
  // handover nobody can see is not a handover. The body's own scale is the
  // floor.
  const minimum = Math.max(
    MAP_BODY_HANDOVER_ZOOM,
    locationCameraZoom(BODY_VISIBLE_SCALE, context.presentation),
  );
  const raised = current.zoom < minimum;
  const zoom = raised ? minimum : current.zoom;

  return {
    center: [position.longitude, position.latitude],
    zoom,
    bearing: current.bearing,
    pitch:
      context.dimension === "flat"
        ? 0
        : raised
          ? locationCameraPitch(zoom, "volumetric")
          : current.pitch,
  };
}

export function cameraMotion(reducedMotion: boolean): MapCameraMotion {
  return reducedMotion ? "immediate" : "eased";
}

/** Screen distance from the viewport centre that still reads as "here". */
const CENTERED_TOLERANCE_PIXELS = 48;

const EARTH_RADIUS_METERS = 6_371_008.8;

export function distanceMeters(
  from: readonly [longitude: number, latitude: number],
  to: readonly [longitude: number, latitude: number],
): number {
  const toRadians = (degrees: number): number => (degrees * Math.PI) / 180;
  const latitudeSpan = toRadians(to[1] - from[1]);
  const longitudeSpan = toRadians(to[0] - from[0]);
  const a =
    Math.sin(latitudeSpan / 2) ** 2 +
    Math.cos(toRadians(from[1])) *
      Math.cos(toRadians(to[1])) *
      Math.sin(longitudeSpan / 2) ** 2;
  return 2 * EARTH_RADIUS_METERS * Math.asin(Math.min(1, Math.sqrt(a)));
}

/**
 * Whether the camera still frames the observation. This is what separates
 * "centred" from "displaced" on the location control, and it is presentation
 * state only: panning away changes the camera, never the observation.
 */
export function cameraFramesPosition(
  camera: MapCamera,
  position: Pick<ObservedGeolocation, "longitude" | "latitude">,
): boolean {
  const tolerance =
    CENTERED_TOLERANCE_PIXELS *
    mapMetersPerPixel(position.latitude, camera.zoom);
  return (
    distanceMeters(camera.center, [position.longitude, position.latitude]) <=
    tolerance
  );
}

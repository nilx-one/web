// © 2026 aiaiaiai · aiaiaiai.org
// SPDX-License-Identifier: MPL-2.0

import {
  MAP_BODY_HANDOVER_ZOOM,
  MAP_SCALE_ZOOM,
  type MapCamera,
} from "@nilx-one/map-contract";
import { describe, expect, it } from "vitest";

import { observation } from "../../../../../tests/support/doubles";
import {
  DECLARED_OPENING_ZOOM,
  FIRST_FIX_ZOOM,
  bodyVisibleCamera,
  cameraFramesPosition,
  cameraMotion,
  firstFixCamera,
  locationCameraPadding,
  locationCameraPitch,
  locationCameraZoom,
  recenterCamera,
} from "./location-camera-policy";

const SAFE_AREA = { top: 0, right: 0, bottom: 0, left: 0 };

const VOLUMETRIC = {
  presentation: "regular" as const,
  dimension: "volumetric" as const,
  safeArea: SAFE_AREA,
};

describe("first fix camera policy", () => {
  it("lands at local-cell scale rather than neighbourhood scale", () => {
    const camera = firstFixCamera(observation(), VOLUMETRIC);

    expect(FIRST_FIX_ZOOM).toBe(18.5);
    expect(camera.center).toEqual([30.5234, 50.4501]);
    expect(camera.zoom).toBe(FIRST_FIX_ZOOM);
    expect(camera.zoom).toBeGreaterThan(MAP_SCALE_ZOOM.building);
  });

  it("frames a manually declared location close enough to read the body", () => {
    const manual = {
      ...observation(),
      declared: true as const,
      accuracyMeters: 0,
    };
    const camera = firstFixCamera(manual, VOLUMETRIC);

    expect(camera.center).toEqual([manual.longitude, manual.latitude]);
    expect(camera.zoom).toBe(DECLARED_OPENING_ZOOM);
    expect(camera.zoom).toBeGreaterThan(MAP_BODY_HANDOVER_ZOOM);
  });

  it("widens imprecise GPS framing without changing its geographic target", () => {
    const coarse = { ...observation(), accuracyMeters: 525 };
    const camera = firstFixCamera(coarse, VOLUMETRIC);

    expect(camera.center).toEqual([coarse.longitude, coarse.latitude]);
    expect(camera.zoom).toBeGreaterThan(MAP_SCALE_ZOOM.neighborhood);
    expect(camera.zoom).toBeLessThan(MAP_SCALE_ZOOM.building);
    expect(
      firstFixCamera({ ...coarse, accuracyMeters: 50 }, VOLUMETRIC).zoom,
    ).toBe(FIRST_FIX_ZOOM);
  });

  it("bounds the camera for missing or extremely inaccurate GPS readings", () => {
    for (const accuracyMeters of [Number.NaN, Number.POSITIVE_INFINITY, 1e9]) {
      const camera = firstFixCamera(
        { ...observation(), accuracyMeters },
        VOLUMETRIC,
      );
      expect(camera.zoom).toBe(MAP_SCALE_ZOOM.neighborhood);
      expect(Number.isFinite(camera.zoom)).toBe(true);
    }
  });

  it("opens wider on a narrow viewport so the same context fits", () => {
    const compact = locationCameraZoom("neighborhood", "compact");
    const wide = locationCameraZoom("neighborhood", "wide");

    expect(compact).toBeLessThan(MAP_SCALE_ZOOM.neighborhood);
    expect(wide).toBeGreaterThan(MAP_SCALE_ZOOM.neighborhood);
  });
});

describe("zoom progression", () => {
  it("raises pitch continuously from city to building scale", () => {
    const city = locationCameraPitch(MAP_SCALE_ZOOM.city, "volumetric");
    const street = locationCameraPitch(MAP_SCALE_ZOOM.street, "volumetric");
    const building = locationCameraPitch(MAP_SCALE_ZOOM.building, "volumetric");

    expect(city).toBe(0);
    expect(street).toBeGreaterThan(city);
    expect(building).toBeGreaterThan(street);
  });

  it("never overrides an explicit 2D presentation", () => {
    expect(locationCameraPitch(MAP_SCALE_ZOOM.building, "flat")).toBe(0);
    expect(
      firstFixCamera(observation(), { ...VOLUMETRIC, dimension: "flat" }).pitch,
    ).toBe(0);
  });
});

describe("recenter policy", () => {
  const current: MapCamera = {
    center: [24.03, 49.84],
    zoom: MAP_SCALE_ZOOM.building,
    bearing: 18,
    pitch: 44,
  };

  it("keeps the camera the person built and only moves it onto the observation", () => {
    const camera = recenterCamera(observation(), current, VOLUMETRIC);

    expect(camera.center).toEqual([30.5234, 50.4501]);
    expect(camera.zoom).toBe(MAP_SCALE_ZOOM.building);
    expect(camera.bearing).toBe(18);
    expect(camera.pitch).toBe(44);
  });

  it("raises a camera too far out to carry local context", () => {
    const camera = recenterCamera(
      observation(),
      { ...current, zoom: 4, pitch: 0 },
      VOLUMETRIC,
    );

    expect(camera.zoom).toBe(MAP_SCALE_ZOOM.neighborhood);
  });

  it("flattens the camera in explicit 2D", () => {
    const camera = recenterCamera(observation(), current, {
      ...VOLUMETRIC,
      dimension: "flat",
    });

    expect(camera.pitch).toBe(0);
  });
});

describe("taking the wheel", () => {
  const current: MapCamera = {
    center: [24.03, 49.84],
    zoom: MAP_SCALE_ZOOM.city,
    bearing: 18,
    pitch: 0,
  };

  it("comes in far enough to see the body that just arrived", () => {
    const camera = bodyVisibleCamera(observation(), current, VOLUMETRIC);

    expect(camera.center).toEqual([30.5234, 50.4501]);
    expect(camera.zoom).toBe(MAP_BODY_HANDOVER_ZOOM);
    expect(camera.bearing).toBe(18);
    expect(camera.pitch).toBeGreaterThan(0);
  });

  it("clears the body's own scale on a narrow viewport too", () => {
    // The compact offset would otherwise land under the zoom a body is drawn
    // from, and a handover nobody can see is not a handover.
    const camera = bodyVisibleCamera(observation(), current, {
      ...VOLUMETRIC,
      presentation: "compact",
    });

    expect(camera.zoom).toBeGreaterThanOrEqual(MAP_BODY_HANDOVER_ZOOM);
  });

  it("leaves a camera that is already closer where the person put it", () => {
    const camera = bodyVisibleCamera(
      observation(),
      { ...current, zoom: MAP_BODY_HANDOVER_ZOOM + 1, pitch: 44 },
      VOLUMETRIC,
    );

    expect(camera.zoom).toBe(MAP_BODY_HANDOVER_ZOOM + 1);
    expect(camera.pitch).toBe(44);
  });

  it("flattens the camera in explicit 2D", () => {
    expect(
      bodyVisibleCamera(observation(), current, {
        ...VOLUMETRIC,
        dimension: "flat",
      }).pitch,
    ).toBe(0);
  });
});

describe("responsive camera padding", () => {
  it("clears the Dock and safe-area chrome", () => {
    const padding = locationCameraPadding({
      ...VOLUMETRIC,
      safeArea: { top: 44, right: 0, bottom: 34, left: 0 },
    });

    expect(padding.top).toBeGreaterThan(44);
    expect(padding.bottom).toBeGreaterThan(34);
    expect(padding.left).toBeGreaterThan(0);
  });

  it("clears the Dock below a phone's world and left of a desk's", () => {
    const compact = locationCameraPadding({
      ...VOLUMETRIC,
      presentation: "compact",
      safeArea: SAFE_AREA,
    });
    const wide = locationCameraPadding({
      ...VOLUMETRIC,
      presentation: "wide",
      safeArea: SAFE_AREA,
    });

    expect(compact.bottom).toBeGreaterThan(wide.bottom);
    expect(wide.left).toBeGreaterThan(compact.left);
  });

  it("takes the Dock as it is laid out over the resting guess", () => {
    const folded = locationCameraPadding({
      ...VOLUMETRIC,
      presentation: "compact",
      safeArea: { top: 0, right: 0, bottom: 34, left: 0 },
      chrome: { bottom: 96, left: 0 },
    });

    // A measured edge already stands clear of the safe area, so the inset is
    // not counted twice, and an edge nothing covers keeps its gutter.
    expect(folded.bottom).toBe(96);
    expect(folded.left).toBe(folded.right);
  });

  it("never gives up the safe area to a Dock that is not there", () => {
    const bare = locationCameraPadding({
      ...VOLUMETRIC,
      presentation: "wide",
      safeArea: { top: 0, right: 0, bottom: 34, left: 0 },
      chrome: { bottom: 0, left: 0 },
    });

    expect(bare.bottom).toBeGreaterThan(34);
  });
});

describe("motion and framing", () => {
  it("falls back to a non-animated camera update under reduced motion", () => {
    expect(cameraMotion(true)).toBe("immediate");
    expect(cameraMotion(false)).toBe("eased");
  });

  it("separates a camera that frames the observation from one that does not", () => {
    const position = observation();
    const centered: MapCamera = {
      center: [position.longitude, position.latitude],
      zoom: MAP_SCALE_ZOOM.neighborhood,
      bearing: 0,
      pitch: 0,
    };

    expect(cameraFramesPosition(centered, position)).toBe(true);
    expect(
      cameraFramesPosition({ ...centered, center: [30.6, 50.5] }, position),
    ).toBe(false);
  });

  it("scales the framing tolerance with zoom", () => {
    const position = observation();
    const nudged: [number, number] = [
      position.longitude + 0.002,
      position.latitude,
    ];

    expect(
      cameraFramesPosition(
        { center: nudged, zoom: MAP_SCALE_ZOOM.city, bearing: 0, pitch: 0 },
        position,
      ),
    ).toBe(true);
    expect(
      cameraFramesPosition(
        { center: nudged, zoom: MAP_SCALE_ZOOM.building, bearing: 0, pitch: 0 },
        position,
      ),
    ).toBe(false);
  });
});

// © 2026 aiaiaiai · aiaiaiai.org
// SPDX-License-Identifier: MPL-2.0

import type { AvatarHandle, MapBounds } from "@nilx-one/map-contract";
import type { Map as LibreMap, GeoJSONSource } from "maplibre-gl";
import { createLocalFrame, type LocalPoint } from "./local-frame";
import { createRibbons, ribbonPreset as preset } from "./ribbons";
import { facadeCurve } from "./ribbon-facade";
import type { AreaPolygon } from "./vegetation-placement";

const id = "nilx-movement-ribbons";
export function createRibbonLayer(
  map: LibreMap,
  buildings: (bounds: MapBounds) => AreaPolygon[],
) {
  const trails = createRibbons();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let disabled = false;
  const caches = new Map<
    string,
    { until: number; center: LocalPoint; rings: AreaPolygon[] }
  >();
  function nearby(key: string, center: LocalPoint, now: number) {
    let cache = caches.get(key);
    const frame = createLocalFrame(...center);
    if (
      !cache ||
      now >= cache.until ||
      Math.hypot(...frame.toLocal(cache.center)) > 15
    ) {
      const [west, south] = frame.toLngLat([-50, -50]);
      const [east, north] = frame.toLngLat([50, 50]);
      cache = {
        until: now + 900,
        center,
        rings: buildings({ west, east, south, north }),
      };
      caches.set(key, cache);
    }
    return cache.rings.flatMap((p) => (p[0] ? [p[0].map(frame.toLocal)] : []));
  }
  /** Takes the drawing down and keeps what is known about movement. */
  function drop() {
    clearTimeout(timer);
    timer = undefined;
    caches.clear();
    try {
      if (map.getLayer(id)) map.removeLayer(id);
      if (map.getSource(id)) map.removeSource(id);
    } catch {
      disabled = true;
    }
  }
  function clear() {
    trails.clear();
    drop();
  }
  function draw() {
    clearTimeout(timer);
    timer = undefined;
    if (document.hidden || disabled) {
      clear();
      return;
    }
    const now = performance.now();
    const current = trails.current(now);
    if (!current.size) {
      drop();
      return;
    }
    try {
      for (const key of caches.keys())
        if (![...current.values()].some((t) => t.id === key))
          caches.delete(key);
      const features = [];
      for (const [seat, { samples, id: key }] of current) {
        const head = samples.at(-1);
        if (!head || samples.length < 2) continue;
        const frame = createLocalFrame(...head.point);
        const path = samples.map((s) => frame.toLocal(s.point));
        const curve = facadeCurve(path, nearby(key, head.point, now));
        for (let i = 1; i < curve.length; i++) {
          const sample = samples[samples.length - curve.length + i - 1]!;
          const strength =
            ((1 - (now - sample.time) / preset.lifetimeMs) * i) /
            (curve.length - 1);
          features.push({
            type: "Feature" as const,
            properties: {
              color: preset[seat],
              opacity: preset.opacity * strength,
              width: preset.width * Math.sqrt(strength),
            },
            geometry: {
              type: "LineString" as const,
              coordinates: [
                frame.toLngLat(curve[i - 1]!),
                frame.toLngLat(curve[i]!),
              ],
            },
          });
        }
      }
      const data = { type: "FeatureCollection" as const, features };
      const src = map.getSource(id) as GeoJSONSource | undefined;
      if (src) src.setData(data);
      else if (features.length) {
        const before = map
          .getStyle()
          .layers.find(
            (l) =>
              l.type === "symbol" ||
              l.id === "buildings-flat" ||
              l.id === "buildings",
          )?.id;
        map.addSource(id, { type: "geojson", data, tolerance: 0 });
        map.addLayer(
          {
            id,
            type: "line",
            source: id,
            layout: { "line-cap": "round", "line-join": "round" },
            paint: {
              "line-color": ["get", "color"],
              "line-opacity": ["get", "opacity"],
              "line-width": ["get", "width"],
            },
          },
          before,
        );
      }
      timer = setTimeout(
        draw,
        features.length
          ? 80
          : Math.max(
              1,
              Math.min(
                ...[...current.values()].map(
                  (t) => t.samples[0]!.time + preset.lifetimeMs - now,
                ),
              ),
            ),
      );
    } catch {
      disabled = true;
      clear();
    }
  }
  document.addEventListener("visibilitychange", clear);
  return {
    observe(h: AvatarHandle) {
      if (disabled || document.hidden) return;
      const seat = h.footprints?.seat;
      if (
        !seat ||
        !h.visible ||
        h.reducedMotion ||
        !h.ribbonSource ||
        !h.subscriptionSubject
      ) {
        const drawn = [...trails.current(performance.now()).values()].some(
          (t) => t.id === h.id,
        );
        trails.remove(h.id);
        if (drawn) draw();
        return;
      }
      const now = performance.now();
      const old = trails.current(now).get(seat);
      const count = old?.samples.length;
      trails.sample(
        seat,
        h.id,
        h.subscriptionSubject,
        h.ribbonSource,
        h.lngLat,
        now,
      );
      if (old && old !== trails.current(now).get(seat)) {
        caches.delete(old.id);
        draw();
      } else if (
        timer === undefined ||
        (count === 1 && old?.samples.length === 2)
      ) {
        clearTimeout(timer);
        timer = setTimeout(draw, 80);
      }
    },
    remove(key: string) {
      trails.remove(key);
      if (timer !== undefined) draw();
    },
    dispose() {
      document.removeEventListener("visibilitychange", clear);
      clear();
    },
  };
}

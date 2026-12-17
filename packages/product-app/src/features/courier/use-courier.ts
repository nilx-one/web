// © 2026 aiaiaiai · aiaiaiai.org
// SPDX-License-Identifier: MPL-2.0
import { useCallback, useEffect, useRef, useState } from "react";
import type {
  BusinessPoint,
  CoreRuntimePort,
  CourierDirectoryPort,
  CourierPlan,
  XpingEngineAccessPort,
} from "@nilx-one/application";
import { CourierCapabilityUnavailable } from "@nilx-one/application";
import type { MapPointSelection, MapRenderer } from "@nilx-one/map-contract";
import type { HostPort, SoundCue } from "@nilx-one/host-contract";
import { courierCoordinate, courierPoint } from "./courier-map";
import { FLYOVER_DRONE_ID, useFlyover } from "../flyover/use-flyover";
import { createXpingForcing, type XpingForcing } from "../xping/xping-forcing";
import { prefersReducedMotion } from "../../shell/motion";

export function useCourier(input: {
  renderer: MapRenderer;
  origin: MapPointSelection | undefined;
  core: Pick<CoreRuntimePort, "courierDestination"> | undefined;
  directory: CourierDirectoryPort | undefined;
  suspended: boolean;
  dockOnArrival?: boolean;
  cue?: ((moment: SoundCue) => void) | undefined;
  feedback?: Pick<HostPort, "impact"> | undefined;
  /** xPing's engine; absent, a flight cannot be forced. */
  engine?: XpingEngineAccessPort | undefined;
}) {
  const [offer, setOffer] = useState<"exclusive" | "special">();
  const [plan, setPlan] = useState<CourierPlan>();
  const [arrival, setArrival] = useState<CourierPlan>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  /** Why the offer cannot be taken: the engine is broken. */
  const [blocked, setBlocked] = useState<"broken">();
  const [forcing, setForcing] = useState<XpingForcing>();
  /** When forcing on empty broke the engine and called the flight off. */
  const [brokenAt, setBrokenAt] = useState<number>();
  const flyover = useFlyover(input.renderer, !input.suspended, {
    playCue: input.cue,
    impact: input.feedback?.impact,
  });
  const { following, setFollowing, expand, active, start, leave } = flyover;
  const leaveRef = useRef(leave);
  useEffect(() => {
    leaveRef.current = leave;
  }, [leave]);
  // A flight's forcing tells the service what is left when it ends.
  useEffect(() => {
    if (!active) forcing?.close();
  }, [active, forcing]);
  const homeGeneration = useRef(0);
  const generation = useRef(0),
    requesting = useRef(false);
  const latest = useRef(input);
  useEffect(() => {
    latest.current = input;
  });
  useEffect(
    () => () => {
      generation.current++;
      homeGeneration.current++;
    },
    [],
  );
  const close = useCallback(() => {
    generation.current++;
    requesting.current = false;
    setBusy(false);
    setOffer(undefined);
  }, []);
  const open = useCallback((tier: "exclusive" | "special") => {
    setError(false);
    setOffer(tier);
  }, []);
  const accept = useCallback(
    async (intent?: "special" | "exclusive") => {
      if (requesting.current || (intent ?? offer) === undefined) return;
      const { core, directory, origin, engine } = latest.current;
      if (active) {
        close();
        return;
      }
      if (
        !directory ||
        !origin ||
        (!core?.courierDestination && !directory.previewDestination)
      ) {
        setError(true);
        return;
      }
      const ticket = ++generation.current;
      requesting.current = true;
      setBusy(true);
      setError(false);
      setBlocked(undefined);
      try {
        // A broken engine keeps xPing in its dock until it mends or is repaired.
        const read = await engine?.readXpingEngine();
        if (ticket !== generation.current) return;
        if (read?.kind === "read" && read.view.broken) {
          setBlocked("broken");
          setError(true);
          return;
        }
        const projection = await directory.points();
        if (ticket !== generation.current) return;
        const from = courierCoordinate(origin);
        let destination: BusinessPoint;
        try {
          if (!core?.courierDestination)
            throw new CourierCapabilityUnavailable();
          destination = await core.courierDestination(from, projection);
        } catch (failure) {
          if (
            !(failure instanceof CourierCapabilityUnavailable) ||
            !directory.previewDestination
          )
            throw failure;
          destination = directory.previewDestination(from, projection);
        }
        if (ticket !== generation.current) return;
        const next: CourierPlan = {
          origin: from,
          destination,
          started_at_ms: String(Date.now()),
        };
        const flightForcing =
          engine !== undefined && read?.kind === "read"
            ? createXpingForcing(engine, read, () => {
                setBrokenAt(Date.now());
                leaveRef.current();
              })
            : undefined;
        setArrival(undefined);
        setPlan(next);
        setOffer(undefined);
        setBrokenAt(undefined);
        setForcing(flightForcing);
        start({
          from: origin,
          to: courierPoint(next.destination.coordinate),
          // useFlyover only docks a flight that was neither left nor unmounted;
          // an offer closed mid-flight must not strand the parked xPing.
          ...(latest.current.dockOnArrival
            ? {
                onDock: () => {
                  flightForcing?.close();
                  setArrival(next);
                },
              }
            : {}),
          ...(flightForcing === undefined ? {} : { forcing: flightForcing }),
        });
      } catch {
        if (ticket === generation.current) setError(true);
      } finally {
        if (ticket === generation.current) {
          requesting.current = false;
          setBusy(false);
        }
      }
    },
    [active, start, close, offer],
  );
  // Back from Market, xPing flies home from the station it was parked at.
  const returnHome = useCallback(
    (
      trip: CourierPlan,
      delivery?: { avaia: MapPointSelection; arrived: () => void },
    ) => {
      if (delivery)
        latest.current.renderer.setCamera(
          {
            ...latest.current.renderer.getCamera(),
            center: [delivery.avaia.longitude, delivery.avaia.latitude],
          },
          { motion: "immediate" },
        );
      const ticket = ++homeGeneration.current;
      const engine = latest.current.engine;
      const depart = (ion = false) => {
        if (ticket !== homeGeneration.current) return;
        start({
          ...(ion ? { ion: true } : {}),
          from:
            delivery?.avaia ??
            latest.current.origin ??
            courierPoint(trip.origin),
          to: courierPoint(trip.destination.coordinate),
          homeward: true,
          ...(delivery ? { onDelivered: delivery.arrived } : {}),
        });
      };
      if (!engine) return depart();
      // A failed skin lookup must never strand a delivery.
      let timeout: ReturnType<typeof setTimeout>;
      void Promise.race([
        engine
          .readXpingEngine()
          .then((result) => result.kind === "read" && result.ion === true),
        new Promise<boolean>((resolve) => {
          timeout = setTimeout(() => resolve(false), 650);
        }),
      ])
        .then(depart, () => depart())
        .finally(() => clearTimeout(timeout));
    },
    [start],
  );
  // The offer is a decision, not a flight. Preserve the current world shot
  // until an explicit Accept starts useFlyover, which owns camera restoration.
  const { renderer, suspended } = input;
  // Only the flying xPing takes taps, and only while it flies: a hint or
  // offer drone parked on the Bond must leave Bond and Avaia their taps.
  useEffect(() => {
    if (!flyover.active) return;
    return renderer.systemDrone?.subscribeActivation?.(FLYOVER_DRONE_ID, () =>
      expand(),
    );
  }, [flyover.active, renderer, expand]);
  useEffect(() => {
    const drone = renderer.systemDrone;
    if (!drone || suspended || !offer || flyover.active) return;
    const id = "system:xPing:courier";
    let ion = false;
    void latest.current.engine
      ?.readXpingEngine()
      .then((result) => {
        ion = result.kind === "read" && result.ion === true;
      })
      .catch(() => undefined);
    let frame: number | undefined;
    const draw = () => {
      const now = Date.now();
      const point = latest.current.origin;
      if (point) {
        try {
          drone.upsert({
            id,
            ...(ion ? { kind: "xping-ion" as const } : {}),
            lngLat: [point.longitude, point.latitude],
            bearingDeg: 0,
            phase: (now % 2000) / 2000,
            reducedMotion: prefersReducedMotion(),
          });
        } catch {
          /* The text status and Follow button survive context loss. */
        }
      }
      frame = requestAnimationFrame(draw);
    };
    draw();
    return () => {
      if (frame !== undefined) cancelAnimationFrame(frame);
      try {
        drone.remove(id);
      } catch {
        /* detached renderer */
      }
    };
  }, [renderer, suspended, offer, flyover.active]);
  const closeMarket = useCallback(() => {
    setArrival(undefined);
    leave();
  }, [leave]);
  return {
    arrival: active ? arrival : undefined,
    closeMarket,
    offer,
    plan,
    busy,
    error,
    blocked,
    forcing: active ? forcing : undefined,
    brokenAt,
    following: flyover.active && following,
    flyover,
    open,
    close,
    accept,
    returnHome,
    setFollowing,
  };
}

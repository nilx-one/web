// © 2026 aiaiaiai · aiaiaiai.org
// SPDX-License-Identifier: MPL-2.0

import type {
  AvaiaDriveAnswer,
  AvaiaDriveCommand,
  AvaiaDriveInput,
} from "@nilx-one/application";
import {
  mapDistanceMeters,
  type MapBounds,
  type MapGroundTap,
  type MapLandmark,
  type MapPointSelection,
  type MapRenderer,
  type MapRoad,
} from "@nilx-one/map-contract";
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { startWalk, type AvaiaWalk } from "./avaia-walk";
import {
  FOND_AT,
  FONDNESS_HALF_LIFE_MS,
  forgetAffinityCache,
  writeAffinity,
  type FondPlace,
} from "./place-affinity";
import { forgetNotebookCache, updateNotebook } from "./landmark-notebook";
import {
  POINT_B_STAND_MS,
  useAvaiaWalk,
  type AvaiaWalkInput,
} from "./use-avaia-walk";
import { readWorldMemory } from "./world-memory";

const ORIGIN = { longitude: 30.5234, latitude: 50.4501 };
const M_LAT = 1 / 111_195;
const M_LON = M_LAT / Math.cos((ORIGIN.latitude * Math.PI) / 180);
const at = (x: number, y: number): MapPointSelection => ({
  longitude: ORIGIN.longitude + x * M_LON,
  latitude: ORIGIN.latitude + y * M_LAT,
});

/** A renderer with one long footway east of the origin, and taps on demand. */
function walkRenderer(extra: Partial<MapRenderer> = {}) {
  let listener: ((tap: MapGroundTap) => void) | undefined;
  const footway: MapRoad = {
    kind: "path",
    kindDetail: "footway",
    lines: [
      [0, 100, 200, 300, 400, 500, 600].map((x) => {
        const p = at(x, 0);
        return [p.longitude, p.latitude] as [number, number];
      }),
    ],
  };
  const renderer = {
    subscribeGroundTap: (next: (tap: MapGroundTap) => void) => {
      listener = next;
      return () => {
        listener = undefined;
      };
    },
    roadsWithin: () => [footway],
    obstaclesWithin: () => [],
    ...extra,
  } as unknown as MapRenderer;
  return {
    renderer,
    tap: (point: MapPointSelection) =>
      act(() => listener?.({ ...point, ground: "open" })),
  };
}

/**
 * A stand-in for Core's drive: it records every input and answers with what
 * `script` says. The drive's own decisions are Core's and tested there; this
 * is how the hook carries them out.
 */
function scriptedCore(
  script: (input: AvaiaDriveInput) => AvaiaDriveCommand[] = () => [],
) {
  const inputs: AvaiaDriveInput[] = [];
  let count = 0;
  const avaiaDriveStep = vi.fn(
    async (
      _state: string,
      input: AvaiaDriveInput,
    ): Promise<AvaiaDriveAnswer> => {
      inputs.push(input);
      count += 1;
      return { ok: true, state: `{"step":${count}}`, commands: script(input) };
    },
  );
  return { core: { avaiaDriveStep }, inputs };
}

const props = (
  renderer: MapRenderer,
  extra: Partial<AvaiaWalkInput> = {},
): AvaiaWalkInput => ({
  renderer,
  active: true,
  observed: { ...ORIGIN, accuracyMeters: 10 },
  model: undefined,
  locale: "en",
  avaiaAddress: "avaia:test",
  owner: "0x0sky",
  zoom: 17,
  reducedMotion: true,
  ...extra,
});

function render(renderer: MapRenderer, extra: Partial<AvaiaWalkInput> = {}) {
  return renderHook((input: AvaiaWalkInput) => useAvaiaWalk(input), {
    initialProps: props(renderer, extra),
  });
}

/**
 * Lets `ms` pass a second at a time, rendering in between, the way a page
 * does: a body that walks off and back within one long jump of the clock
 * would otherwise only render the jump's first step.
 */
const advance = async (ms: number) => {
  for (let left = ms; left > 0; left -= 1_000) {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(Math.min(1_000, left));
    });
  }
};

/** Lets queued drive steps settle without moving the clock. */
const settle = () =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });

const types = (inputs: readonly AvaiaDriveInput[]) =>
  inputs.map((input) => input.type);

beforeEach(() => {
  vi.useFakeTimers({
    toFake: [
      "setTimeout",
      "clearTimeout",
      "setInterval",
      "clearInterval",
      "Date",
      "performance",
    ],
  });
  vi.setSystemTime(new Date(2026, 9, 3, 13, 0, 0));
  window.localStorage.clear();
  forgetAffinityCache();
  forgetNotebookCache();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("admin travel on a device", () => {
  it("applies a new travel revision and independently keeps Avaia there", async () => {
    const { renderer } = walkRenderer();
    const paris = { longitude: 2.3522, latitude: 48.8566 };
    const berlin = { longitude: 13.405, latitude: 52.52 };
    const hook = render(renderer, {
      travelArrival: { coordinate: paris, revision: "1" },
    });
    await act(async () => {
      await Promise.resolve();
    });
    expect(hook.result.current.stance(performance.now())?.point).toEqual(paris);
    expect(readWorldMemory("0x0sky").travelRevision).toBe("1");

    hook.rerender(
      props(renderer, { travelArrival: { coordinate: berlin, revision: "2" } }),
    );
    await act(async () => {
      await Promise.resolve();
    });
    expect(hook.result.current.stance(performance.now())?.point).toEqual(
      berlin,
    );
    expect(readWorldMemory("0x0sky")).toMatchObject({
      avaia: { ...berlin, bearingDeg: 0 },
      travelRevision: "2",
    });
    hook.unmount();
  });
});

describe("an Avaia with no drive in Core", () => {
  it("walks where its owner taps, stands there, and does nothing of its own", async () => {
    const { renderer, tap } = walkRenderer();
    const { result } = render(renderer);
    const b = at(300, 0);

    tap(b);
    await settle();
    await advance(
      startWalk({ from: ORIGIN, to: b, nowMs: 0, zoom: 17 }).durationMs + 1,
    );
    await settle();
    const standing = result.current.stance(performance.now());
    expect(standing?.clipId).toBe("turn_in_place");
    expect(mapDistanceMeters(standing!.point, b)).toBeLessThan(1);

    await advance(POINT_B_STAND_MS + 60 * 60 * 1000);
    const after = result.current.stance(performance.now());
    expect(after?.clipId).toBeUndefined();
    expect(mapDistanceMeters(after!.point, b)).toBeLessThan(1);
  });
});

describe("an Avaia carrying out Core's drive", () => {
  it("settles the drive on taking the wheel, and hands a tap over as a point B", async () => {
    const { renderer, tap } = walkRenderer();
    const { core, inputs } = scriptedCore((input) =>
      input.type === "tap"
        ? [
            { do: "walk", to: input.to, purpose: "tap", grass: true },
            { do: "say", line: "walk" },
          ]
        : input.type === "arrived"
          ? [{ do: "look", ms: 20_000 }]
          : [],
    );
    const { result } = render(renderer, { core });
    await settle();
    expect(types(inputs)).toEqual(["stopped"]);

    tap(at(300, 0));
    await settle();
    expect(inputs[1]).toEqual({ type: "tap", to: "b:1" });
    await advance(
      startWalk({ from: ORIGIN, to: at(300, 0), nowMs: 0, zoom: 17 })
        .durationMs + 1,
    );
    expect(types(inputs)).toEqual(["stopped", "tap", "arrived"]);
    const standing = result.current.stance(performance.now());
    expect(standing?.clipId).toBe("turn_in_place");
    expect(mapDistanceMeters(standing!.point, at(300, 0))).toBeLessThan(1);
    // What Core answered is what this device keeps.
    expect(readWorldMemory("0x0sky").drive).toBe('{"step":3}');
  });

  it("ticks the drive when it asks to be woken, not before", async () => {
    const { renderer } = walkRenderer();
    const { core, inputs } = scriptedCore((input) =>
      input.type === "stopped"
        ? [{ do: "wake_at", ms: Date.now() + 30_000 }]
        : [],
    );
    render(renderer, { core });
    await advance(29_000);
    expect(types(inputs)).toEqual(["stopped"]);
    await advance(2_000);
    expect(types(inputs)).toEqual(["stopped", "tick"]);
  });

  it("tells the drive a walk had no way there", async () => {
    const { renderer, tap } = walkRenderer({
      roadsWithin: () => [],
      fog: {
        isActive: () => true,
        cellAt: (point: MapPointSelection) => ({
          id: point.longitude > at(150, 0).longitude ? "far" : "near",
          center: point,
          boundary: [],
        }),
        isRevealed: () => false,
        frontier: () => [],
        reveal: () => undefined,
        subscribe: () => () => undefined,
      },
    } as unknown as Partial<MapRenderer>);
    const { core, inputs } = scriptedCore((input) =>
      input.type === "tap"
        ? [{ do: "walk", to: input.to, purpose: "tap", grass: true }]
        : [],
    );
    render(renderer, { core, observed: undefined });
    // Somewhere the body stands, then a tap past the fog line.
    await settle();
    tap(at(300, 0));
    await advance(1);
    expect(inputs.at(-1)?.type).toBe("blocked");
  });

  it("answers a stroll with paths near where it settled", async () => {
    const { renderer } = walkRenderer();
    const { core, inputs } = scriptedCore((input) =>
      input.type === "stopped"
        ? [
            {
              do: "resolve",
              what: "stroll",
              min_m: 30,
              max_m: 120,
              leash_m: 200,
            },
          ]
        : [],
    );
    render(renderer, { core });
    await settle();
    const options = inputs.find((input) => input.type === "stroll_options");
    expect(options).toEqual({
      type: "stroll_options",
      to: [expect.any(String)],
    });
    // The only node 30-120 m along the footway from the origin is at 100 m.
    const ref = (options as { readonly to: readonly string[] }).to[0]!;
    const [lon] = ref.slice(2).split(",").map(Number);
    expect(Math.round((lon! - ORIGIN.longitude) / M_LON)).toBe(100);
  });

  it("counts a walk cut short as far as it went", async () => {
    const { renderer, tap } = walkRenderer();
    const walked: AvaiaWalk[] = [];
    const { core } = scriptedCore((input) =>
      input.type === "tap"
        ? [{ do: "walk", to: input.to, purpose: "tap", grass: true }]
        : [],
    );
    const onWalkCompleted = (walk: AvaiaWalk) => walked.push(walk);
    const { result } = render(renderer, {
      core,
      reducedMotion: false,
      onWalkCompleted,
    });
    await settle();
    // Under 400 m it is a walk, at 1.4 m/s.
    tap(at(380, 0));
    await advance(100_000);
    // Partway there, a new walk cuts it short: 100 s at 1.4 m/s is 140 m.
    tap(at(0, 0));
    await settle();
    expect(walked).toHaveLength(1);
    const meters = walked[0]!.along.at(-1)!;
    expect(meters).toBeGreaterThan(130);
    expect(meters).toBeLessThan(150);
    expect(result.current.stance(performance.now())?.clipId).toBe("walk");
  });

  it("reads an outing's area ahead and answers with its targets, wanders and home", async () => {
    const museum: MapLandmark = {
      id: "poi:1",
      ...at(550, 10),
      kind: "museum",
      name: "City museum",
      facts: {},
    };
    const preloadRoads = vi.fn(async () => undefined);
    const { renderer } = walkRenderer({
      preloadRoads,
      landmarksNear: (point: MapPointSelection, radius: number) =>
        mapDistanceMeters(point, museum) <= radius ? [museum] : [],
      areasNear: () => [],
    } as unknown as Partial<MapRenderer>);
    const { core, inputs } = scriptedCore((input) =>
      input.type === "stopped"
        ? [
            {
              do: "resolve",
              what: "outing",
              min_m: 0,
              max_m: 2_500,
              wander_m: [150, 400],
            },
          ]
        : [],
    );
    render(renderer, { core });
    await settle();
    await settle();
    expect(preloadRoads).toHaveBeenCalledTimes(1);
    const [area] = preloadRoads.mock.calls[0] as unknown as [MapBounds];
    expect(
      mapDistanceMeters(
        { longitude: area.west, latitude: ORIGIN.latitude },
        { longitude: area.east, latitude: ORIGIN.latitude },
      ),
    ).toBeGreaterThan(4_900);
    const options = inputs.find((input) => input.type === "outing_options");
    expect(options).toMatchObject({
      type: "outing_options",
      targets: [
        {
          ref: expect.stringMatching(/^t:/),
          kind: "museum",
          feeling: "new",
          stay_ms: expect.any(String),
          revisit_ms: String(7 * 24 * 60 * 60 * 1000),
        },
      ],
      home: { ref: "home", meters: 0 },
    });
    const { targets, wander } = options as {
      readonly targets: readonly { meters: number; appeal: number }[];
      readonly wander: readonly string[];
    };
    expect(targets[0]!.meters).toBeGreaterThan(500);
    expect(targets[0]!.appeal).toBeGreaterThan(0);
    expect(wander.length).toBeGreaterThan(0);
  });

  it("puts a choice to its model, and answers nothing when there is none or it is slow", async () => {
    const choose: AvaiaDriveCommand = {
      do: "choose",
      what: "outing",
      menu: [
        { index: 0, action: "stay" },
        { index: 1, action: "wander" },
      ],
      default: 1,
    };
    const run = async (
      chooser: AvaiaWalkInput["chooser"],
      wait = 0,
    ): Promise<AvaiaDriveInput | undefined> => {
      const { renderer } = walkRenderer();
      const { core, inputs } = scriptedCore((input) =>
        input.type === "stopped" ? [choose] : [],
      );
      const view = render(renderer, { core, chooser });
      await settle();
      await settle();
      await advance(wait);
      view.unmount();
      return inputs.find((input) => input.type === "chosen");
    };

    expect(await run(undefined)).toEqual({ type: "chosen", index: null });
    expect(await run(async () => 0)).toEqual({ type: "chosen", index: 0 });
    const asked = vi.fn(async (command: unknown) => {
      expect(command).toEqual(choose);
      return 1;
    });
    expect(await run(asked)).toEqual({ type: "chosen", index: 1 });
    expect(
      await run(() => new Promise<number>(() => undefined), 4_000),
    ).toEqual({ type: "chosen", index: null });
  });

  it("tells the drive what a walk passes, and steps aside to look when told", async () => {
    const statue: MapLandmark = {
      id: "poi:9",
      ...at(150, 12),
      kind: "statue",
      name: "Statue",
      facts: {},
    };
    const { renderer, tap } = walkRenderer({
      landmarksNear: (point: MapPointSelection, radius: number) =>
        mapDistanceMeters(point, statue) <= radius ? [statue] : [],
      areasNear: () => [],
    } as unknown as Partial<MapRenderer>);
    const lines: string[] = [];
    let detoured = false;
    const { core, inputs } = scriptedCore((input) => {
      if (input.type === "tap") {
        return [{ do: "walk", to: input.to, purpose: "tap", grass: true }];
      }
      if (input.type === "passing" && !detoured) {
        detoured = true;
        return [
          {
            do: "walk",
            to: input.things[0]!.ref,
            purpose: "detour",
            grass: false,
          },
        ];
      }
      return input.type === "arrived" ? [{ do: "glance", at: "lm:poi:9" }] : [];
    });
    const { result } = render(renderer, {
      core,
      reducedMotion: false,
      model: "adam-study",
      onLine: ({ kind }) => lines.push(kind),
    });
    await settle();
    tap(at(500, 0));
    // A second at a time until it has looked: then it is standing there.
    for (let s = 0; s < 120 && !lines.includes("landmark.glanced"); s++) {
      await advance(1_000);
    }

    const passing = inputs.find((input) => input.type === "passing");
    expect(passing).toEqual({
      type: "passing",
      things: [
        {
          ref: "lm:poi:9",
          kind: "statue",
          group: "landmark",
          off_route_m: 12,
          described: false,
        },
      ],
    });
    // It stood in front of the statue, not on it, and said what it saw.
    const standing = result.current.stance(performance.now());
    expect(standing?.clipId).toBe("turn_in_place");
    const fromStatue = mapDistanceMeters(standing!.point, statue);
    expect(fromStatue).toBeGreaterThan(2);
    expect(fromStatue).toBeLessThan(6);
    expect(lines).toContain("landmark.glanced");
    // What it described is kept, as seen and not as studied.
    expect(result.current.notebook.seen).toEqual([
      { landmark: statue, seenAt: expect.any(Number), by: "avaia:test" },
    ]);
    expect(result.current.notebook.studied).toEqual([]);
  });

  describe("describing what it stands in front of", () => {
    const statue: MapLandmark = {
      id: "poi:9",
      ...at(150, 12),
      kind: "statue",
      name: "Rodina",
      facts: { start_date: "1981", height: 62, inscription: "not a fact" },
    };

    async function describedWalk(extra: Partial<AvaiaWalkInput> = {}) {
      const { renderer, tap } = walkRenderer({
        landmarksNear: (point: MapPointSelection, radius: number) =>
          mapDistanceMeters(point, statue) <= radius ? [statue] : [],
        areasNear: () => [],
      } as unknown as Partial<MapRenderer>);
      let detoured = false;
      const { core, inputs } = scriptedCore((input) => {
        if (input.type === "tap") {
          return [{ do: "walk", to: input.to, purpose: "tap", grass: true }];
        }
        if (input.type === "passing" && !detoured) {
          detoured = true;
          return [
            {
              do: "walk",
              to: input.things[0]!.ref,
              purpose: "detour",
              grass: false,
            },
          ];
        }
        if (input.type === "arrived") {
          return [
            { do: "glance", at: "lm:poi:9" },
            { do: "describe", at: "lm:poi:9" },
          ];
        }
        if (input.type === "description_facts") {
          return [
            {
              do: "ai_describe",
              at: input.at,
              request_id: 1,
              request: input.request,
            },
          ];
        }
        if (input.type === "ai_described") {
          return [
            {
              do: "show",
              at: input.at,
              how: "speech",
              ms: 9_000,
              result: input.result,
            },
            { do: "keep", at: input.at, result: input.result },
          ];
        }
        return [];
      });
      const view = render(renderer, {
        core,
        reducedMotion: false,
        model: "adam-study",
        ...extra,
      });
      await settle();
      tap(at(500, 0));
      for (
        let s = 0;
        s < 120 && !inputs.some((input) => input.type === "ai_described");
        s++
      ) {
        await advance(1_000);
      }
      await settle();
      return { ...view, inputs };
    }

    it("tells the drive the notebook has no description, then shows and keeps the template", async () => {
      const { result, inputs } = await describedWalk();
      expect(inputs.find((input) => input.type === "passing")).toMatchObject({
        things: [{ ref: "lm:poi:9", described: false }],
      });
      expect(types(inputs)).toContain("description_facts");
      expect(
        inputs.find((input) => input.type === "description_facts"),
      ).toMatchObject({
        at: "lm:poi:9",
        request: {
          locale: "en",
          kind: "statue",
          name: "Rodina",
          facts: { start_date: "1981", height: "62" },
        },
      });
      expect(inputs).toContainEqual({
        type: "ai_described",
        at: "lm:poi:9",
        request_id: 1,
        result: {
          text: "Rodina — a statue. Since 1981. 62 m tall.",
          produced_by: "template",
          template_version: 1,
        },
      });
      const template = "Rodina — a statue. Since 1981. 62 m tall.";
      expect(result.current.speech).toMatchObject({
        text: template,
        ms: 9_000,
      });
      expect(result.current.notebook.descriptions).toEqual([
        {
          landmarkId: "poi:9",
          text: template,
          producedBy: "template",
          templateVersion: 1,
          describedAt: expect.any(Number),
        },
      ]);
    });

    it("keeps a model's retelling only when it says nothing new", async () => {
      const ask = vi.fn(
        async () => "Rodina, a 62 m statue standing since 1981.",
      );
      const { result } = await describedWalk({
        retell: { ask, modelId: "Qwen3-0.6B-q4f16_1-MLC" },
      });
      expect(ask).toHaveBeenCalledWith(
        expect.stringContaining("Retell the description"),
        "Rodina — a statue. Since 1981. 62 m tall.",
      );
      expect(result.current.notebook.descriptions[0]).toMatchObject({
        text: "Rodina, a 62 m statue standing since 1981.",
        producedBy: "Qwen3-0.6B-q4f16_1-MLC",
      });
    });

    it("says the template when the retelling invents", async () => {
      const { result } = await describedWalk({
        retell: {
          ask: async () => "Rodina was unveiled by Brezhnev in 1981.",
          modelId: "Qwen3-0.6B-q4f16_1-MLC",
        },
      });
      expect(result.current.notebook.descriptions[0]).toMatchObject({
        producedBy: "template",
      });
    });
  });

  it("marks a landmark its owner walked past as one to study", async () => {
    const statue: MapLandmark = {
      id: "poi:9",
      ...at(150, 12),
      kind: "statue",
      name: "Statue",
      facts: {},
    };
    updateNotebook("0x0sky", () => ({
      noticed: [{ landmark: statue, noticedAt: Date.now() }],
      studied: [],
      seen: [],
      descriptions: [],
    }));
    const { renderer, tap } = walkRenderer({
      landmarksNear: (point: MapPointSelection, radius: number) =>
        mapDistanceMeters(point, statue) <= radius ? [statue] : [],
      areasNear: () => [],
    } as unknown as Partial<MapRenderer>);
    const { core, inputs } = scriptedCore((input) =>
      input.type === "tap"
        ? [{ do: "walk", to: input.to, purpose: "tap", grass: true }]
        : [],
    );
    render(renderer, { core, reducedMotion: false });
    await settle();
    tap(at(500, 0));
    await advance(60_000);
    expect(inputs.find((input) => input.type === "passing")).toMatchObject({
      things: [{ ref: "lm:poi:9", studyable: true }],
    });
  });

  it("notices from a declared point only for an administrator, and pays nothing for it", async () => {
    const statue: MapLandmark = {
      id: "poi:9",
      ...at(20, 0),
      kind: "statue",
      name: "Statue",
      facts: {},
    };
    const { renderer } = walkRenderer({
      landmarksNear: (point: MapPointSelection, radius: number) =>
        mapDistanceMeters(point, statue) <= radius ? [statue] : [],
      areasNear: () => [],
    } as unknown as Partial<MapRenderer>);
    const awards: string[] = [];
    const declared = {
      ...ORIGIN,
      accuracyMeters: 10,
      declared: true as const,
    };
    const onAward = ({ kind }: { readonly kind: string }) =>
      void awards.push(kind);

    // An ordinary Bond standing at a declared point notices nothing.
    const ordinary = render(renderer, { observed: declared, onAward });
    await settle();
    expect(ordinary.result.current.notebook.noticed).toEqual([]);
    ordinary.unmount();

    // An administrator's declared point writes it down, unpaid.
    const admin = render(renderer, {
      observed: declared,
      declaredNotices: true,
      onAward,
    });
    await settle();
    expect(
      admin.result.current.notebook.noticed.map((entry) => entry.landmark.id),
    ).toEqual(["poi:9"]);
    expect(awards).toEqual([]);
    admin.unmount();

    // The device's own observation still pays, for what is new to it.
    forgetNotebookCache();
    updateNotebook("0x0sky", () => ({
      noticed: [],
      studied: [],
      seen: [],
      descriptions: [],
    }));
    render(renderer, { observed: { ...ORIGIN, accuracyMeters: 10 }, onAward });
    await settle();
    expect(awards).toEqual(["landmark_noticed"]);
  });

  it("says a line about a place only when it knows the place", async () => {
    const { renderer } = walkRenderer();
    const lines: string[] = [];
    const { core } = scriptedCore((input) =>
      input.type === "stopped"
        ? [
            { do: "say", line: "landmark.spotted", about: "lm:gone" },
            { do: "say", line: "stroll" },
          ]
        : [],
    );
    render(renderer, {
      core,
      model: "kai-study",
      onLine: ({ kind }) => lines.push(kind),
    });
    await settle();
    expect(lines).toEqual(["stroll"]);
  });

  it("passes on what its needs ask, with home", async () => {
    const { renderer } = walkRenderer();
    const { core, inputs } = scriptedCore();
    render(renderer, {
      core,
      life: { intent: "return_home", energy: 2_500.4, home: at(-800, 0) },
    });
    await settle();
    expect(inputs).toContainEqual({
      type: "life",
      intent: "return_home",
      energy: "2500",
      home: "home",
    });
  });

  it("keeps the drive as it was when Core refuses a step", async () => {
    const { renderer } = walkRenderer();
    const avaiaDriveStep = vi.fn(async (): Promise<AvaiaDriveAnswer> => ({
      ok: false,
      error: "invalid",
    }));
    window.localStorage.setItem(
      "nilx-one.world-memory.v1.0x0sky",
      JSON.stringify({ drive: '{"kept":true}' }),
    );
    render(renderer, { core: { avaiaDriveStep } });
    await settle();
    expect(avaiaDriveStep).toHaveBeenCalledWith(
      '{"kept":true}',
      { type: "stopped" },
      expect.any(Number),
      13,
    );
    expect(readWorldMemory("0x0sky").drive).toBe('{"kept":true}');
  });

  it("stops the drive while someone else is at the wheel", async () => {
    const { renderer } = walkRenderer();
    const { core, inputs } = scriptedCore((input) =>
      input.type === "stopped"
        ? [{ do: "wake_at", ms: Date.now() + 5_000 }]
        : [],
    );
    const { rerender } = render(renderer, { core });
    await settle();
    rerender(props(renderer, { core, active: false }));
    await advance(10_000);
    expect(types(inputs)).toEqual(["stopped"]);
  });
});

describe("the favourites on the Avaia's screen", () => {
  const DAY = 24 * 60 * 60 * 1000;
  const HOUR = 60 * 60 * 1000;
  const fond = (id: string, fields: Partial<FondPlace>): FondPlace => ({
    id,
    kind: "monument",
    longitude: ORIGIN.longitude,
    latitude: ORIGIN.latitude,
    fondness: 0.5,
    visits: 2,
    firstAt: Date.now() - 50 * DAY,
    lastAt: Date.now(),
    ...fields,
  });
  const keep = (...places: FondPlace[]) =>
    writeAffinity("0x0sky", { by: "avaia:test", places, taste: {} });

  it("reads them at the time the world opens, however long ago the visits were", () => {
    keep(
      fond("faded", { lastAt: Date.now() - 40 * DAY }),
      fond("loved", {
        fondness: 0.7,
        visits: 4,
        lastAt: Date.now() - 40 * DAY,
        lovedAt: Date.now() - 41 * DAY,
      }),
    );
    const { result } = render(walkRenderer().renderer);
    expect(result.current.favourites.map((place) => place.id)).toEqual([
      "loved",
    ]);
  });

  it("lets a favourite fade out while the page stays open", async () => {
    keep(
      fond("fading", {
        fondness: FOND_AT * 2 ** (HOUR / FONDNESS_HALF_LIFE_MS),
      }),
    );
    const { result } = render(walkRenderer().renderer);
    expect(result.current.favourites.map((place) => place.id)).toEqual([
      "fading",
    ]);

    await advance(HOUR + 1_000);
    expect(result.current.favourites).toEqual([]);
  });
});

describe("stopping for a wheel handover", () => {
  it("gives an ambient Avaia its own anchor at the first switch", () => {
    const { renderer } = walkRenderer();
    const { result, rerender } = render(renderer);
    expect(result.current.stance(performance.now())).toBeUndefined();
    let frozen: MapPointSelection | undefined;
    act(() => {
      frozen = result.current.stop();
    });
    expect(frozen).toEqual(ORIGIN);
    rerender(
      props(renderer, {
        active: false,
        observed: { ...at(300, 0), accuracyMeters: 10 },
      }),
    );
    expect(result.current.stance(performance.now())?.point).toEqual(ORIGIN);
    expect(readWorldMemory("0x0sky").avaia).toMatchObject(ORIGIN);
    rerender(
      props(renderer, {
        active: true,
        observed: { ...at(300, 0), accuracyMeters: 10 },
      }),
    );
    expect(result.current.stance(performance.now())?.point).toEqual(ORIGIN);
  });

  it("freezes a walk at its actual position and reports only the walked part", async () => {
    const { renderer, tap } = walkRenderer();
    const completed = vi.fn();
    const { result, rerender } = render(renderer, {
      reducedMotion: false,
      onWalkCompleted: completed,
    });
    tap(at(100, 0));
    await advance(1_000);
    const point = result.current.stance(globalThis.performance.now())!.point;
    expect(mapDistanceMeters(ORIGIN, point)).toBeGreaterThan(0);
    expect(mapDistanceMeters(point, at(100, 0))).toBeGreaterThan(0);
    act(() => result.current.stop());
    rerender(
      props(renderer, {
        active: false,
        reducedMotion: false,
        onWalkCompleted: completed,
      }),
    );
    await advance(60_000);
    expect(result.current.stance(globalThis.performance.now())?.point).toEqual(
      point,
    );
    expect(completed).toHaveBeenCalledTimes(1);
    expect(completed.mock.calls[0]?.[0].to).toEqual(point);
    expect(readWorldMemory("0x0sky").avaia).toMatchObject(point);
    rerender(
      props(renderer, {
        active: true,
        observed: { ...at(300, 0), accuracyMeters: 10 },
      }),
    );
    expect(result.current.stance(globalThis.performance.now())?.point).toEqual(
      point,
    );
  });
});

describe("route continuity across accessibility and lifecycle", () => {
  it.each([false, true])(
    "keeps route speed with reduced motion %s",
    async (reducedMotion) => {
      const { renderer, tap } = walkRenderer();
      const completed = vi.fn();
      const hook = render(renderer, {
        reducedMotion,
        onWalkCompleted: completed,
      });
      tap(at(100, 0));
      await advance(1_000);
      expect(
        mapDistanceMeters(
          ORIGIN,
          hook.result.current.stance(performance.now())!.point,
        ),
      ).toBeCloseTo(1.4, 1);
      expect(completed).not.toHaveBeenCalled();
      expect(
        mapDistanceMeters(readWorldMemory("0x0sky").avaia!, at(100, 0)),
      ).toBeGreaterThan(90);
      hook.unmount();
    },
  );

  it.each([0.1, 0.5, 0.99])(
    "reloads from reached progress at %s of a route",
    async (progress) => {
      const { renderer, tap } = walkRenderer();
      const completed = vi.fn();
      const hook = render(renderer, { onWalkCompleted: completed });
      const to = at(100, 0);
      const duration = startWalk({
        from: ORIGIN,
        to,
        nowMs: 0,
        zoom: 17,
      }).durationMs;
      tap(to);
      await advance(duration * progress);
      const reached = hook.result.current.stance(performance.now())!.point;
      hook.unmount();
      expect(readWorldMemory("0x0sky").avaia).toMatchObject(reached);
      await advance(duration * 2);
      const reopened = render(renderer);
      expect(reopened.result.current.stance(performance.now())?.point).toEqual(
        reached,
      );
      expect(completed).not.toHaveBeenCalled();
      reopened.unmount();
    },
  );

  it("stops on background and does not arrive after a long resume", async () => {
    const { renderer, tap } = walkRenderer();
    const { core, inputs } = scriptedCore((input) =>
      input.type === "tap"
        ? [{ do: "walk", to: input.to, purpose: "tap", grass: true }]
        : [],
    );
    const completed = vi.fn();
    const hook = render(renderer, { core, onWalkCompleted: completed });
    await settle();
    tap(at(100, 0));
    await advance(10_000);
    const reached = hook.result.current.stance(performance.now())!.point;
    const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    act(() => document.dispatchEvent(new Event("visibilitychange")));
    expect(readWorldMemory("0x0sky").avaia).toMatchObject(reached);
    await advance(120_000);
    hidden.mockReturnValue(false);
    act(() => document.dispatchEvent(new Event("visibilitychange")));
    await settle();
    expect(hook.result.current.stance(performance.now())?.point).toEqual(
      reached,
    );
    expect(types(inputs)).not.toContain("arrived");
    expect(completed).toHaveBeenCalledTimes(1);
    expect(completed.mock.calls[0]![0].to).toEqual(reached);
    hook.unmount();
    hidden.mockRestore();
  });
});

it("invalidates a pending drive answer when the page is hidden", async () => {
  const { renderer, tap } = walkRenderer();
  let resolve: ((answer: AvaiaDriveAnswer) => void) | undefined;
  const avaiaDriveStep = vi.fn(
    async (
      _state: string,
      input: AvaiaDriveInput,
    ): Promise<AvaiaDriveAnswer> => {
      if (input.type !== "tap") return { ok: true, state: "{}", commands: [] };
      return new Promise((done) => {
        resolve = done;
      });
    },
  );
  const hook = render(renderer, { core: { avaiaDriveStep } });
  await settle();
  tap(at(100, 0));
  await settle();
  act(() => window.dispatchEvent(new Event("pagehide")));
  await act(async () =>
    resolve?.({
      ok: true,
      state: "{}",
      commands: [{ do: "walk", to: "b:1", purpose: "tap", grass: true }],
    }),
  );
  await advance(120_000);
  expect(hook.result.current.stance(performance.now())?.point).toEqual(ORIGIN);
  expect(hook.result.current.moving).toBe(false);
  hook.unmount();
});

it("applies an admin relocation once and cancels the old walk arrival", async () => {
  const { renderer, tap } = walkRenderer();
  const completed = vi.fn();
  const hook = render(renderer, { onWalkCompleted: completed });
  tap(at(100, 0));
  await advance(1_000);
  const travelArrival = { coordinate: at(500, 0), revision: "1" };
  hook.rerender(props(renderer, { travelArrival, onWalkCompleted: completed }));
  await settle();
  expect(hook.result.current.stance(performance.now())?.point).toEqual(
    travelArrival.coordinate,
  );
  tap(at(550, 0));
  await advance(1_000);
  const reached = hook.result.current.stance(performance.now())?.point;
  hook.rerender(
    props(renderer, {
      travelArrival: { ...travelArrival },
      onWalkCompleted: completed,
    }),
  );
  await settle();
  expect(hook.result.current.stance(performance.now())?.point).toEqual(reached);
  act(() => hook.result.current.stop());
  await advance(120_000);
  expect(completed).toHaveBeenCalledTimes(1);
  expect(completed.mock.calls[0]![0].from).toEqual(travelArrival.coordinate);
  hook.unmount();
});

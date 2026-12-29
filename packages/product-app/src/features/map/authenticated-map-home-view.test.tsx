// © 2026 aiaiaiai · aiaiaiai.org
// SPDX-License-Identifier: MPL-2.0

import { isometricCamera } from "./follow-camera";
import type {
  AvaiaDriveAnswer,
  AvaiaDriveCommand,
  AvaiaDriveInput,
  AvatarModel,
  AvatarModelResult,
  AvaiaTravelResult,
  BondProviderConnections,
  CommittedAwardAccessPort,
  CoreRuntimePort,
  NearbySpeechAccessPort,
  PubDressRenameResult,
} from "@nilx-one/application";
import {
  createBondLocationGeolocation,
  createDeclaredGeolocation,
  type GeolocationCapability,
  type SoundCapability,
} from "@nilx-one/host-contract";
import {
  avatarPreviewUrl,
  MAP_BODY_HANDOVER_ZOOM,
  MAP_SCALE_ZOOM,
  type MapRenderer,
  type MapRendererStatus,
} from "@nilx-one/map-contract";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useState } from "react";

import {
  UNSUPPORTED_GEOLOCATION_DOUBLE,
  createFogFieldDouble,
  createGeolocationDouble,
  createMapRendererDouble,
  observation,
} from "../../../../../tests/support/doubles";
import {
  createAvaiaSetupViewState,
  type AvaiaSetupViewState,
} from "../avaia/avaia-setup-view-model";
import { createAvatarChoiceViewState } from "../identity/avatar-choice-view-model";
import {
  forgetAvatarChoices,
  writeAvatarChoice,
} from "../identity/avatar-wardrobe-store";
import { createProfileSlugViewState } from "../identity/profile-slug-view-model";
import type { AddressSlugViewState } from "../identity/profile-slug-view-model";
import { chooseLocale } from "../../shell/localization";
import type {
  LocalModelDependency,
  LocalModelHost,
} from "../../shell/local-model-host";
import type { ShellRoute, ShellSection } from "../../shell/routes";
import type { AvaiaAvailability } from "./bond-dock-view-model";
import { avaiaVoiceStudy } from "./avatar-presence";
import { avaiaLines } from "./avaia-lines";
import { avaiaVoiceUrl } from "./avaia-voice";
import { readRevealJobs, revealRemainingMs } from "./fog-reveal";
import { forgetNotebookCache } from "./landmark-notebook";
import { SPEECH_MS } from "./use-avaia-walk";
import { HANDOVER_MS } from "./wheel-handover";
import type { ManualMoveOutcome } from "./use-bond-manual-walk";
import { READINESS_FRAME_SETTLE_MS } from "./use-readiness-frame";
import { readWorldMemory, rememberWorld } from "./world-memory";
import {
  AuthenticatedMapHomeView,
  type ConnectedProvider,
} from "./authenticated-map-home-view";

function renderer(status: MapRendererStatus = { kind: "ready" }): MapRenderer {
  return createMapRendererDouble(status);
}

/**
 * A stand-in for Core's drive that is only curious: on every idle moment it
 * asks for something to go and see, goes, studies it, and asks again in a
 * while when there was nothing. The drive itself is Core's and tested there.
 */
function curiousCore(): Pick<CoreRuntimePort, "avaiaDriveStep"> {
  const script = (input: AvaiaDriveInput): AvaiaDriveCommand[] => {
    switch (input.type) {
      case "stopped":
      case "tick":
        return [{ do: "resolve", what: "curiosity", min_m: 0, max_m: 3_000 }];
      case "curiosity_options": {
        const first = input.to[0];
        return first === undefined
          ? [{ do: "wake_at", ms: Date.now() + 5_000 }]
          : [
              { do: "walk", to: first.ref, purpose: "curiosity", grass: false },
              { do: "say", line: "landmark.spotted", about: first.ref },
            ];
      }
      default:
        return [];
    }
  };
  let studying: string | undefined;
  return {
    avaiaDriveStep: async (
      _state: string,
      input: AvaiaDriveInput,
    ): Promise<AvaiaDriveAnswer> => {
      if (input.type === "curiosity_options") studying = input.to[0]?.ref;
      const commands: AvaiaDriveCommand[] =
        input.type === "arrived" && studying !== undefined
          ? [{ do: "study", at: studying }]
          : script(input);
      return { ok: true, state: "{}", commands };
    },
  };
}

/**
 * Contract-compatible stub for map tests that exercise fog work: Core's
 * documented policy, including the carried blocked bit (docs/avaia-proximity.md
 * in core). Fog work also needs an Avaia with a place of her own, which these
 * tests give her with `avaiaStandsAt`.
 */
function nearbyProximityCore(): Pick<CoreRuntimePort, "avaiaProximity"> {
  return {
    avaiaProximity: async (distanceMeters, artifacts, previouslyBlocked) => {
      const blocked =
        distanceMeters >= 5_000 ||
        (previouslyBlocked && distanceMeters >= 4_500);
      return {
        distance_m: distanceMeters,
        red_m: 5_000,
        restore_below_m: 4_500,
        level:
          distanceMeters >= 5_000
            ? "red"
            : distanceMeters >= 4_500
              ? "restricted"
              : distanceMeters < 15
                ? "near"
                : "working",
        can_reveal: !blocked,
        duration_ms: blocked ? null : 60_000 + artifacts * 1_000,
      };
    },
  };
}

/** Where Avaia was left, so the Bond's distance to her is a measured one. */
function avaiaStandsAt(point: { longitude: number; latitude: number }): void {
  rememberWorld("0x0sky", { avaia: { ...point, bearingDeg: 0 } });
}

interface ViewOverrides {
  /** Enter the Personal Bond's editing mode from its header after render. */
  editing?: boolean;
  findItems?: Partial<CoreRuntimePort>;
  committedAwards?: CommittedAwardAccessPort;
  nearbySpeech?: NearbySpeechAccessPort;
  sound?: SoundCapability;
  avaiaPubDress?: string;
  connectedProviders?: BondProviderConnections;
  providerDeepLinks?: readonly ConnectedProvider[];
  onDisconnectProvider?: (provider: ConnectedProvider) => void;
  geolocation?: GeolocationCapability;
  onManualBondMove?: (
    expected: { longitude: number; latitude: number },
    target: { longitude: number; latitude: number },
  ) => Promise<ManualMoveOutcome>;
  mapRenderer?: MapRenderer;
  localModel?: LocalModelDependency;
  section?: ShellSection;
  avaiaAvailability?: AvaiaAvailability;
  onPrepareAvaia?: () => void;
  slugEdit?: AddressSlugViewState;
  avatarChoice?: ReturnType<typeof createAvatarChoiceViewState>;
  onAvatarChoice?: (
    model: "eva-study" | "adam-study" | "kai-study",
  ) => Promise<AvatarModelResult | undefined>;
  avaiaSetup?: AvaiaSetupViewState;
  onBringAvaia?: (position: {
    longitude: number;
    latitude: number;
  }) => Promise<AvaiaTravelResult>;
  onLogout?: () => void;
  onNavigate?: (route: ShellRoute) => void;
  onSlugChange?: (slug: string) => void;
  onSlugSubmit?: () => void;
  onSlugReset?: () => void;
}

function renderView(overrides: ViewOverrides = {}) {
  const optionalProps = {
    connectedProviders: overrides.connectedProviders ?? [],
    ...(overrides.findItems === undefined
      ? {}
      : { findItems: overrides.findItems }),
    ...(overrides.committedAwards === undefined
      ? {}
      : { committedAwards: overrides.committedAwards }),
    ...(overrides.nearbySpeech === undefined
      ? {}
      : { nearbySpeech: overrides.nearbySpeech }),
    ...(overrides.sound === undefined ? {} : { sound: overrides.sound }),
    ...(overrides.onManualBondMove === undefined
      ? {}
      : { onManualBondMove: overrides.onManualBondMove }),
    ...(overrides.localModel === undefined
      ? {}
      : { localModel: overrides.localModel }),
    ...(overrides.providerDeepLinks === undefined
      ? {}
      : { providerDeepLinks: overrides.providerDeepLinks }),
    ...(overrides.onDisconnectProvider === undefined
      ? {}
      : { onDisconnectProvider: overrides.onDisconnectProvider }),
    ...(overrides.onLogout === undefined
      ? {}
      : { onLogout: overrides.onLogout }),
    ...(overrides.onNavigate === undefined
      ? {}
      : { onNavigate: overrides.onNavigate }),
    ...(overrides.avaiaAvailability === undefined
      ? {}
      : { avaiaAvailability: overrides.avaiaAvailability }),
    ...(overrides.onPrepareAvaia === undefined
      ? {}
      : { onPrepareAvaia: overrides.onPrepareAvaia }),
    ...(overrides.slugEdit === undefined
      ? {}
      : { slugEdit: overrides.slugEdit }),
    ...(overrides.avatarChoice === undefined
      ? {}
      : { avatarChoice: overrides.avatarChoice }),
    ...(overrides.onAvatarChoice === undefined
      ? {}
      : { onAvatarChoice: overrides.onAvatarChoice }),
    avaiaSetup:
      overrides.avaiaSetup ??
      createAvaiaSetupViewState({
        load: {
          kind: "available",
          profile: {
            pubDress: overrides.avaiaPubDress ?? "x0skai",
            ownerPubDress: "0x0sky",
            configurationState: "configured",
          },
        },
        pending: false,
      }),
    ...(overrides.onBringAvaia === undefined
      ? {}
      : { onBringAvaia: overrides.onBringAvaia }),
    ...(overrides.onSlugChange === undefined
      ? {}
      : { onSlugChange: overrides.onSlugChange }),
    ...(overrides.onSlugSubmit === undefined
      ? {}
      : { onSlugSubmit: overrides.onSlugSubmit }),
    ...(overrides.onSlugReset === undefined
      ? {}
      : { onSlugReset: overrides.onSlugReset }),
  };

  const rendered = render(
    <AuthenticatedMapHomeView
      hostLabel="browser host"
      pubDress="0x0sky"
      avaiaPubDress={overrides.avaiaPubDress ?? "x0skai"}
      renderer={overrides.mapRenderer ?? renderer()}
      geolocation={overrides.geolocation ?? UNSUPPORTED_GEOLOCATION_DOUBLE}
      runtime={{
        tone: "ready",
        label: "Shared Core ready",
        detail: "Contract 0.1.0 is available to the Web client.",
      }}
      safeArea={{ top: 0, right: 0, bottom: 0, left: 0 }}
      section={overrides.section ?? "world"}
      {...optionalProps}
    />,
  );
  if (overrides.editing === true) {
    fireEvent.click(screen.getByRole("button", { name: "Edit this Bond" }));
  }
  return rendered;
}

function soundDouble() {
  return {
    supported: true,
    play: vi.fn<SoundCapability["play"]>(),
    setEnabled: vi.fn<SoundCapability["setEnabled"]>(),
    setAmbience: vi.fn<SoundCapability["setAmbience"]>(),
    speak: vi.fn<SoundCapability["speak"]>(),
  } satisfies SoundCapability;
}

function dock(container: HTMLElement): HTMLElement {
  const surface = container.querySelector<HTMLElement>(".bond-dock");
  expect(surface).not.toBeNull();
  return surface as HTMLElement;
}

/** Opens one row of the Settings list. */
function openSetting(name: RegExp): void {
  fireEvent.click(screen.getByRole("button", { name }));
}

/** The navigation under the Dock, by what one of its tabs says. */
function tab(name: string): HTMLElement {
  return within(screen.getByRole("navigation", { name: "Sections" })).getByRole(
    "button",
    { name },
  );
}

beforeEach(() => {
  window.localStorage.clear();
  // The wardrobe keeps a module-level snapshot so React can compare it, so
  // clearing storage alone would leave the previous test's outfit in memory.
  forgetAvatarChoices();
  forgetNotebookCache();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  chooseLocale("auto");
});

describe("AuthenticatedMapHomeView spoken lines", () => {
  function speaking(text: string, speaker = "0xfrSb"): NearbySpeechAccessPort {
    return {
      readNearbySpeech: async () => [
        {
          id: `line_${"a".repeat(64)}`,
          speaker,
          text,
          spokenAt: Math.floor(Date.now() / 1000),
        },
      ],
    };
  }

  it("says a heard line in the notice stack, under the speaker's name", async () => {
    renderView({ nearbySpeech: speaking("привіт усім") });

    const words = await screen.findByText("привіт усім");
    const notice = words.closest("li, [role='status'], article, div");
    expect(notice).not.toBeNull();
    expect(within(notice as HTMLElement).getByText("0xfrSb")).toBeTruthy();
  });

  it("lets a person close a heard line, and it does not come back on the next poll", async () => {
    renderView({ nearbySpeech: speaking("тихо") });

    await screen.findByText("тихо");
    fireEvent.click(screen.getByRole("button", { name: "Dismiss: 0xfrSb" }));
    expect(screen.queryByText("тихо")).toBeNull();
  });

  it("has nothing to say when the host offers no speech", async () => {
    renderView();
    await act(async () => {
      await Promise.resolve();
    });
    expect(screen.queryByText("привіт усім")).toBeNull();
  });
});

describe("AuthenticatedMapHomeView", () => {
  it("offers an admin one GPS-only trip with Avaia and honours No", async () => {
    chooseLocale("en");
    const mapRenderer = Object.assign(renderer(), {
      fog: Object.assign(createFogFieldDouble(), {
        home: () => ({ longitude: 30.5234, latitude: 50.4501 }),
      }),
    });
    const geolocation = createGeolocationDouble({
      position: observation({ latitude: 50.48, observedAt: Date.now() }),
    });
    const onBringAvaia = vi.fn(async () => ({
      kind: "service-unavailable" as const,
    }));
    const profile = createAvaiaSetupViewState({
      load: {
        kind: "available",
        profile: {
          pubDress: "x0skai",
          ownerPubDress: "0x0sky",
          configurationState: "configured",
          canTravel: true,
        },
      },
      pending: false,
    });
    renderView({
      mapRenderer,
      geolocation,
      avaiaSetup: profile,
      onBringAvaia,
    });
    await screen.findByRole("dialog", { name: "Travel together?" });
    fireEvent.click(screen.getByRole("button", { name: "No" }));
    expect(onBringAvaia).not.toHaveBeenCalled();
    act(() => {
      geolocation.publish({
        kind: "observed",
        position: observation({ latitude: 50.481, observedAt: Date.now() }),
      });
    });
    expect(
      screen.queryByRole("dialog", { name: "Travel together?" }),
    ).toBeNull();
  });

  it("moves Avaia only after an admin confirms fresh GPS", async () => {
    chooseLocale("en");
    const mapRenderer = Object.assign(renderer(), {
      fog: Object.assign(createFogFieldDouble(), {
        home: () => ({ longitude: 30.5234, latitude: 50.4501 }),
      }),
    });
    const geolocation = createGeolocationDouble({
      position: observation({ latitude: 50.48, observedAt: Date.now() }),
    });
    const profile = {
      pubDress: "x0skai",
      ownerPubDress: "0x0sky",
      configurationState: "configured" as const,
      canTravel: true,
    };
    const onBringAvaia = vi.fn(async (): Promise<AvaiaTravelResult> => ({
      kind: "arrived",
      profile,
    }));
    const setup = createAvaiaSetupViewState({
      load: { kind: "available", profile },
      pending: false,
    });
    renderView({
      mapRenderer,
      geolocation,
      avaiaSetup: setup,
      onBringAvaia,
    });
    await screen.findByRole("dialog", { name: "Travel together?" });
    fireEvent.click(screen.getByRole("button", { name: "Yes, bring Avaia" }));
    await act(async () => {
      await Promise.resolve();
    });
    expect(onBringAvaia).toHaveBeenCalledOnce();
    expect(onBringAvaia).toHaveBeenCalledWith({
      longitude: 30.5234,
      latitude: 50.48,
    });
    expect(
      screen.queryByRole("dialog", { name: "Travel together?" }),
    ).toBeNull();
  });

  it("keeps the Bond left and the Avaia right, the arrow following the wheel", () => {
    const mapRenderer = renderer();

    renderView({ mapRenderer });

    // Authentication opens on the Avaia, with the Bond represented by this
    // device spectating until it takes the wheel back.
    const avaia = screen.getByRole("button", {
      name: "Focus the world on x0skai",
    });
    expect(avaia).toHaveTextContent("Avaia");
    expect(avaia).toHaveTextContent("driving");
    expect(
      screen.getByRole("button", { name: "Take the wheel as 0x0sky" }),
    ).toHaveTextContent("spectate");
    const seats = () =>
      [...document.querySelectorAll(".dock-pair > .dock-identity")].map(
        (card) => [
          card.getAttribute("data-seat"),
          card.getAttribute("data-driving"),
        ],
      );
    expect(seats()).toEqual([
      ["bond", "false"],
      ["avaia", "true"],
    ]);
    const lead = screen.getByRole("img", {
      name: "x0skai drives, 0x0sky watches",
    });
    expect(lead).toHaveAttribute("data-leader", "avaia");
    // It stands on the seam, between the two.
    expect(lead.previousElementSibling).toHaveAttribute("data-seat", "bond");
    expect(lead.nextElementSibling).toHaveAttribute("data-seat", "avaia");

    fireEvent.click(
      screen.getByRole("button", { name: "Take the wheel as 0x0sky" }),
    );

    // The wheel changes hands; nobody changes places.
    expect(seats()).toEqual([
      ["bond", "true"],
      ["avaia", "false"],
    ]);
    expect(
      screen.getByRole("img", { name: "0x0sky drives, x0skai watches" }),
    ).toHaveAttribute("data-leader", "bond");
    expect(mapRenderer.mount).toHaveBeenCalledOnce();
  });

  it("says on each card how far its identity has come", () => {
    const { container } = renderView();

    const level = (seat: string) =>
      container.querySelector(
        `.dock-identity[data-seat="${seat}"] .dock-identity__level`,
      );
    expect(level("bond")).toHaveTextContent("Lv. 1");
    expect(level("avaia")).toHaveTextContent(/^Lv\. \d+$/);
  });

  it("drops the authenticated success hero from the world surface", () => {
    renderView();

    expect(screen.queryByText("You’re in.")).toBeNull();
    expect(screen.queryByText(/Authenticated as/)).toBeNull();
    // The one title on the page is the Dock's own.
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
      /^Dock · 0x1$/,
    );
  });

  it("keeps application settings out of the Bond surface", () => {
    const { container } = renderView();
    const surface = dock(container);

    expect(
      within(surface).queryByRole("button", { name: /settings/i }),
    ).toBeNull();
    expect(
      within(surface).queryByRole("link", { name: /settings/i }),
    ).toBeNull();
    expect(surface.querySelector("[href='/settings']")).toBeNull();
  });

  it("keeps the world behind the Dock, the navigation and the toast stack", () => {
    const { container } = renderView();
    const shell = container.querySelector(".app-shell");
    const bottom = container.querySelector(".app-shell__bottom");

    expect(shell?.querySelector(".app-shell__world")).not.toBeNull();
    expect(bottom?.querySelector(".bond-dock")).not.toBeNull();
    expect(bottom?.querySelector(".app-shell__toasts")).toBeNull();
    expect(
      container.querySelector(".app-shell__toasts .toast-region"),
    ).not.toBeNull();
    expect(bottom?.querySelector(".app-shell__nav > .dock-nav")).not.toBeNull();
    // Nothing is left standing across the top of the world.
    expect(container.querySelector(".app-shell__header")).toBeNull();
  });

  it("folds the Dock away for the map and stands it up again", () => {
    const { container } = renderView();
    const shell = container.querySelector(".app-shell");
    const sheet = container.querySelector(".dock-sheet");
    expect(shell).toHaveAttribute("data-dock", "home");
    expect(tab("Dock")).toHaveAttribute("aria-current", "page");

    fireEvent.click(tab("Map"));
    expect(shell).toHaveAttribute("data-dock", "folded");
    expect(sheet).toHaveAttribute("inert");
    expect(tab("Map")).toHaveAttribute("aria-current", "page");
    // The way back is always in reach.
    expect(tab("Dock")).toBeVisible();

    fireEvent.click(tab("Dock"));
    expect(shell).toHaveAttribute("data-dock", "home");
    expect(sheet).not.toHaveAttribute("inert");

    fireEvent.click(screen.getByRole("button", { name: "Fold the Dock away" }));
    expect(shell).toHaveAttribute("data-dock", "folded");
  });

  it("opens the World and Actions screens as peers of the Dock, with no way back", () => {
    const { container } = renderView();

    fireEvent.click(tab("World"));
    expect(container.querySelector(".app-shell")).toHaveAttribute(
      "data-dock",
      "screen",
    );
    expect(screen.getByRole("heading", { name: "World" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "Back" })).toBeNull();
    expect(screen.getByRole("group", { name: "Appearance" })).toBeVisible();

    fireEvent.click(tab("Actions"));
    expect(screen.getByRole("heading", { name: "Actions" })).toBeVisible();
    expect(tab("Actions")).toHaveAttribute("aria-current", "page");

    // The wheel is one of the things a person can do from here.
    fireEvent.click(
      screen.getByRole("button", { name: /^Take the wheel as 0x0sky/ }),
    );
    fireEvent.click(tab("Dock"));
    expect(
      screen.getByRole("img", { name: "0x0sky drives, x0skai watches" }),
    ).toBeVisible();
  });

  it("offers no Business tab to a host without organizations", () => {
    renderView();
    expect(
      within(screen.getByRole("navigation", { name: "Sections" })).queryByRole(
        "button",
        { name: "Business" },
      ),
    ).toBeNull();
  });

  it("hands the wheel to the Avaia and back to the Bond", () => {
    renderView({ avaiaAvailability: "ready" });
    fireEvent.click(
      screen.getByRole("button", { name: "Take the wheel as 0x0sky" }),
    );
    expect(
      screen.getByRole("button", { name: "Focus the world on 0x0sky" }),
    ).toHaveTextContent("driving");

    const handToAvaia = screen.getByRole("button", {
      name: "Hand the wheel to x0skai",
    });
    expect(handToAvaia).toBeEnabled();
    expect(handToAvaia).toHaveTextContent("ready");

    fireEvent.click(handToAvaia);

    expect(
      screen.getByRole("button", { name: "Focus the world on x0skai" }),
    ).toHaveTextContent("driving");
    expect(
      screen.getByRole("button", { name: "Take the wheel as 0x0sky" }),
    ).toHaveTextContent("spectate");

    fireEvent.click(
      screen.getByRole("button", { name: "Take the wheel as 0x0sky" }),
    );

    expect(
      screen.getByRole("button", { name: "Focus the world on 0x0sky" }),
    ).toHaveTextContent("driving");
  });

  it("asks this host for a runtime as the Avaia takes the wheel", () => {
    const onPrepareAvaia = vi.fn();
    renderView({ avaiaAvailability: "downloadable", onPrepareAvaia });

    // Opening on the Avaia is presentation: nothing is fetched until a person
    // hands it the wheel with a gesture of their own.
    expect(onPrepareAvaia).not.toHaveBeenCalled();
    fireEvent.click(
      screen.getByRole("button", { name: "Take the wheel as 0x0sky" }),
    );
    expect(onPrepareAvaia).not.toHaveBeenCalled();
    fireEvent.click(
      screen.getByRole("button", { name: "Hand the wheel to x0skai" }),
    );

    expect(onPrepareAvaia).toHaveBeenCalledOnce();

    // A host that cannot fetch one still hands the wheel over.
    cleanup();
    renderView({ avaiaAvailability: "downloadable" });
    fireEvent.click(
      screen.getByRole("button", { name: "Take the wheel as 0x0sky" }),
    );
    const avaia = screen.getByRole("button", {
      name: "Hand the wheel to x0skai",
    });
    expect(avaia).toBeEnabled();
    fireEvent.click(avaia);
    expect(
      screen.getByRole("button", { name: "Take the wheel as 0x0sky" }),
    ).toBeVisible();
  });

  it("focuses the world on the identity at the wheel", async () => {
    const mapRenderer = renderer();
    renderView({
      mapRenderer,
      geolocation: createGeolocationDouble({ position: observation() }),
    });
    // The first fix moves the camera once on its own; focusing is the move a
    // person asks for, and it goes closer than that first fix does.
    await screen.findByRole("button", { name: "Map centred on this device" });
    const setCamera = vi.mocked(mapRenderer.setCamera);
    const firstFix = setCamera.mock.calls.length;

    fireEvent.click(
      screen.getByRole("button", { name: "Focus the world on x0skai" }),
    );

    expect(setCamera.mock.calls.length).toBeGreaterThan(firstFix);
    const [camera] = setCamera.mock.calls.at(-1) ?? [];
    expect(camera?.zoom).toBeGreaterThan(15);
  });

  it("focuses an Avaia at the wheel where it stands, not on its Bond", async () => {
    const avaiaAt = { longitude: 30.53, latitude: 50.455, bearingDeg: 0 };
    rememberWorld("0x0sky", { avaia: avaiaAt });
    const mapRenderer = renderer();
    renderView({
      mapRenderer,
      geolocation: createGeolocationDouble({ position: observation() }),
    });
    await screen.findByRole("button", {
      name: /Focus the world on x0skai/,
    });
    await act(async () => undefined);
    const setCamera = vi.mocked(mapRenderer.setCamera);

    fireEvent.click(
      screen.getByRole("button", { name: "Focus the world on x0skai" }),
    );

    const [camera] = setCamera.mock.calls.at(-1) ?? [];
    expect(camera?.center).toEqual(isometricCamera(camera!, avaiaAt).center);
  });

  it("comes in far enough to see the identity that just took the wheel", async () => {
    const mapRenderer = renderer();
    renderView({
      mapRenderer,
      geolocation: createGeolocationDouble({ position: observation() }),
    });
    await screen.findByRole("button", { name: "Map centred on this device" });
    const setCamera = vi.mocked(mapRenderer.setCamera);
    const firstFix = setCamera.mock.calls.length;

    fireEvent.click(
      screen.getByRole("button", { name: "Take the wheel as 0x0sky" }),
    );

    // The seats swap, and the camera lands at or inside the scale a body is
    // drawn from, so the arrival is something a person can watch happen.
    expect(
      screen.getByRole("button", { name: "Focus the world on 0x0sky" }),
    ).toBeVisible();
    expect(
      screen.getByRole("button", { name: "Hand the wheel to x0skai" }),
    ).toBeVisible();
    expect(setCamera.mock.calls.length).toBeGreaterThan(firstFix);
    const [camera] = setCamera.mock.calls.at(-1) ?? [];
    expect(camera?.zoom).toBeGreaterThanOrEqual(MAP_SCALE_ZOOM.street);
    expect(mapRenderer.unmount).not.toHaveBeenCalled();
  });

  it("opens its own main screen without forcing the camera to refocus", async () => {
    const mapRenderer = createMapRendererDouble({ kind: "ready" });
    const onNavigate = vi.fn();
    renderView({
      mapRenderer,
      onNavigate,
      geolocation: createGeolocationDouble({ position: observation() }),
    });
    await screen.findByRole("button", { name: "Map centred on this device" });
    const setCamera = vi.mocked(mapRenderer.setCamera);
    const firstFix = setCamera.mock.calls.length;

    act(() => mapRenderer.activateBody("bond"));

    expect(onNavigate).toHaveBeenCalledExactlyOnceWith("/identity");
    expect(setCamera.mock.calls.length).toBe(firstFix);
    expect(mapRenderer.unmount).not.toHaveBeenCalled();
  });

  it("opens its own main screen when its body is reached from another section", () => {
    const mapRenderer = createMapRendererDouble({ kind: "ready" });
    const onNavigate = vi.fn();
    renderView({ mapRenderer, onNavigate, section: "settings" });

    act(() => mapRenderer.activateBody("bond"));

    expect(onNavigate).toHaveBeenCalledExactlyOnceWith("/identity");
  });

  it("hands the renderer its pinned landmarks once, not again on every render", () => {
    const mapRenderer = renderer();
    renderView({ mapRenderer });
    const handed = vi.mocked(mapRenderer.setPinnedLandmarks!).mock.calls.length;
    expect(handed).toBeGreaterThan(0);

    // Any state change renders the surface again. With no host projection the
    // pins are the same pins, and resetting the map source would keep the
    // opening scene from ever settling.
    fireEvent.click(
      screen.getByRole("button", { name: "Take the wheel as 0x0sky" }),
    );

    expect(mapRenderer.setPinnedLandmarks).toHaveBeenCalledTimes(handed);
  });

  it("opens the Bond's own screen from its card, as a link of its own", () => {
    const onNavigate = vi.fn();

    const { container } = renderView({ onNavigate });
    const open = screen.getByRole("link", { name: "Edit 0x0sky" });

    expect(
      container.querySelector('.dock-identity[data-seat="bond"]'),
    ).toContainElement(open);
    expect(open).toHaveAttribute("href", "/identity");
    expect(open).toHaveTextContent("");
    expect(open.querySelector("svg")).not.toBeNull();
    fireEvent.click(open);

    expect(onNavigate).toHaveBeenCalledExactlyOnceWith("/identity");
  });

  describe("the Dock's inventory action", () => {
    const pending = () => new Promise<never>(() => undefined);
    const inventoryHost = {
      findItems: {
        applyInventoryCommand: vi.fn(pending),
        economyCatalog: vi.fn(pending),
      },
      committedAwards: {
        commitAwards: vi.fn(pending),
        readClaims: vi.fn(pending),
      },
    };

    it("is a quick action only where the inventory can be kept", () => {
      const { unmount } = renderView();
      expect(
        screen.queryByRole("button", {
          name: "Status and inventory of x0skai",
        }),
      ).not.toBeInTheDocument();
      unmount();

      renderView(inventoryHost);
      const quick = screen.getByRole("region", { name: "Quick actions" });
      const action = within(quick).getByRole("button", {
        name: "Status and inventory of x0skai",
      });
      expect(action).toHaveTextContent("Inventory");
      expect(action.querySelector("svg")).not.toBeNull();
    });

    it("opens what the driving Avaia carries, under its own state", () => {
      const { container } = renderView(inventoryHost);

      fireEvent.click(
        screen.getByRole("button", { name: "Status and inventory of x0skai" }),
      );

      const header = container.querySelector(".bond-dock__detail-header");
      expect(header).toHaveTextContent("Owned Avaia");
      expect(header?.querySelector("h2")).toHaveTextContent("Inventory");
      const state = screen.getByRole("region", { name: "x0skai" });
      expect(state).toHaveTextContent(/Level/);
      const grids = [
        ...container.querySelectorAll<HTMLElement>(".inventory__holder"),
      ].map((grid) => grid.dataset.holder);
      // Nothing says where either stands, so they are not together.
      expect(grids).toEqual(["avaia"]);
    });

    it("opens the Bond's own when the Bond drives", () => {
      const { container } = renderView(inventoryHost);
      fireEvent.click(
        screen.getByRole("button", { name: "Take the wheel as 0x0sky" }),
      );

      fireEvent.click(
        screen.getByRole("button", { name: "Status and inventory of 0x0sky" }),
      );

      expect(
        container.querySelector(".bond-dock__detail-header"),
      ).toHaveTextContent("Personal Bond");
      expect(screen.getByRole("region", { name: "0x0sky" })).toBeDefined();
      const grids = [
        ...container.querySelectorAll<HTMLElement>(".inventory__holder"),
      ].map((grid) => grid.dataset.holder);
      expect(grids).toEqual(["bond"]);
    });

    it("shows both grids while the Bond and the Avaia stand together", async () => {
      const here = observation();
      avaiaStandsAt(here);
      const { container } = renderView({
        ...inventoryHost,
        findItems: { ...inventoryHost.findItems, ...nearbyProximityCore() },
        geolocation: createGeolocationDouble({ position: here }),
      });
      await vi.waitFor(() => expect(screen.getByText("0m")).toBeVisible());

      fireEvent.click(
        screen.getByRole("button", { name: "Status and inventory of x0skai" }),
      );

      const grids = [
        ...container.querySelectorAll<HTMLElement>(".inventory__holder"),
      ].map((grid) => grid.dataset.holder);
      expect(grids).toEqual(["avaia", "bond"]);
    });
  });

  it("keeps the edit action to the world, where the Dock names the Bond", () => {
    renderView({ section: "identity" });

    expect(
      screen.queryByRole("link", { name: "Edit 0x0sky" }),
    ).not.toBeInTheDocument();
  });

  it("returns to the world from an identity surface", () => {
    const onNavigate = vi.fn();

    renderView({ section: "identity", onNavigate });
    fireEvent.click(screen.getByRole("button", { name: "Back" }));

    expect(onNavigate).toHaveBeenCalledExactlyOnceWith("/");
  });

  it("reads the Bond on its main screen, and changes it only in editing", () => {
    const { container } = renderView({
      section: "identity",
      slugEdit: createProfileSlugViewState("0x0sky", undefined, false),
    });

    expect(screen.getByRole("heading", { name: "0x0sky" })).toBeVisible();
    // Reading changes nothing: there is no field until editing is entered.
    expect(screen.queryByLabelText("pub_dress")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Add a provider" }),
    ).not.toBeInTheDocument();
    expect(screen.getByText("Bond")).toBeVisible();
    expect(screen.getByRole("button", { name: "Open x0skai" })).toBeVisible();
    // Nothing a person cannot change is presented as something to edit.
    for (const absent of [
      "Age",
      "Home",
      "Family",
      "Closest Bond",
      "BondChains",
    ]) {
      expect(screen.queryByText(absent)).not.toBeInTheDocument();
    }

    fireEvent.click(screen.getByRole("button", { name: "Edit this Bond" }));

    expect(container.querySelector(".bond-dock")).toHaveAttribute(
      "data-screen",
      "identity:edit",
    );
    expect(
      container.querySelector(".bond-dock__detail-header"),
    ).toHaveTextContent("Editing");
    expect(screen.getByLabelText("pub_dress")).toHaveValue("sky");
    expect(screen.queryByLabelText("avaia")).not.toBeInTheDocument();
    expect(screen.getByText("Providers")).toBeVisible();
    expect(
      screen.getByRole("button", { name: "Add a provider" }),
    ).toBeVisible();
    // Nothing typed, nothing to save.
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
  });

  it("opens the owned Avaia from the Bond's main screen", () => {
    const { container } = renderView({ section: "identity" });

    fireEvent.click(screen.getByRole("button", { name: "Open x0skai" }));

    expect(container.querySelector(".bond-dock")).toHaveAttribute(
      "data-screen",
      "avaia",
    );
  });

  it("lights Save only for a change, saves from the header and returns to reading", () => {
    const submitted = vi.fn();
    function Profile() {
      const [pubDress, setPubDress] = useState("0x0sky");
      const [draft, setDraft] = useState<string | undefined>(undefined);
      const [result, setResult] = useState<PubDressRenameResult | undefined>(
        undefined,
      );
      return (
        <AuthenticatedMapHomeView
          hostLabel="browser host"
          pubDress={pubDress}
          avaiaPubDress="x0skai"
          renderer={renderer()}
          geolocation={UNSUPPORTED_GEOLOCATION_DOUBLE}
          runtime={{ tone: "ready", label: "Shared Core ready", detail: "" }}
          safeArea={{ top: 0, right: 0, bottom: 0, left: 0 }}
          section="identity"
          slugEdit={createProfileSlugViewState(pubDress, draft, false, result)}
          onSlugChange={setDraft}
          onSlugReset={() => setDraft(undefined)}
          onSlugSubmit={() => {
            submitted(draft);
            const renamed = `0x0${draft ?? ""}`;
            setPubDress(renamed);
            setDraft(undefined);
            setResult({ kind: "renamed", identity: { pubDress: renamed } });
          }}
        />
      );
    }
    const { container } = render(<Profile />);
    fireEvent.click(screen.getByRole("button", { name: "Edit this Bond" }));

    const save = screen.getByRole("button", { name: "Save" });
    expect(save).toBeDisabled();
    fireEvent.change(screen.getByLabelText("pub_dress"), {
      target: { value: "rain" },
    });
    expect(save).toBeEnabled();
    // Typed back to what is stored, there is nothing left to save.
    fireEvent.change(screen.getByLabelText("pub_dress"), {
      target: { value: "sky" },
    });
    expect(save).toBeDisabled();
    fireEvent.change(screen.getByLabelText("pub_dress"), {
      target: { value: "rain" },
    });
    fireEvent.click(save);

    expect(submitted).toHaveBeenCalledExactlyOnceWith("rain");
    expect(container.querySelector(".bond-dock")).toHaveAttribute(
      "data-screen",
      "identity",
    );
    expect(screen.getByRole("heading", { name: "0x0rain" })).toBeVisible();
    expect(screen.queryByLabelText("pub_dress")).not.toBeInTheDocument();
  });

  it("asks once before the way back out of editing discards a change", () => {
    const onSlugReset = vi.fn();
    const onNavigate = vi.fn();
    const { container } = renderView({
      section: "identity",
      editing: true,
      onNavigate,
      onSlugReset,
      slugEdit: createProfileSlugViewState("0x0sky", "rain", false),
    });
    // Entering editing starts from what is stored.
    expect(onSlugReset).toHaveBeenCalledOnce();

    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Your changes to this Bond are not saved.",
    );
    const keepEditing = screen.getByRole("button", { name: "Keep editing" });
    expect(keepEditing).toHaveFocus();
    fireEvent.click(keepEditing);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByLabelText("pub_dress")).toHaveValue("rain");

    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    fireEvent.click(screen.getByRole("button", { name: "Discard changes" }));

    expect(onSlugReset).toHaveBeenCalledTimes(2);
    expect(onNavigate).not.toHaveBeenCalled();
    expect(container.querySelector(".bond-dock")).toHaveAttribute(
      "data-screen",
      "identity",
    );
  });

  it("reads first again when the identity surface is left mid-edit and revisited", () => {
    let go: (section: ShellSection) => void = () => undefined;
    function Surface() {
      const [section, setSection] = useState<ShellSection>("identity");
      go = setSection;
      return (
        <AuthenticatedMapHomeView
          hostLabel="browser host"
          pubDress="0x0sky"
          renderer={renderer()}
          geolocation={UNSUPPORTED_GEOLOCATION_DOUBLE}
          runtime={{ tone: "ready", label: "Shared Core ready", detail: "" }}
          safeArea={{ top: 0, right: 0, bottom: 0, left: 0 }}
          section={section}
          slugEdit={createProfileSlugViewState("0x0sky", undefined, false)}
        />
      );
    }
    const { container } = render(<Surface />);
    fireEvent.click(screen.getByRole("button", { name: "Edit this Bond" }));
    expect(screen.getByLabelText("pub_dress")).toBeVisible();

    act(() => go("settings"));
    act(() => go("identity"));

    expect(container.querySelector(".bond-dock")).toHaveAttribute(
      "data-screen",
      "identity",
    );
    expect(screen.queryByLabelText("pub_dress")).not.toBeInTheDocument();
  });

  it("leaves untouched editing at once, and the main screen for the world", () => {
    const onNavigate = vi.fn();
    const { container } = renderView({
      section: "identity",
      editing: true,
      onNavigate,
      slugEdit: createProfileSlugViewState("0x0sky", undefined, false),
    });

    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(container.querySelector(".bond-dock")).toHaveAttribute(
      "data-screen",
      "identity",
    );

    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(onNavigate).toHaveBeenCalledExactlyOnceWith("/");
  });

  it("keeps a Dock screen's own name in the fixed header instead of duplicating it in the body", () => {
    const { container } = renderView({
      section: "identity",
      slugEdit: createProfileSlugViewState("0x0sky", undefined, false),
    });

    const headerTitle = container.querySelector(".bond-dock__detail-header h2");
    expect(headerTitle).toHaveTextContent(/^0x0sky$/);
    expect(screen.getAllByRole("heading", { name: "0x0sky" })).toHaveLength(1);

    // The header stays outside the scroller; the body starts with its content,
    // not another copy of the screen name.
    const scroll = container.querySelector<HTMLElement>(".bond-dock__scroll");
    expect(scroll).not.toBeNull();
    expect(scroll?.contains(headerTitle)).toBe(false);
    expect(
      container.querySelector(".bond-dock__detail-large-title"),
    ).toBeNull();
  });

  it("shows the owned Avaia address as the fixed header subtitle", () => {
    const { container } = renderView();

    fireEvent.click(screen.getByRole("button", { name: "Edit x0skai" }));

    const header = container.querySelector(".bond-dock__detail-header");
    expect(header).toHaveTextContent("Owned Avaia");
    expect(header?.querySelector("h2")).toHaveTextContent(/^x0skai$/);
    expect(
      container.querySelector(".bond-dock__detail-large-title"),
    ).toBeNull();
  });

  it("lets an owned Avaia's header follow the section scrolled into", () => {
    const { container } = renderView();

    fireEvent.click(screen.getByRole("button", { name: "Edit x0skai" }));

    const headerTitle = container.querySelector(".bond-dock__detail-header h2");
    const scroll = container.querySelector<HTMLElement>(".bond-dock__scroll");
    expect(scroll).not.toBeNull();
    const progress = [
      ...(scroll as HTMLElement).querySelectorAll<HTMLElement>(
        ".interface-settings__eyebrow",
      ),
    ].find((element) => element.textContent === "Progress");
    expect(progress).toBeDefined();
    const at = (element: Element, top: number, bottom: number) => {
      element.getBoundingClientRect = () =>
        ({ top, bottom, height: bottom - top }) as DOMRect;
    };
    const scrollTo = (top: number) => {
      Object.defineProperty(scroll, "scrollTop", {
        configurable: true,
        value: top,
      });
      fireEvent.scroll(scroll as HTMLElement);
    };
    at(scroll as HTMLElement, 100, 600);

    // Progress gone up under the header, it takes over the address's line…
    at(progress as HTMLElement, 40, 60);
    scrollTo(160);
    expect(headerTitle).toHaveTextContent(/^Progress$/);

    // …and back at the top, the address is the subtitle again.
    at(progress as HTMLElement, 120, 140);
    scrollTo(0);
    expect(headerTitle).toHaveTextContent(/^x0skai$/);
  });

  it("lets the header say the section a person has scrolled into, and the screen above the first", () => {
    const { container } = renderView({ section: "settings" });
    openSetting(/^Graphics/);
    const scroll = container.querySelector<HTMLElement>(".bond-dock__scroll");
    const headerTitle = container.querySelector(".bond-dock__detail-header h2");
    expect(scroll).not.toBeNull();
    const at = (element: Element, top: number, bottom: number) => {
      element.getBoundingClientRect = () =>
        ({ top, bottom, height: bottom - top }) as DOMRect;
    };
    const legend = (name: string) => {
      const found = [
        ...(scroll as HTMLElement).querySelectorAll("legend"),
      ].find((element) => element.textContent === name);
      expect(found).toBeDefined();
      return found as HTMLElement;
    };
    const scrollTo = (top: number) => {
      Object.defineProperty(scroll, "scrollTop", {
        configurable: true,
        value: top,
      });
      fireEvent.scroll(scroll as HTMLElement);
    };
    at(scroll as HTMLElement, 100, 600);

    // Before the first section passes, the fixed subtitle names the screen.
    at(legend("Appearance"), 120, 140);
    scrollTo(40);
    expect(headerTitle).toHaveTextContent(/^Graphics$/);
    expect(headerTitle).not.toHaveAttribute("aria-hidden");

    // Its title gone up under the header, the section takes over saying it…
    at(legend("Appearance"), 40, 60);
    at(legend("Depth"), 200, 220);
    scrollTo(160);
    expect(headerTitle).toHaveTextContent(/^Appearance$/);

    // …and the last one gone up is the one being read.
    at(legend("Depth"), 60, 80);
    scrollTo(320);
    expect(headerTitle).toHaveTextContent(/^Depth$/);

    // Back at the top, the sections move back below the fixed header and the
    // screen name takes the subtitle again.
    at(legend("Appearance"), 120, 140);
    at(legend("Depth"), 260, 280);
    scrollTo(0);
    expect(headerTitle).not.toHaveAttribute("aria-hidden");
    expect(headerTitle).toHaveTextContent(/^Graphics$/);
  });

  it("opens the Providers screen from add, with a connect route each", () => {
    renderView({ section: "identity", editing: true });

    fireEvent.click(screen.getByRole("button", { name: "Add a provider" }));

    expect(
      screen.getByRole("heading", { name: "Connected services" }),
    ).toBeVisible();
    expect(
      screen.getByRole("link", { name: "Connect Telegram" }),
    ).toHaveAttribute("href", "/auth?provider=telegram&intent=connect");
    expect(
      screen.getByRole("link", { name: "Connect Discord" }),
    ).toHaveAttribute("href", "/auth?provider=discord&intent=connect");
    expect(
      screen.getByRole("link", { name: "Connect GitHub" }),
    ).toHaveAttribute("href", "/auth?provider=github&intent=connect");
    expect(screen.getAllByText("Not connected")).toHaveLength(3);
  });

  it("assigns no human study to a Bond without a choice and offers four in its editor", async () => {
    const onAvatarChoice = vi.fn(async () => undefined);
    const mapRenderer = renderer();
    renderView({
      section: "identity",
      editing: true,
      mapRenderer,
      geolocation: createGeolocationDouble({ position: observation() }),
      avatarChoice: createAvatarChoiceViewState(undefined, undefined),
      onAvatarChoice,
    });

    expect(
      screen.getByText(/no avatar is drawn until you choose/i),
    ).toBeVisible();
    await screen.findByRole("button", { name: "Map centred on this device" });
    expect(mapRenderer.avatars).toBeDefined();
    expect(mapRenderer.avatars!.upsert).not.toHaveBeenCalledWith(
      expect.objectContaining({ id: "bond" }),
    );

    fireEvent.click(
      screen.getByRole("button", { name: /Choose your 3D model/ }),
    );

    for (const name of ["Eva", "Adam", "Kai"]) {
      expect(
        screen.getByRole("radio", { name: new RegExp(name) }),
      ).toBeInTheDocument();
    }
    fireEvent.click(screen.getByRole("radio", { name: /Adam/ }));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    await vi.waitFor(() =>
      expect(onAvatarChoice).toHaveBeenCalledExactlyOnceWith("adam-study"),
    );
  });

  it("reports a newer stored study without substituting another body", () => {
    renderView({
      section: "identity",
      editing: true,
      avatarChoice: createAvatarChoiceViewState(
        "future-study" as AvatarModel,
        undefined,
      ),
    });

    expect(
      screen.getByText(/future-study, which this client cannot display/i),
    ).toBeVisible();
    // A stored study this client cannot draw is not replaced by one it can:
    // the field says nothing was chosen here rather than naming another body.
    expect(
      screen.getByRole("button", { name: /Choose your 3D model/ }),
    ).toBeInTheDocument();
  });

  it("names the chosen study on the field, and opens the editor on it", () => {
    renderView({
      section: "identity",
      editing: true,
      avatarChoice: createAvatarChoiceViewState("adam-study", undefined),
    });

    fireEvent.click(
      screen.getByRole("button", {
        name: /Change your 3D model — currently Adam/,
      }),
    );

    expect(screen.getByRole("radio", { name: /Adam/ })).toBeChecked();
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
    // Clothes are separate from the body, and the editor says so.
    expect(screen.getByText(/separate from the body/i)).toBeVisible();
  });

  it("keeps model choices scrollable while Save and Cancel stay in the footer", () => {
    const { container } = renderView({
      section: "identity",
      editing: true,
      avatarChoice: createAvatarChoiceViewState("adam-study", undefined),
    });
    fireEvent.click(
      screen.getByRole("button", {
        name: /Change your 3D model — currently Adam/,
      }),
    );

    const outer = container.querySelector(".bond-dock__scroll--avatar");
    const editor = outer?.querySelector<HTMLElement>(".avatar-editor");
    const content = editor?.querySelector(".avatar-editor__content");
    const footer = editor?.querySelector(":scope > .avatar-editor__actions");
    const save = screen.getByRole("button", { name: "Save" });
    const cancel = screen.getByRole("button", { name: "Cancel" });

    expect(outer).toContainElement(editor ?? null);
    expect(content).toContainElement(
      screen.getByRole("radio", { name: /Adam/ }),
    );
    expect(content).not.toContainElement(save);
    expect(content).not.toContainElement(cancel);
    expect(footer).toContainElement(save);
    expect(footer).toContainElement(cancel);
  });

  it("leaves an untouched editor at once, and asks once before the way back discards a change", () => {
    renderView({
      section: "identity",
      editing: true,
      avatarChoice: createAvatarChoiceViewState("adam-study", undefined),
    });
    const openEditor = () =>
      fireEvent.click(
        screen.getByRole("button", {
          name: /Change your 3D model — currently Adam/,
        }),
      );

    // Nothing changed: back is just back.
    openEditor();
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(screen.queryByRole("radio", { name: /Adam/ })).toBeNull();

    // A changed draft is not thrown away by navigation alone…
    openEditor();
    fireEvent.click(screen.getByRole("radio", { name: /Kai/ }));
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Your changes to this 3D model are not saved.",
    );
    const keepEditing = screen.getByRole("button", { name: "Keep editing" });
    expect(keepEditing).toHaveFocus();

    // …staying keeps every choice…
    fireEvent.click(keepEditing);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByRole("radio", { name: /Kai/ })).toBeChecked();

    // …and asked again, back leaves without saving.
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(screen.queryByRole("radio", { name: /Kai/ })).toBeNull();
    expect(
      screen.getByRole("button", {
        name: /Change your 3D model — currently Adam/,
      }),
    ).toBeInTheDocument();
  });

  it("takes the leave prompt away once Save is pressed, so a pending save cannot be discarded", async () => {
    let answer: (result: undefined) => void = () => undefined;
    const onAvatarChoice = vi.fn(
      () =>
        new Promise<undefined>((resolve) => {
          answer = resolve;
        }),
    );
    renderView({
      section: "identity",
      editing: true,
      avatarChoice: createAvatarChoiceViewState("adam-study", undefined),
      onAvatarChoice,
    });

    fireEvent.click(
      screen.getByRole("button", {
        name: /Change your 3D model — currently Adam/,
      }),
    );
    fireEvent.click(screen.getByRole("radio", { name: /Kai/ }));
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(
      screen.getByRole("button", { name: "Discard changes" }),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(onAvatarChoice).toHaveBeenCalledExactlyOnceWith("kai-study");

    // While the service is still answering, nothing offers to throw the
    // model away: the prompt is gone and Cancel waits with Save.
    expect(
      screen.queryByRole("button", { name: "Discard changes" }),
    ).toBeNull();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeDisabled();

    answer(undefined);
    await vi.waitFor(() =>
      expect(screen.getByRole("button", { name: "Cancel" })).toBeEnabled(),
    );
    // A refused save leaves the editor and its draft where they were.
    expect(screen.getByRole("radio", { name: /Kai/ })).toBeChecked();
    expect(
      screen.queryByRole("button", { name: "Discard changes" }),
    ).toBeNull();
  });

  // Skipped along with the wardrobe sections themselves: avatar-editor-view.tsx
  // hides them for now because equipping an item does not persist. Model-level
  // equip logic stays covered in avatar-editor-view-model.test.ts; unskip this
  // once the sections come back.
  it.skip("offers the wardrobe of the chosen study", () => {
    renderView({
      section: "identity",
      avatarChoice: createAvatarChoiceViewState("eva-study", undefined),
    });

    fireEvent.click(
      screen.getByRole("button", {
        name: /Change your 3D model — currently Eva/,
      }),
    );

    expect(screen.getByRole("heading", { name: "Hair" })).toBeVisible();
    expect(screen.getByRole("radio", { name: "Black tee" })).toBeChecked();
    expect(screen.getByRole("switch", { name: "Silver studs" })).toBeChecked();

    // A dress is the whole garment: the separates come off in the same change.
    fireEvent.click(screen.getByRole("radio", { name: "Sage slip dress" }));
    expect(
      screen.getByRole("radio", { name: "Sage slip dress" }),
    ).toBeChecked();
    expect(screen.getByRole("radio", { name: "Black tee" })).not.toBeChecked();
    expect(screen.getByRole("button", { name: "Save" })).toBeEnabled();

    // Cancel puts back exactly what was saved.
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    fireEvent.click(
      screen.getByRole("button", {
        name: /Change your 3D model — currently Eva/,
      }),
    );
    expect(screen.getByRole("radio", { name: "Black tee" })).toBeChecked();
    expect(
      screen.getByRole("radio", { name: "Sage slip dress" }),
    ).not.toBeChecked();
  });

  // Skipped with the wardrobe sections above: this exercises equipping
  // through the now-hidden UI. Unskip once the sections come back.
  it.skip("keeps a saved outfit across a reload, and draws it on the world", async () => {
    const mapRenderer = renderer();
    const view = renderView({
      section: "identity",
      avatarChoice: createAvatarChoiceViewState("eva-study", undefined),
      onAvatarChoice: vi.fn(async () => undefined),
    });

    fireEvent.click(
      screen.getByRole("button", {
        name: /Change your 3D model — currently Eva/,
      }),
    );
    fireEvent.click(screen.getByRole("radio", { name: "Long and loose" }));
    fireEvent.click(screen.getByRole("radio", { name: "White sneakers" }));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    await vi.waitFor(() =>
      expect(
        screen.getByRole("button", { name: /Change your 3D model/ }),
      ).toBeInTheDocument(),
    );
    view.unmount();

    renderView({
      section: "identity",
      mapRenderer,
      geolocation: createGeolocationDouble({ position: observation() }),
      avatarChoice: createAvatarChoiceViewState("eva-study", undefined),
    });
    fireEvent.click(
      screen.getByRole("button", {
        name: /Change your 3D model — currently Eva/,
      }),
    );
    expect(screen.getByRole("radio", { name: "Long and loose" })).toBeChecked();
    expect(screen.getByRole("radio", { name: "White sneakers" })).toBeChecked();
    cleanup();

    // The world draws the same outfit the editor is showing, once the Bond
    // wearing it takes the wheel from its Avaia.
    renderView({
      mapRenderer,
      geolocation: createGeolocationDouble({ position: observation() }),
      avatarChoice: createAvatarChoiceViewState("eva-study", undefined),
    });
    await screen.findByRole("button", { name: "Map centred on this device" });
    fireEvent.click(
      screen.getByRole("button", { name: "Take the wheel as 0x0sky" }),
    );
    const bondHandle = () =>
      vi
        .mocked(mapRenderer.avatars!.upsert)
        .mock.calls.map(([drawn]) => drawn)
        .findLast((drawn) => drawn.id === "bond");
    await vi.waitFor(() => expect(bondHandle()).toBeDefined(), {
      timeout: 5_000,
    });
    const handle = bondHandle();
    expect(handle?.visibleNodes).toContain("wear:hair/loose-long");
    expect(handle?.visibleNodes).toContain("wear:shoes/sneakers-white");
    expect(handle?.visibleNodes).not.toContain("wear:shoes/loafers-black");
  });

  it("ignores a saved cleaner skin on the map and card without a picker", async () => {
    writeAvatarChoice("x0skai", { modelId: "avaia-cleaner" });
    const mapRenderer = createMapRendererDouble({ kind: "ready" });
    const avaiaSetup = createAvaiaSetupViewState({
      load: {
        kind: "available",
        profile: {
          pubDress: "x0skai",
          ownerPubDress: "0x0sky",
          configurationState: "configured",
        },
      },
      pending: false,
    });
    renderView({
      mapRenderer,
      avaiaSetup,
      geolocation: createGeolocationDouble({ position: observation() }),
      avatarChoice: createAvatarChoiceViewState("kai-study", undefined),
    });
    await screen.findByRole("button", { name: "Map centred on this device" });

    const avaiaHandle = () =>
      vi
        .mocked(mapRenderer.avatars!.upsert)
        .mock.calls.map(([drawn]) => drawn)
        .findLast((drawn) => drawn.id === "avaia");

    await vi.waitFor(() => expect(avaiaHandle()?.modelId).toBe("avaia"));
    fireEvent.click(screen.getByRole("button", { name: "Edit x0skai" }));
    expect(screen.queryByRole("combobox", { name: "3D model" })).toBeNull();

    const label = vi.mocked(mapRenderer.setObservedPositionLabel).mock
      .lastCall?.[0];
    expect(label?.avatarUrl).toBe(avatarPreviewUrl("avaia"));
  });

  it("shows connected providers as marks that open the external account", () => {
    renderView({
      section: "identity",
      connectedProviders: [
        { provider: "telegram", handle: "zerosky" },
        { provider: "discord", externalId: "84759302847591038" },
      ],
    });

    const telegram = screen.getByRole("link", { name: "Open Telegram" });
    expect(
      telegram.querySelector('.dock-service[data-service="telegram"] svg'),
    ).not.toBeNull();
    expect(telegram).toHaveAttribute("href", "https://t.me/zerosky");
    expect(telegram).toHaveAttribute("target", "_blank");
    expect(screen.getByRole("link", { name: "Open Discord" })).toHaveAttribute(
      "href",
      "https://discord.com/users/84759302847591038",
    );
    // The compact surface carries no account text at all.
    expect(screen.queryByText("zerosky")).not.toBeInTheDocument();
  });

  it("hands a provider scheme to a host that can follow one", () => {
    renderView({
      section: "identity",
      providerDeepLinks: ["telegram"],
      connectedProviders: [{ provider: "telegram", handle: "zerosky" }],
    });

    const telegram = screen.getByRole("link", { name: "Open Telegram" });
    expect(telegram).toHaveAttribute("href", "tg://resolve?domain=zerosky");
    expect(telegram).not.toHaveAttribute("target");
  });

  it("falls back to the provider itself for an address it does not know", () => {
    renderView({
      section: "identity",
      connectedProviders: [{ provider: "telegram" }],
    });

    expect(screen.getByRole("link", { name: "Open Telegram" })).toHaveAttribute(
      "href",
      "https://t.me",
    );
  });

  it("edits only the Bond address on the Personal Bond surface", () => {
    const onSlugChange = vi.fn();
    renderView({
      section: "identity",
      editing: true,
      slugEdit: createProfileSlugViewState("0x0sky", undefined, false),
      onSlugChange,
    });

    const save = screen.getByRole("button", { name: "Save" });
    expect(save).toBeDisabled();
    expect(screen.queryByLabelText("avaia")).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("pub_dress"), {
      target: { value: "rain" },
    });

    expect(onSlugChange).toHaveBeenCalledExactlyOnceWith("rain");
  });

  it("saves a changed slug and reports what the service answered", () => {
    const onSlugSubmit = vi.fn();
    const { rerender } = renderView({
      section: "identity",
      editing: true,
      slugEdit: createProfileSlugViewState("0x0sky", "rain", false),
      onSlugSubmit,
    });

    const save = screen.getByRole("button", { name: "Save" });
    expect(save).toBeEnabled();
    fireEvent.click(save);
    expect(onSlugSubmit).toHaveBeenCalledOnce();

    rerender(
      <AuthenticatedMapHomeView
        hostLabel="browser host"
        pubDress="0x0sky"
        avaiaPubDress="x0skai"
        renderer={renderer()}
        geolocation={UNSUPPORTED_GEOLOCATION_DOUBLE}
        runtime={{
          tone: "ready",
          label: "Shared Core ready",
          detail: "Contract 0.1.0 is available to the Web client.",
        }}
        safeArea={{ top: 0, right: 0, bottom: 0, left: 0 }}
        section="identity"
        slugEdit={createProfileSlugViewState("0x0sky", "rain", false, {
          kind: "rejected",
          reason: "unavailable",
        })}
        onSlugSubmit={onSlugSubmit}
      />,
    );

    expect(
      screen.getByText("That address belongs to another Bond."),
    ).toBeVisible();
  });

  it("manages connected and unconnected providers on one screen", () => {
    const onDisconnectProvider = vi.fn();
    renderView({
      section: "identity",
      editing: true,
      connectedProviders: [{ provider: "telegram", handle: "zerosky" }],
      onDisconnectProvider,
    });

    fireEvent.click(screen.getByRole("button", { name: "Add a provider" }));

    expect(
      screen.getByRole("heading", { name: "Connected services" }),
    ).toBeVisible();
    expect(screen.getByText("Connected")).toBeVisible();
    expect(screen.getAllByText("Not connected")).toHaveLength(2);
    // Connected: reachable and detachable. Unconnected: connectable.
    expect(screen.getByRole("link", { name: "Open Telegram" })).toBeVisible();
    expect(
      screen.queryByRole("link", { name: "Connect Telegram" }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Connect Discord" })).toBeVisible();
    expect(screen.getByRole("link", { name: "Connect GitHub" })).toBeVisible();

    fireEvent.click(
      screen.getByRole("button", {
        name: "Disconnect Telegram from this Bond",
      }),
    );

    expect(onDisconnectProvider).toHaveBeenCalledExactlyOnceWith("telegram");
  });

  it("says a disconnect never reaches the external account", () => {
    renderView({
      section: "identity",
      editing: true,
      connectedProviders: [{ provider: "telegram" }],
    });

    fireEvent.click(screen.getByRole("button", { name: "Add a provider" }));

    expect(
      screen.getByText(/never deletes the account on the provider/),
    ).toBeVisible();
  });

  it("presents the settings dock and sign-out in Ukrainian", () => {
    chooseLocale("uk-UA");
    const onLogout = vi.fn();
    renderView({ section: "settings", onLogout });
    const back = () =>
      fireEvent.click(screen.getByRole("button", { name: "Назад" }));

    expect(screen.getByRole("heading", { name: "Налаштування" })).toBeVisible();
    // Every row says what it is set to before it is opened.
    expect(
      screen.getByRole("button", { name: /^Графіка\s*Автоматично · 3D$/ }),
    ).toBeVisible();
    expect(
      screen.getByText(/не змінює стан Bond, BondChain чи спільного Core/),
    ).toBeVisible();

    openSetting(/^Графіка/);
    expect(screen.getByRole("heading", { name: "Графіка" })).toBeVisible();
    expect(screen.getByText("Вигляд")).toBeVisible();
    expect(screen.getByRole("slider", { name: "Вигляд" })).toHaveAttribute(
      "aria-valuetext",
      "Автоматично",
    );
    expect(screen.getByText("Глибина")).toBeVisible();
    expect(screen.getByText("Піднімати будівлі при наближенні")).toBeVisible();
    expect(screen.getByRole("radio", { name: /^3D/ })).toBeChecked();
    back();

    openSetting(/^Про 0x1/);
    const about = screen.getByRole("list", { name: "Про 0x1" });
    expect(about).toHaveTextContent("хост браузера");
    expect(about).toHaveTextContent("Спільний Core готовий");
    expect(about).toHaveTextContent("0.1.0");
    back();

    openSetting(/^Безпека/);
    fireEvent.click(screen.getByRole("button", { name: "Вийти" }));
    expect(onLogout).toHaveBeenCalledOnce();
  });

  it("lists what every setting is on, and opens each on a screen of its own", () => {
    const { container } = renderView({ section: "settings" });

    const list = screen.getByRole("list", { name: "Settings" });
    expect(
      within(list)
        .getAllByRole("button")
        .map((row) => row.textContent),
    ).toEqual([
      "GeneralAuto",
      "GraphicsAuto · 3D",
      "NoticesNone",
      "Connected services",
      "About 0x10.1.0",
    ]);

    openSetting(/^General/);
    expect(dock(container)).toHaveAttribute("data-screen", "general");
    expect(screen.getByRole("group", { name: "Language" })).toBeVisible();
    // Back leads to the list it was opened from, not out of Settings.
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(dock(container)).toHaveAttribute("data-screen", "settings");
  });

  it("opens the Bond's own screen from the head of Settings", () => {
    const onNavigate = vi.fn();
    renderView({ section: "settings", onNavigate });

    fireEvent.click(screen.getByRole("link", { name: /^0x0sky/ }));

    expect(onNavigate).toHaveBeenCalledExactlyOnceWith("/identity");
  });

  it("presents appearance on the settings route and persists it locally", () => {
    const { container } = renderView({ section: "settings" });

    expect(screen.getByRole("heading", { name: "Settings" })).toBeVisible();
    openSetting(/^Graphics/);
    const appearance = screen.getByRole("slider", { name: "Appearance" });
    expect(appearance).toHaveValue("1");
    expect(appearance).toHaveAttribute("aria-valuetext", "Auto");

    fireEvent.change(appearance, { target: { value: "0" } });

    expect(appearance).toHaveValue("0");
    expect(appearance).toHaveAttribute("aria-valuetext", "Light");
    expect(container.querySelector(".authenticated-map-home")).toHaveAttribute(
      "data-theme",
      "light",
    );
    expect(window.localStorage.getItem("nilx-one.interface.appearance")).toBe(
      "light",
    );
  });

  it("restores the Depth radio selector and persists the dimension", () => {
    renderView({ section: "settings" });
    openSetting(/^Graphics/);

    expect(screen.queryByRole("slider", { name: "Depth" })).toBeNull();
    expect(screen.getByRole("radio", { name: /^3D/ })).toBeChecked();

    fireEvent.click(screen.getByRole("radio", { name: /^2D/ }));

    expect(screen.getByRole("radio", { name: /^2D/ })).toBeChecked();
    expect(window.localStorage.getItem("nilx-one.interface.dimension")).toBe(
      "flat",
    );
  });

  it.each(["0", "1"])(
    "closes settings and starts xPing's courier offer for stop %s",
    (value) => {
      const onNavigate = vi.fn();
      const pending = () => new Promise<never>(() => undefined);
      const { container } = renderView({
        section: "settings",
        onNavigate,
        findItems: { picksUp: vi.fn(async () => true) },
        committedAwards: {
          commitAwards: vi.fn(pending),
          readClaims: vi.fn(pending),
        },
      });
      openSetting(/^Finds/);
      fireEvent.change(screen.getByRole("slider", { name: "Pick up" }), {
        target: { value },
      });
      expect(onNavigate).toHaveBeenCalledExactlyOnceWith("/");
      expect(container.querySelector(".courier-offer")).not.toBeNull();
      expect(window.localStorage.getItem("nilx-one.finds.pickup")).toBeNull();
    },
  );

  it("returns to pickup settings and scrolls the new panel after Not interested", async () => {
    vi.useFakeTimers();
    const mapRenderer = renderer();
    const pending = () => new Promise<never>(() => undefined);
    const committedAwards = {
      commitAwards: vi.fn(pending),
      readClaims: vi.fn(pending),
    };
    const findItems = { picksUp: vi.fn(async () => true) };
    const navigated = vi.fn();
    window.localStorage.setItem("nilx-one.finds.pickup", "rare,legendary");
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
      function (this: HTMLElement) {
        return {
          x: 0,
          y: this.id === "pickup-settings" ? 600 : 100,
          top: this.id === "pickup-settings" ? 600 : 100,
          left: 0,
          right: 0,
          bottom: 0,
          width: 0,
          height: 0,
          toJSON: () => ({}),
        };
      },
    );
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(100);
    function Harness() {
      const [section, setSection] = useState<ShellSection>("settings");
      return (
        <AuthenticatedMapHomeView
          hostLabel="browser host"
          pubDress="0x0sky"
          avaiaPubDress="x0skai"
          renderer={mapRenderer}
          geolocation={UNSUPPORTED_GEOLOCATION_DOUBLE}
          runtime={{
            tone: "ready",
            label: "Shared Core ready",
            detail: "Contract 0.1.0",
          }}
          safeArea={{ top: 0, right: 0, bottom: 0, left: 0 }}
          section={section}
          findItems={findItems}
          committedAwards={committedAwards}
          onNavigate={(route) => {
            navigated(route);
            setSection(route === "/settings" ? "settings" : "world");
          }}
        />
      );
    }
    const { container } = render(<Harness />);
    openSetting(/^Finds/);
    fireEvent.change(screen.getByRole("slider", { name: "Pick up" }), {
      target: { value: "0" },
    });
    expect(navigated).toHaveBeenLastCalledWith("/");
    fireEvent.click(screen.getByRole("button", { name: "Not interested" }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(container.querySelector(".courier-offer")).toBeNull();
    expect(navigated).toHaveBeenLastCalledWith("/settings");
    const slider = screen.getByRole("slider", { name: "Pick up" });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(420);
    });
    expect(slider.closest(".bond-dock__scroll")?.scrollTop).toBe(500);
    expect(slider).toHaveFocus();
    expect(slider).toHaveValue("2");
    expect(window.localStorage.getItem("nilx-one.finds.pickup")).toBe(
      "rare,legendary",
    );
  });

  it("drops the pickup return when that settings visit has no pickup panel", async () => {
    vi.useFakeTimers();
    const mapRenderer = renderer();
    const pending = () => new Promise<never>(() => undefined);
    const committedAwards = {
      commitAwards: vi.fn(pending),
      readClaims: vi.fn(pending),
    };
    const findItems = { picksUp: vi.fn(async () => true) };
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
      function (this: HTMLElement) {
        return {
          x: 0,
          y: this.id === "pickup-settings" ? 600 : 100,
          top: this.id === "pickup-settings" ? 600 : 100,
          left: 0,
          right: 0,
          bottom: 0,
          width: 0,
          height: 0,
          toJSON: () => ({}),
        };
      },
    );
    let goTo: (section: ShellSection) => void = () => undefined;
    let showPickup: (shown: boolean) => void = () => undefined;
    function Harness() {
      const [section, setSection] = useState<ShellSection>("settings");
      const [withPickup, setWithPickup] = useState(true);
      goTo = setSection;
      showPickup = setWithPickup;
      return (
        <AuthenticatedMapHomeView
          hostLabel="browser host"
          pubDress="0x0sky"
          avaiaPubDress="x0skai"
          renderer={mapRenderer}
          geolocation={UNSUPPORTED_GEOLOCATION_DOUBLE}
          runtime={{
            tone: "ready",
            label: "Shared Core ready",
            detail: "Contract 0.1.0",
          }}
          safeArea={{ top: 0, right: 0, bottom: 0, left: 0 }}
          section={section}
          {...(withPickup ? { findItems } : {})}
          committedAwards={committedAwards}
          onNavigate={(route) => {
            // The return lands on a settings screen without the pickup panel.
            if (route === "/settings") setWithPickup(false);
            setSection(route === "/settings" ? "settings" : "world");
          }}
        />
      );
    }
    render(<Harness />);
    openSetting(/^Finds/);
    fireEvent.change(screen.getByRole("slider", { name: "Pick up" }), {
      target: { value: "0" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Not interested" }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(screen.queryByRole("slider", { name: "Pick up" })).toBeNull();
    act(() => goTo("world"));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(420);
    });
    act(() => {
      showPickup(true);
      goTo("settings");
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(420);
    });
    const slider = screen.getByRole("slider", { name: "Pick up" });
    expect(slider.closest(".bond-dock__scroll")?.scrollTop).toBe(0);
    expect(slider).not.toHaveFocus();
  });

  it("offers sound on the settings route and keeps the choice on this device", () => {
    const sound = soundDouble();
    const { container } = renderView({ section: "settings", sound });
    openSetting(/^Sound and voices/);

    // The header must be a fixed sibling of the clipped scroll viewport;
    // the sound sliders never belong to the header's paint surface.
    const header = container.querySelector(".bond-dock__detail-header");
    const scroller = container.querySelector(
      ".bond-dock__detail > .bond-dock__scroll",
    );
    expect(header?.nextElementSibling).toBe(scroller);
    expect(scroller).toContainElement(
      screen.getByRole("group", { name: "Sound" }),
    );
    expect(header).not.toContainElement(
      screen.getByRole("group", { name: "Sound" }),
    );
    expect(screen.getByRole("group", { name: "Sound" })).toBeVisible();
    const soundLevel = screen.getByRole("slider", { name: "Sound" });
    expect(soundLevel).toHaveValue("1");
    expect(soundLevel).toHaveAttribute("aria-valuetext", "Effects");

    fireEvent.change(soundLevel, { target: { value: "0" } });
    expect(soundLevel).toHaveAttribute("aria-valuetext", "Effects and world");

    expect(window.localStorage.getItem("nilx-one.interface.sound")).toBe("all");
    // Character voices default to cutscenes: the middle of three stops.
    const voices = screen.getByRole("slider", { name: /Character voices/ });
    expect(voices).toHaveValue("1");
    expect(voices).toHaveAttribute("aria-valuetext", "Cutscenes");
    fireEvent.change(voices, { target: { value: "0" } });
    expect(window.localStorage.getItem("nilx-one.interface.voice")).toBe("all");
    expect(voices).toHaveAttribute("aria-valuetext", "Everything");
    // The choice is the gesture a browser opens audio from, so the host is
    // told at once and the person hears what they turned on.
    expect(sound.setEnabled).toHaveBeenCalledWith(true);
    expect(sound.play).toHaveBeenCalledWith("tap");
  });

  it("rests character voices at off, and waits, while sound itself is off", () => {
    window.localStorage.setItem("nilx-one.interface.sound", "off");
    window.localStorage.setItem("nilx-one.interface.voice", "all");
    renderView({ section: "settings", sound: soundDouble() });
    openSetting(/^Sound and voices/);
    const voices = screen.getByRole("slider", { name: /Character voices/ });
    expect(voices).toBeDisabled();
    expect(voices).toHaveValue("2");
    // The stored choice is kept for when sound comes back.
    expect(window.localStorage.getItem("nilx-one.interface.voice")).toBe("all");
  });

  it("offers no sound choice on a host that cannot make one", () => {
    renderView({
      section: "settings",
      sound: { ...soundDouble(), supported: false },
    });
    expect(
      screen.queryByRole("button", { name: /^Sound and voices/ }),
    ).toBeNull();
  });

  it("hears the world in view only once the person asks for it", async () => {
    const sound = soundDouble();
    renderView({ sound });
    await act(async () => undefined);
    expect(sound.setAmbience).not.toHaveBeenCalledWith(
      expect.objectContaining({ presence: expect.any(Number) }),
    );

    window.localStorage.setItem("nilx-one.interface.sound", "all");
    cleanup();
    renderView({ sound });
    await act(async () => undefined);
    expect(sound.setAmbience).toHaveBeenCalledWith(
      expect.objectContaining({ presence: expect.any(Number) }),
    );
  });

  it("resolves the appearance before the renderer paints its first style", () => {
    window.localStorage.setItem("nilx-one.interface.appearance", "dark");
    const mapRenderer = renderer();

    renderView({ mapRenderer });

    expect(mapRenderer.setAppearance).toHaveBeenCalledWith("dark");

    const [appearanceCall] = vi.mocked(mapRenderer.setAppearance).mock
      .invocationCallOrder;
    const [mountCall] = vi.mocked(mapRenderer.mount).mock.invocationCallOrder;
    expect(appearanceCall).toBeDefined();
    expect(mountCall).toBeDefined();
    expect(appearanceCall ?? 0).toBeLessThan(mountCall ?? 0);
  });

  // A device that never asked for dark must not be given it. The world opens
  // in the same light the sign-in surface was painted in.
  it("opens light when neither a choice nor the device asks for dark", () => {
    const mapRenderer = renderer();

    const { container } = renderView({ mapRenderer });

    expect(mapRenderer.setAppearance).toHaveBeenCalledWith("light");
    expect(container.querySelector(".authenticated-map-home")).toHaveAttribute(
      "data-theme",
      "light",
    );
  });

  it("forwards an appearance change as renderer presentation state", () => {
    const mapRenderer = renderer();

    renderView({ mapRenderer, section: "settings" });
    openSetting(/^Graphics/);
    fireEvent.change(screen.getByRole("slider", { name: "Appearance" }), {
      target: { value: "0" },
    });

    expect(mapRenderer.setAppearance).toHaveBeenLastCalledWith("light");
    expect(mapRenderer.mount).toHaveBeenCalledOnce();
    expect(mapRenderer.unmount).not.toHaveBeenCalled();
  });

  it("covers a technically ready renderer until its opening scene has painted", async () => {
    const mapRenderer = renderer();
    let reveal: (() => void) | undefined;
    mapRenderer.whenSceneReady = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          reveal = resolve;
        }),
    );
    const { container } = renderView({ mapRenderer });
    expect(screen.getByText("Preparing your view of the world…")).toBeVisible();
    const status = container.querySelector(".dock-header p");
    expect(status).toHaveTextContent(/^Waking up…$/);
    expect(screen.queryByRole("group", { name: "Camera mode" })).toBeNull();
    await vi.waitFor(() => expect(reveal).toBeDefined());
    await act(async () => reveal!());
    expect(screen.queryByText("Preparing your view of the world…")).toBeNull();
    // No service to be in step with here, so it does not claim a sync.
    expect(status).toHaveTextContent(/^Online · Ready to play$/);
    expect(container.querySelector("[data-world-ready=true]")).not.toBeNull();
  });

  it("keeps a rendering map free of status chrome", () => {
    renderView({ mapRenderer: renderer({ kind: "ready" }) });

    expect(screen.queryByText("Map unavailable")).not.toBeInTheDocument();
    expect(screen.queryByText("Loading map")).not.toBeInTheDocument();
  });

  it("shows a renderer failure on the covered world instead of endless preparation", () => {
    const mapRenderer = renderer({
      kind: "unavailable",
      reason: "webgl-context-lost",
    });
    mapRenderer.whenSceneReady = vi.fn();
    const { container } = renderView({ mapRenderer });
    const cover = container.querySelector<HTMLElement>(
      ".authenticated-map-home__startup",
    )!;
    expect(
      within(cover).getByText("This browser dropped the map's WebGL context."),
    ).toBeVisible();
    expect(
      within(cover).queryByText("Preparing your view of the world…"),
    ).toBeNull();
    expect(mapRenderer.whenSceneReady).not.toHaveBeenCalled();
  });

  it.each([
    [
      "style-load-failed",
      "The versioned self-hosted map style is not published yet.",
    ],
    [
      "basemap-load-failed",
      "The versioned self-hosted basemap archive could not be read.",
    ],
    [
      "renderer-init-failed",
      "The map renderer could not be created on this client.",
    ],
    [
      "first-paint-timeout",
      "The map style loaded, but the renderer never drew a first frame.",
    ],
    [
      "webgl-unavailable",
      "This browser could not create the WebGL2 context the map needs.",
    ],
  ])("names a %s failure instead of showing an empty map", (reason, detail) => {
    renderView({ mapRenderer: renderer({ kind: "unavailable", reason }) });

    expect(screen.getByText("Map unavailable")).toBeVisible();
    expect(screen.getByText(detail)).toBeVisible();
  });

  it("reports renderer status through the toast stack, never the Dock", () => {
    const { container } = renderView({
      mapRenderer: renderer({ kind: "loading" }),
    });

    const toasts = container.querySelector<HTMLElement>(".app-shell__toasts");
    expect(toasts).not.toBeNull();
    expect(
      within(toasts as HTMLElement).getByText("Loading map"),
    ).toBeVisible();
    expect(within(dock(container)).queryByText("Loading map")).toBeNull();
  });

  it("subscribes to renderer status so a late failure still surfaces", () => {
    const mapRenderer = renderer({ kind: "loading" });

    renderView({ mapRenderer });

    expect(mapRenderer.subscribe).toHaveBeenCalledOnce();
    expect(screen.getByText("Loading map")).toBeVisible();
  });

  it("ends the session from the Security screen", () => {
    const onLogout = vi.fn();
    renderView({ section: "settings", onLogout });

    openSetting(/^Security/);
    fireEvent.click(screen.getByRole("button", { name: "Sign out" }));

    expect(onLogout).toHaveBeenCalledOnce();
  });

  it("offers no Security screen where the session cannot be ended from inside", () => {
    renderView({ section: "settings" });
    expect(screen.queryByRole("button", { name: /^Security/ })).toBeNull();
  });

  it("says in About what this world runs on", () => {
    renderView({ section: "settings" });

    openSetting(/^About 0x1/);

    const about = screen.getByRole("list", { name: "About 0x1" });
    expect(about).toHaveTextContent("Shared Core ready");
    expect(about).toHaveTextContent("Contract0.1.0");
    expect(about).toHaveTextContent("browser host");
  });

  it("keeps an unread notice behind the bell until it is put away", () => {
    renderView({
      mapRenderer: renderer({
        kind: "unavailable",
        reason: "webgl-unavailable",
      }),
    });

    fireEvent.click(screen.getByRole("button", { name: "Notices: 1" }));

    expect(screen.getByRole("heading", { name: "Notices" })).toBeVisible();
    expect(screen.getAllByText("Map unavailable").length).toBeGreaterThan(0);
  });

  it("recenters through the host capability instead of a browser API", async () => {
    const mapRenderer = renderer();
    const geolocation = createGeolocationDouble({ position: observation() });

    renderView({ mapRenderer, geolocation });
    await screen.findByRole("button", { name: "Map centred on this device" });

    // The observation reaches the renderer as presentation geometry; the
    // renderer was never asked to acquire it.
    expect(mapRenderer.setObservedPosition).toHaveBeenCalledWith({
      center: [30.5234, 50.4501],
      accuracyMeters: 24,
    });
    expect(mapRenderer.setCamera).toHaveBeenCalledWith(
      expect.objectContaining({ zoom: 18.5 }),
      expect.objectContaining({ motion: "flight" }),
    );
    const beforeRecenter = vi.mocked(mapRenderer.setCamera).mock.calls.length;
    expect(geolocation.requestPosition).toHaveBeenCalledOnce();

    fireEvent.click(
      screen.getByRole("button", { name: "Map centred on this device" }),
    );

    // Recentering reuses the observation it already holds.
    expect(geolocation.requestPosition).toHaveBeenCalledOnce();
    expect(vi.mocked(mapRenderer.setCamera).mock.calls.length).toBeGreaterThan(
      beforeRecenter,
    );
    // The country-to-Bond flight is an opening event, never the action
    // attached to an ordinary recenter button.
    expect(
      vi.mocked(mapRenderer.setCamera).mock.lastCall?.[1]?.motion,
    ).not.toBe("flight");
    expect(
      screen.getByText("Map camera focused near this device."),
    ).toBeInTheDocument();
  });

  it("starts in Isometric mode and offers independent Free and Follow", async () => {
    const mapRenderer = renderer();
    renderView({
      mapRenderer,
      geolocation: createGeolocationDouble({ position: observation() }),
    });

    const modes = await screen.findByRole("group", { name: "Camera mode" });
    const follow = within(modes).getByRole("button", { name: "Follow" });
    const free = within(modes).getByRole("button", { name: "Free" });
    const isometric = within(modes).getByRole("button", { name: "Isometric" });
    expect(isometric).toHaveAttribute("aria-pressed", "true");
    expect(follow).toHaveAttribute("aria-pressed", "false");
    expect(free).toHaveAttribute("aria-pressed", "false");

    fireEvent.click(free);
    expect(free).toHaveAttribute("aria-pressed", "true");
    expect(follow).toHaveAttribute("aria-pressed", "false");

    fireEvent.click(follow);
    expect(follow).toHaveAttribute("aria-pressed", "true");
    expect(free).toHaveAttribute("aria-pressed", "false");
  });

  it("offers independent Follow, Isometric and Free buttons", async () => {
    rememberWorld("0x0sky", { avaia: { ...observation(), bearingDeg: 120 } });
    const mapRenderer = createMapRendererDouble({ kind: "ready" });
    renderView({
      mapRenderer,
      geolocation: createGeolocationDouble({ position: observation() }),
      avatarChoice: createAvatarChoiceViewState("kai-study", undefined),
    });
    const modes = await screen.findByRole("group", { name: "Camera mode" });
    await act(async () => Promise.resolve());
    const follow = within(modes).getByRole("button", { name: "Follow" });
    const isometric = within(modes).getByRole("button", { name: "Isometric" });
    const free = within(modes).getByRole("button", { name: "Free" });
    const slot = () => modes.style.getPropertyValue("--camera-mode-index");
    expect(isometric).toHaveAttribute("aria-pressed", "true");
    expect(slot()).toBe("1");
    fireEvent.click(follow);
    expect(follow).toHaveAttribute("aria-pressed", "true");
    expect(slot()).toBe("0");
    fireEvent.click(isometric);
    expect(slot()).toBe("1");
    expect(isometric).toHaveAttribute("aria-pressed", "true");
    expect(follow).toHaveAttribute("aria-pressed", "false");
    expect(free).toHaveAttribute("aria-pressed", "false");
    expect(mapRenderer.getCamera()).toMatchObject({ bearing: 45, pitch: 50 });
    fireEvent.click(free);
    expect(slot()).toBe("2");
    expect(free).toHaveAttribute("aria-pressed", "true");
    expect(isometric).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(follow);
    expect(slot()).toBe("0");
    expect(follow).toHaveAttribute("aria-pressed", "true");
    expect(isometric).toHaveAttribute("aria-pressed", "false");
    expect(mapRenderer.getCamera()).toMatchObject({ bearing: 120, pitch: 60 });
  });

  it("cycles camera distance from repeated presses of the visible mode buttons", async () => {
    rememberWorld("0x0sky", { avaia: { ...observation(), bearingDeg: 0 } });
    const mapRenderer = createMapRendererDouble({ kind: "ready" });
    renderView({
      mapRenderer,
      geolocation: createGeolocationDouble({ position: observation() }),
      avatarChoice: createAvatarChoiceViewState("kai-study", undefined),
    });
    await screen.findByRole("button", { name: "Map centred on this device" });
    await act(async () => Promise.resolve());
    const follow = screen.getByRole("button", { name: "Follow" });
    const free = screen.getByRole("button", { name: "Free" });
    for (const zoom of [21.5, 21, 20.5, 21.5]) {
      fireEvent.click(follow);
      expect(mapRenderer.getCamera().zoom).toBe(zoom);
      expect(follow).toHaveAttribute("aria-pressed", "true");
    }
    for (const zoom of [20.5, 19.5, 18.5, 19.5, 20.5, 21.5]) {
      fireEvent.click(free);
      expect(mapRenderer.getCamera().zoom).toBe(zoom);
      expect(free).toHaveAttribute("aria-pressed", "true");
    }
  });

  it("tracks the Bond's next fix without needing a rendered avatar", async () => {
    const mapRenderer = renderer();
    const geolocation = createGeolocationDouble({ position: observation() });
    const unconfiguredAvaia = createAvaiaSetupViewState({
      load: { kind: "unsupported" },
      pending: false,
      fallbackAddress: "x0skai",
    });
    renderView({
      mapRenderer,
      geolocation,
      avaiaSetup: { ...unconfiguredAvaia, configuration: "unconfigured" },
    });
    await screen.findByRole("button", { name: "Map centred on this device" });
    expect(screen.getByRole("button", { name: "Isometric" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );

    const next = observation({ longitude: 30.5334 });
    act(() => geolocation.publish({ kind: "observed", position: next }));
    await vi.waitFor(() => {
      const target = isometricCamera(mapRenderer.getCamera(), {
        ...next,
        bearingDeg: 0,
      });
      const actual = mapRenderer.getCamera();
      expect(actual.center[0]).toBeCloseTo(target.center[0], 6);
      expect(actual.bearing).toBe(45);
    });
    expect(mapRenderer.avatars?.upsert).not.toHaveBeenCalled();
  });

  it("tracks an Avaia with no independent stance using the observed device position", async () => {
    const mapRenderer = renderer();
    const geolocation = createGeolocationDouble({ position: observation() });
    renderView({ mapRenderer, geolocation });
    await screen.findByRole("button", { name: "Map centred on this device" });
    expect(screen.getByRole("button", { name: "Isometric" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );

    const next = observation({ longitude: 30.5334 });
    act(() => geolocation.publish({ kind: "observed", position: next }));
    await vi.waitFor(() => {
      const target = isometricCamera(mapRenderer.getCamera(), {
        ...next,
        bearingDeg: 0,
      });
      expect(mapRenderer.getCamera().center[0]).toBeCloseTo(
        target.center[0],
        6,
      );
      expect(mapRenderer.getCamera().bearing).toBe(45);
    });
    expect(mapRenderer.avatars?.upsert).toHaveBeenLastCalledWith(
      expect.objectContaining({
        id: "avaia",
        modelId: "avaia",
        lngLat: [next.longitude, next.latitude],
      }),
    );
  });

  it("opens on a readable manual identity rather than a distant marker", async () => {
    const mapRenderer = renderer();
    const declared = { longitude: 30.563, latitude: 50.4265 };
    renderView({
      mapRenderer,
      geolocation: createDeclaredGeolocation(declared),
    });
    await vi.waitFor(() => expect(mapRenderer.setCamera).toHaveBeenCalled());
    const [camera, options] =
      vi.mocked(mapRenderer.setCamera).mock.lastCall ?? [];
    expect(camera?.center).toEqual(
      isometricCamera(camera!, { ...declared, bearingDeg: 0 }).center,
    );
    expect(camera?.zoom).toBeGreaterThan(MAP_BODY_HANDOVER_ZOOM);
    expect(options?.motion).toBe("flight");
  });

  it("opens a coarse GPS location wide enough to include its uncertainty", async () => {
    const mapRenderer = renderer();
    const coarse = { ...observation(), accuracyMeters: 525 };
    renderView({
      mapRenderer,
      geolocation: createGeolocationDouble({ position: coarse }),
    });
    await vi.waitFor(() => expect(mapRenderer.setCamera).toHaveBeenCalled());
    const [camera] = vi.mocked(mapRenderer.setCamera).mock.lastCall ?? [];
    expect(camera?.center).toEqual(
      isometricCamera(camera!, { ...coarse, bearingDeg: 0 }).center,
    );
    expect(camera?.zoom).toBeLessThan(MAP_BODY_HANDOVER_ZOOM);
    expect(camera?.zoom).toBeGreaterThan(MAP_SCALE_ZOOM.neighborhood);
  });

  it("reframes a remembered GPS point when the current fix is much less accurate", async () => {
    const near = { longitude: 30.5234, latitude: 50.4501 };
    rememberWorld("0x0sky", { bond: near });
    const mapRenderer = renderer();
    renderView({
      mapRenderer,
      geolocation: createGeolocationDouble({
        position: { ...observation(), ...near, accuracyMeters: 525 },
      }),
    });

    await vi.waitFor(() =>
      expect(
        vi.mocked(mapRenderer.setCamera).mock.calls.length,
      ).toBeGreaterThanOrEqual(2),
    );
    const calls = vi.mocked(mapRenderer.setCamera).mock.calls;
    expect(calls[0]?.[0].center).toEqual(
      isometricCamera(calls[0]![0], { ...near, bearingDeg: 0 }).center,
    );
    expect(calls[0]?.[0].zoom).toBe(18.5);
    expect(calls.some(([camera]) => camera.zoom < 16)).toBe(true);
    const lastCamera = calls.at(-1)?.[0];
    expect(lastCamera?.center).toEqual(
      isometricCamera(lastCamera!, { ...near, bearingDeg: 0 }).center,
    );
  });

  it("frames Avaia's remembered home rather than treating coarse Bond GPS as her accuracy", async () => {
    const avaia = { longitude: 30.61, latitude: 50.48, bearingDeg: 0 };
    rememberWorld("0x0sky", { avaia });
    const mapRenderer = renderer();
    renderView({
      mapRenderer,
      geolocation: createGeolocationDouble({
        position: { ...observation(), accuracyMeters: 525 },
      }),
    });

    await vi.waitFor(() => expect(mapRenderer.setCamera).toHaveBeenCalled());
    await act(async () => Promise.resolve());
    const [camera] = vi.mocked(mapRenderer.setCamera).mock.lastCall ?? [];
    expect(camera?.center).toEqual(isometricCamera(camera!, avaia).center);
    expect(camera?.zoom).toBeGreaterThan(MAP_BODY_HANDOVER_ZOOM);
  });

  // Focusing an identity is the moment a person expects to see somebody. A
  // body is drawn at true human height, never larger than life, so this covers
  // the whole path: the camera arrives close enough to read it, and it
  // withdraws again when the world pulls back to where an observation is a
  // place rather than a person.
  it("draws a readable body at close range and withdraws it when the world pulls back", async () => {
    const mapRenderer = createMapRendererDouble({ kind: "ready" });

    renderView({
      mapRenderer,
      geolocation: createGeolocationDouble({ position: observation() }),
      avatarChoice: createAvatarChoiceViewState("kai-study", undefined),
    });
    await screen.findByRole("button", { name: "Map centred on this device" });

    const upsert = vi.mocked(mapRenderer.avatars!.upsert);
    expect(upsert).toHaveBeenCalled();

    act(() => {
      mapRenderer.moveCamera(
        { ...mapRenderer.getCamera(), zoom: MAP_BODY_HANDOVER_ZOOM },
        true,
      );
    });

    const close = upsert.mock.lastCall?.[0];
    expect(close).toMatchObject({ visible: true, scale: 1 });

    // The preceding map gesture leaves only the active mode chip visible.
    fireEvent.click(screen.getByRole("button", { name: "Isometric" }));
    fireEvent.click(screen.getByRole("button", { name: "Free" }));
    act(() => {
      mapRenderer.moveCamera(
        { ...mapRenderer.getCamera(), zoom: MAP_SCALE_ZOOM.city },
        true,
      );
    });

    expect(upsert.mock.lastCall?.[0].visible).toBe(false);
    // Pulling back hides the body; it does not throw the loaded study away.
    expect(vi.mocked(mapRenderer.avatars!.remove)).not.toHaveBeenCalled();
  });

  // Authentication starts with the Avaia at the wheel, in the study its Bond's
  // choice gives it, so the first body is drawn without waiting for a
  // presentation handover to repair which identity the world is drawing.
  it("draws the Avaia's study immediately after authentication", async () => {
    const mapRenderer = createMapRendererDouble({ kind: "ready" });

    renderView({
      mapRenderer,
      geolocation: createGeolocationDouble({ position: observation() }),
      avatarChoice: createAvatarChoiceViewState("kai-study", undefined),
      avaiaAvailability: "unavailable",
    });
    await screen.findByRole("button", { name: "Map centred on this device" });

    const drawn = vi
      .mocked(mapRenderer.avatars!.upsert)
      .mock.calls.map(([handle]) => handle);
    expect(new Set(drawn.map((handle) => handle.id))).toEqual(
      new Set(["avaia"]),
    );
    expect(drawn.at(-1)?.modelId).toBe("avaia");
  });

  // Handing the wheel over and back hides each body in turn instead of
  // removing it, so neither study is fetched and cloned again on return.
  it("hides the body that left the seat instead of removing it", async () => {
    vi.useFakeTimers();
    const mapRenderer = createMapRendererDouble({ kind: "ready" });

    renderView({
      mapRenderer,
      geolocation: createGeolocationDouble({ position: observation() }),
      avatarChoice: createAvatarChoiceViewState("kai-study", undefined),
      avaiaAvailability: "ready",
    });
    await vi.waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Map centred on this device" }),
      ).toBeVisible(),
    );
    act(() => {
      mapRenderer.moveCamera(
        { ...mapRenderer.getCamera(), zoom: MAP_BODY_HANDOVER_ZOOM },
        true,
      );
    });

    const upsert = vi.mocked(mapRenderer.avatars!.upsert);
    const last = (id: string) =>
      upsert.mock.calls.map(([handle]) => handle).findLast((h) => h.id === id);

    fireEvent.click(
      screen.getByRole("button", { name: "Take the wheel as 0x0sky" }),
    );
    act(() => vi.advanceTimersByTime(2_000));
    expect(last("bond")?.visible).toBe(true);
    expect(last("avaia")?.visible).toBe(false);

    fireEvent.click(
      screen.getByRole("button", { name: "Hand the wheel to x0skai" }),
    );
    act(() => vi.advanceTimersByTime(2_000));
    expect(last("avaia")?.visible).toBe(true);
    expect(last("bond")?.visible).toBe(false);

    expect(vi.mocked(mapRenderer.avatars!.remove)).not.toHaveBeenCalled();
  });

  it("settles the leaving body before the arriving one, rather than swapping", async () => {
    // The avatar effect has an unrelated ambient interval. With real timers,
    // its queued callback can land after mockClear() but before React commits
    // the click-driven handover effect, making an ambient clip look like the
    // first post-click handover draw. Own the clock here instead of racing it.
    vi.useFakeTimers();
    const mapRenderer = createMapRendererDouble({ kind: "ready" });

    renderView({
      mapRenderer,
      geolocation: createGeolocationDouble({ position: observation() }),
      avatarChoice: createAvatarChoiceViewState("kai-study", undefined),
      avaiaAvailability: "ready",
    });
    await vi.waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Map centred on this device" }),
      ).toBeVisible(),
    );

    const upsert = vi.mocked(mapRenderer.avatars!.upsert);
    upsert.mockClear();

    fireEvent.click(
      screen.getByRole("button", { name: "Take the wheel as 0x0sky" }),
    );

    // The Avaia does not blink away: it settles first, and only then does the
    // Bond come out and wake on the world.
    const first = upsert.mock.calls[0]?.[0];
    expect(first).toMatchObject({ id: "avaia", clipId: "quiesce" });
    expect(first?.clipPhase).toBeLessThan(1);
  });

  // Far out the body is gone and the card is what is left, so it has to carry
  // the same study — the identity at the wheel, not the one spectating.
  it("gives the card the study of whoever is at the wheel", async () => {
    const mapRenderer = createMapRendererDouble({ kind: "ready" });

    renderView({
      mapRenderer,
      geolocation: createGeolocationDouble({ position: observation() }),
      avatarChoice: createAvatarChoiceViewState("kai-study", undefined),
      avaiaAvailability: "ready",
    });
    await screen.findByRole("button", { name: "Map centred on this device" });

    const label = vi.mocked(mapRenderer.setObservedPositionLabel).mock
      .lastCall?.[0];
    const drawn = vi.mocked(mapRenderer.avatars!.upsert).mock.lastCall?.[0]
      .modelId;

    expect(label).toMatchObject({ title: "x0skai", detail: "This device" });
    expect(label?.avatarUrl).toBe(avatarPreviewUrl(drawn!));
    expect(drawn).toBe("avaia");
  });

  // The card names whoever took the wheel — an Avaia that hands back to its
  // Bond is spectating, and the marker it left behind must say so too.
  it("renames the card to the Bond once it takes the wheel", async () => {
    const mapRenderer = createMapRendererDouble({ kind: "ready" });

    renderView({
      mapRenderer,
      geolocation: createGeolocationDouble({ position: observation() }),
      avatarChoice: createAvatarChoiceViewState("kai-study", undefined),
      avaiaAvailability: "ready",
    });
    await screen.findByRole("button", { name: "Map centred on this device" });

    fireEvent.click(
      screen.getByRole("button", { name: "Take the wheel as 0x0sky" }),
    );

    const label = vi.mocked(mapRenderer.setObservedPositionLabel).mock
      .lastCall?.[0];
    expect(label).toMatchObject({ title: "0x0sky", detail: "This device" });
  });

  describe("Bond manual map navigation", () => {
    it("routes a map tap to the manually located Bond, not Avaia or GPS", async () => {
      vi.useFakeTimers();
      const here = { longitude: 30.5234, latitude: 50.4501 };
      const there = { longitude: 30.5244, latitude: 50.4501 };
      const mapRenderer = createMapRendererDouble({ kind: "ready" });
      const onManualBondMove = vi.fn(
        async (_from: typeof here, _to: typeof there) => ({
          kind: "accepted" as const,
        }),
      );
      renderView({
        mapRenderer,
        geolocation: createDeclaredGeolocation(here),
        onManualBondMove,
        avatarChoice: createAvatarChoiceViewState("kai-study", undefined),
      });
      await vi.waitFor(() =>
        expect(mapRenderer.setObservedPosition).toHaveBeenCalledWith({
          center: [here.longitude, here.latitude],
          accuracyMeters: 0,
        }),
      );
      fireEvent.click(
        screen.getByRole("button", { name: "Take the wheel as 0x0sky" }),
      );
      // The Bond accepts taps only after the three-second wheel handover.
      act(() => vi.advanceTimersByTime(HANDOVER_MS + 200));
      act(() =>
        (
          mapRenderer as ReturnType<typeof createMapRendererDouble> & {
            tapGround: (tap: object) => void;
          }
        ).tapGround({ ...there, ground: "open" }),
      );
      expect(mapRenderer.showGroundTapFeedback).toHaveBeenCalledWith(
        there,
        "bond",
      );
      vi.mocked(mapRenderer.setObservedPosition).mockClear();
      vi.mocked(mapRenderer.setObservedPositionLabel).mockClear();
      act(() => vi.advanceTimersByTime(1_000));
      // The body and the DOM card remain smooth, but the expensive H3 and
      // accuracy GeoJSON updates are capped, not pushed on every frame.
      const markerUpdates = vi.mocked(mapRenderer.setObservedPosition).mock
        .calls.length;
      expect(markerUpdates).toBeGreaterThan(0);
      expect(markerUpdates).toBeLessThanOrEqual(11);
      expect(
        vi.mocked(mapRenderer.setObservedPositionLabel).mock.calls.length,
      ).toBeGreaterThan(markerUpdates);
      const bond = vi
        .mocked(mapRenderer.avatars!.upsert)
        .mock.calls.map(([handle]) => handle)
        .findLast((handle) => handle.id === "bond");
      expect(bond?.lngLat[0]).toBeGreaterThan(here.longitude);
      expect(onManualBondMove).not.toHaveBeenCalled();
      await act(async () => vi.advanceTimersByTimeAsync(90_000));
      expect(onManualBondMove).toHaveBeenCalledOnce();
      const [from, arrived] = vi.mocked(onManualBondMove).mock.calls[0]!;
      expect(from).toEqual(here);
      expect(arrived.longitude).toBeCloseTo(there.longitude, 6);
      expect(arrived.latitude).toBeCloseTo(there.latitude, 6);
    });
  });

  describe("an Avaia at the wheel", () => {
    const here = observation();
    // About 70 m east of this device.
    const there = {
      longitude: here.longitude + 0.001,
      latitude: here.latitude,
    };

    async function renderWorld(overrides: ViewOverrides = {}) {
      vi.useFakeTimers();
      const mapRenderer = createMapRendererDouble({ kind: "ready" });
      renderView({
        mapRenderer,
        geolocation: createGeolocationDouble({ position: here }),
        avatarChoice: createAvatarChoiceViewState("kai-study", undefined),
        ...overrides,
      });
      // A remembered Avaia can centre the camera away from the Bond. Readiness
      // means the observation reached the renderer, not a centred camera button.
      await vi.waitFor(() =>
        expect(mapRenderer.setObservedPosition).toHaveBeenCalledWith({
          center: [here.longitude, here.latitude],
          accuracyMeters: here.accuracyMeters,
        }),
      );
      return mapRenderer;
    }

    it("marks an Avaia ground tap in her own violet, without consuming the tap", async () => {
      const mapRenderer = await renderWorld();
      const point = {
        longitude: here.longitude + 0.0002,
        latitude: here.latitude,
      };
      act(() => mapRenderer.tapGround({ ...point, ground: "building" }));
      expect(mapRenderer.showGroundTapFeedback).toHaveBeenCalledWith(
        point,
        "avaia",
      );
    });

    const voice = avaiaVoiceStudy("x0skai", "kai-study");
    const lastLabel = (mapRenderer: MapRenderer) =>
      vi.mocked(mapRenderer.setObservedPositionLabel).mock.lastCall?.[0];
    const lastAvaia = (mapRenderer: MapRenderer) =>
      vi
        .mocked(mapRenderer.avatars!.upsert)
        .mock.calls.map(([handle]) => handle)
        .findLast((handle) => handle.id === "avaia");

    it("keeps Avaia at A through a Bond-at-B round trip and handover", async () => {
      rememberWorld("0x0sky", { avaia: { ...there, bearingDeg: 90 } });
      const mapRenderer = await renderWorld();
      expect(lastAvaia(mapRenderer)?.lngLat).toEqual([
        there.longitude,
        there.latitude,
      ]);
      fireEvent.click(
        screen.getByRole("button", { name: "Take the wheel as 0x0sky" }),
      );
      // The departing Avaia also retains A during its handover animation.
      expect(lastAvaia(mapRenderer)?.lngLat).toEqual([
        there.longitude,
        there.latitude,
      ]);
      act(() => vi.advanceTimersByTime(2_000));
      fireEvent.click(
        screen.getByRole("button", { name: "Hand the wheel to x0skai" }),
      );
      expect(lastLabel(mapRenderer)?.at).toEqual([
        there.longitude,
        there.latitude,
      ]);
      const camera = vi.mocked(mapRenderer.setCamera).mock.lastCall?.[0];
      expect(camera?.center).toEqual([there.longitude, there.latitude]);
      act(() => vi.advanceTimersByTime(2_000));
      expect(lastAvaia(mapRenderer)?.lngLat).toEqual([
        there.longitude,
        there.latitude,
      ]);
      expect(readWorldMemory("0x0sky").avaia).toMatchObject(there);
    });

    it("uses the frozen mid-walk point for the returning body, label and camera", async () => {
      const mapRenderer = await renderWorld();
      act(() =>
        (
          mapRenderer as ReturnType<typeof renderer> & {
            tapGround: (tap: object) => void;
          }
        ).tapGround({ ...there, ground: "open" }),
      );
      act(() => vi.advanceTimersByTime(10_000));
      fireEvent.click(
        screen.getByRole("button", { name: "Take the wheel as 0x0sky" }),
      );
      const frozen = readWorldMemory("0x0sky").avaia!;
      expect(frozen.longitude).toBeGreaterThan(here.longitude);
      expect(frozen.longitude).toBeLessThan(there.longitude);
      expect(lastAvaia(mapRenderer)?.lngLat).toEqual([
        frozen.longitude,
        frozen.latitude,
      ]);
      act(() => vi.advanceTimersByTime(2_000));
      fireEvent.click(
        screen.getByRole("button", { name: "Hand the wheel to x0skai" }),
      );
      expect(
        vi.mocked(mapRenderer.setCamera).mock.lastCall?.[0].center,
      ).toEqual([frozen.longitude, frozen.latitude]);
      expect(lastLabel(mapRenderer)?.at).toEqual([
        frozen.longitude,
        frozen.latitude,
      ]);
      act(() => vi.advanceTimersByTime(2_000));
      expect(lastAvaia(mapRenderer)?.lngLat).toEqual([
        frozen.longitude,
        frozen.latitude,
      ]);
      expect(readWorldMemory("0x0sky").avaia).toEqual(frozen);
    });

    it("walks where its owner taps, and says so on its card", async () => {
      const mapRenderer = await renderWorld();

      act(() =>
        (
          mapRenderer as ReturnType<typeof renderer> & {
            tapGround: (tap: object) => void;
          }
        ).tapGround({ ...there, ground: "open" }),
      );

      const speaking = lastLabel(mapRenderer)?.speech;
      expect(avaiaLines("en", voice, "walk")).toContain(speaking);
      expect(
        screen.getByText(speaking!, { selector: ".visually-hidden" }),
      ).toBeInTheDocument();
      // Mid-walk the body strides, facing the way it is going.
      act(() => vi.advanceTimersByTime(200));
      expect(lastAvaia(mapRenderer)).toMatchObject({ clipId: "walk" });
      expect(lastAvaia(mapRenderer)?.bearingDeg).toBeCloseTo(90, 0);

      act(() => vi.advanceTimersByTime(60_000));
      const arrived = lastAvaia(mapRenderer);
      expect(arrived?.lngLat[0]).toBeCloseTo(there.longitude, 6);
      expect(arrived?.lngLat[1]).toBeCloseTo(there.latitude, 6);
      // The card went with it, and says how far that is from this device.
      const card = lastLabel(mapRenderer);
      expect(card?.at?.[0]).toBeCloseTo(there.longitude, 6);
      expect(card?.detail).toMatch(/^\d+ m from this device$/);
      // And the line has been said: the card closes again.
      expect(card?.speech).toBeUndefined();
      expect(SPEECH_MS).toBe(10_000);
    });

    it("says why not, and stays, when the ground is not walkable", async () => {
      const mapRenderer = await renderWorld();

      act(() =>
        (
          mapRenderer as ReturnType<typeof renderer> & {
            tapGround: (tap: object) => void;
          }
        ).tapGround({ ...there, ground: "building" }),
      );
      act(() => vi.advanceTimersByTime(5_000));

      expect(avaiaLines("en", voice, "blocked.building")).toContain(
        lastLabel(mapRenderer)?.speech,
      );
      expect(lastAvaia(mapRenderer)?.lngLat).toEqual([
        here.longitude,
        here.latitude,
      ]);
    });

    // A box of ground `x0`..`x1`, `y0`..`y1` in degrees off this device, as
    // the renderer would hand a footprint over.
    const footprint = (x0: number, y0: number, x1: number, y1: number) => [
      [
        [here.longitude + x0, here.latitude + y0],
        [here.longitude + x1, here.latitude + y0],
        [here.longitude + x1, here.latitude + y1],
        [here.longitude + x0, here.latitude + y1],
        [here.longitude + x0, here.latitude + y0],
      ] as [number, number][],
    ];
    const tap = (mapRenderer: MapRenderer, ground = "open") =>
      act(() =>
        (
          mapRenderer as ReturnType<typeof renderer> & {
            tapGround: (tap: object) => void;
          }
        ).tapGround({ ...there, ground }),
      );

    it("is heard setting off and walking, and silent once it arrives", async () => {
      const sound = soundDouble();
      const mapRenderer = await renderWorld({ sound });
      sound.play.mockClear();

      tap(mapRenderer);
      expect(sound.play).toHaveBeenCalledWith("walk");

      act(() => vi.advanceTimersByTime(1_300));
      const steps = () =>
        sound.play.mock.calls.filter(([cue]) => cue === "step").length;
      expect(steps()).toBeGreaterThanOrEqual(2);

      act(() => vi.advanceTimersByTime(60_000));
      const arrived = steps();
      act(() => vi.advanceTimersByTime(5_000));
      expect(steps()).toBe(arrived);
    });

    it("says its walking line aloud only when every character speaks", async () => {
      window.localStorage.setItem("nilx-one.interface.voice", "all");
      const sound = soundDouble();
      const mapRenderer = await renderWorld({ sound });

      tap(mapRenderer);

      const said = lastLabel(mapRenderer)?.speech;
      expect(said).toBeDefined();
      const url = avaiaVoiceUrl({
        locale: "en",
        model: voice,
        kind: "walk",
        text: said!,
      });
      expect(url).toMatch(/^\/voices\/.+\/en\/.+\/walk\.\d\.mp3$/);
      expect(sound.speak).toHaveBeenCalledWith({ url });
    });

    it.each(["off", "cutscenes"])(
      "keeps its walking lines to itself when voices are at %s",
      async (level) => {
        window.localStorage.setItem("nilx-one.interface.voice", level);
        const sound = soundDouble();
        const mapRenderer = await renderWorld({ sound });

        tap(mapRenderer);

        expect(lastLabel(mapRenderer)?.speech).toBeDefined();
        expect(sound.play).toHaveBeenCalledWith("walk");
        expect(sound.speak).not.toHaveBeenCalled();
      },
    );

    it("is heard refusing ground it cannot walk onto", async () => {
      const sound = soundDouble();
      const mapRenderer = await renderWorld({ sound });
      sound.play.mockClear();

      tap(mapRenderer, "water");

      expect(sound.play).toHaveBeenCalledWith("refuse");
      expect(sound.play).not.toHaveBeenCalledWith("walk");
    });

    it("walks around a building that stands between it and where it was sent", async () => {
      const mapRenderer = await renderWorld();
      // A house square across the straight way east, about 28 m wide.
      const house = {
        west: 0.0003,
        east: 0.0007,
        south: -0.00013,
        north: 0.00013,
      };
      const obstaclesWithin = vi.fn(() => [
        {
          kind: "building" as const,
          polygons: [
            footprint(house.west, house.south, house.east, house.north),
          ],
        },
      ]);
      Object.assign(mapRenderer, { obstaclesWithin });

      tap(mapRenderer);
      expect(obstaclesWithin).toHaveBeenCalled();
      expect(avaiaLines("en", voice, "walk")).toContain(
        lastLabel(mapRenderer)?.speech,
      );

      // Every step of the way stays outside the house.
      for (let step = 0; step < 300; step++) {
        act(() => vi.advanceTimersByTime(200));
        const [longitude, latitude] = lastAvaia(mapRenderer)!.lngLat;
        const inside =
          longitude > here.longitude + house.west &&
          longitude < here.longitude + house.east &&
          latitude > here.latitude + house.south &&
          latitude < here.latitude + house.north;
        expect(inside).toBe(false);
      }
      const arrived = lastAvaia(mapRenderer);
      expect(arrived?.lngLat[0]).toBeCloseTo(there.longitude, 6);
      expect(arrived?.lngLat[1]).toBeCloseTo(there.latitude, 6);
    }, 15_000);

    it("says what walls a place in, and stays, when there is no way round", async () => {
      const mapRenderer = await renderWorld();
      // A ring of water around where it was sent.
      const moat = [
        ...footprint(0.0006, -0.0004, 0.0014, 0.0004),
        ...footprint(0.0008, -0.0002, 0.0012, 0.0002),
      ];
      Object.assign(mapRenderer, {
        obstaclesWithin: () => [{ kind: "water", polygons: [moat] }],
      });

      tap(mapRenderer);
      act(() => vi.advanceTimersByTime(5_000));

      expect(avaiaLines("en", voice, "blocked.water")).toContain(
        lastLabel(mapRenderer)?.speech,
      );
      expect(lastAvaia(mapRenderer)?.lngLat).toEqual([
        here.longitude,
        here.latitude,
      ]);
    });

    it("goes to see what its owner walked past, and writes it down", async () => {
      vi.useFakeTimers();
      const mapRenderer = createMapRendererDouble({ kind: "ready" });
      const monument = {
        id: "poi:42",
        longitude: here.longitude + 0.0003,
        latitude: here.latitude,
        kind: "monument",
        name: "Volodymyr the Great",
        facts: { historic: "memorial" },
      };
      mapRenderer.setLandmarks([monument]);
      renderView({
        mapRenderer,
        geolocation: createGeolocationDouble({ position: here }),
        avatarChoice: createAvatarChoiceViewState("kai-study", undefined),
        findItems: curiousCore(),
      });
      await vi.waitFor(() =>
        expect(
          screen.getByRole("button", { name: "Map centred on this device" }),
        ).toBeVisible(),
      );

      // The drive asks what is around; it sets off with a word about it.
      await act(async () => {
        await vi.advanceTimersByTimeAsync(200);
      });
      expect(lastLabel(mapRenderer)?.speech).toContain("Volodymyr the Great");
      expect(lastAvaia(mapRenderer)).toMatchObject({ clipId: "walk" });

      // It arrives, looks the monument over, and says what it learned. Time
      // moves in steps so each thing it does gets to start before the next.
      for (let step = 0; step < 6; step += 1) {
        await act(async () => {
          await vi.advanceTimersByTimeAsync(5_000);
        });
      }
      const studied = avaiaLines("en", voice, "landmark.studied").map((line) =>
        line.replace("{landmark}", "“Volodymyr the Great”"),
      );
      const said = vi
        .mocked(mapRenderer.setObservedPositionLabel)
        .mock.calls.map(([label]) => label?.speech);
      expect(said.some((line) => studied.includes(line ?? ""))).toBe(true);

      // What it learned is its own note, on this device.
      vi.useRealTimers();
      fireEvent.click(tab("World"));
      const notes = screen.getByRole("region", { name: "Landmarks studied" });
      expect(notes).toHaveTextContent("“Volodymyr the Great”");
      expect(notes).toHaveTextContent("historic: memorial");
    });

    it("notices a landmark whose tiles land after the position does", async () => {
      vi.useFakeTimers();
      const mapRenderer = createMapRendererDouble({ kind: "ready" });
      renderView({
        mapRenderer,
        geolocation: createGeolocationDouble({ position: here }),
        avatarChoice: createAvatarChoiceViewState("kai-study", undefined),
        findItems: curiousCore(),
      });
      await vi.waitFor(() =>
        expect(
          screen.getByRole("button", { name: "Map centred on this device" }),
        ).toBeVisible(),
      );
      // The position is known, but the tile carrying the monument is not yet.
      await act(async () => {
        await vi.advanceTimersByTimeAsync(2_000);
      });
      expect(lastLabel(mapRenderer)?.speech).toBeUndefined();

      // The person has not moved; the map finishes loading around them.
      act(() =>
        mapRenderer.setLandmarks([
          {
            id: "poi:7",
            longitude: here.longitude + 0.0003,
            latitude: here.latitude,
            kind: "memorial",
            name: "Late tile",
            facts: {},
          },
        ]),
      );
      for (let step = 0; step < 4; step += 1) {
        await act(async () => {
          await vi.advanceTimersByTimeAsync(5_000);
        });
      }

      expect(
        vi
          .mocked(mapRenderer.setObservedPositionLabel)
          .mock.calls.some(([label]) => label?.speech?.includes("Late tile")),
      ).toBe(true);
    });

    it("stands the Bond at a declared point and names it for what it is", async () => {
      vi.useFakeTimers();
      const mapRenderer = createMapRendererDouble({ kind: "ready" });
      const declared = { longitude: 30.563, latitude: 50.4265 };
      const avaia = { longitude: 30.5234, latitude: 50.4501 };
      avaiaStandsAt(avaia);
      renderView({
        mapRenderer,
        geolocation: createDeclaredGeolocation(declared),
        avatarChoice: createAvatarChoiceViewState("kai-study", undefined),
      });
      await vi.waitFor(() =>
        expect(lastAvaia(mapRenderer)?.lngLat).toEqual([
          avaia.longitude,
          avaia.latitude,
        ]),
      );
      expect(readWorldMemory("0x0sky").avaia).toMatchObject(avaia);
      await vi.waitFor(() =>
        expect(lastLabel(mapRenderer)?.detail).toContain(
          "from the manual position",
        ),
      );
    });

    it("measures declared Bond position against Avaia, not GPS", async () => {
      vi.useFakeTimers();
      const manual = { longitude: 30.5234, latitude: 50.4501 };
      const avaia = {
        longitude: manual.longitude + 0.09,
        latitude: manual.latitude,
      };
      avaiaStandsAt(avaia);
      const device = {
        readPermission: vi.fn(async () => "granted" as const),
        requestPosition: vi.fn(async () => ({
          kind: "failed" as const,
          reason: "host-failed" as const,
        })),
        watchPosition: vi.fn(() => () => undefined),
      };
      const geolocation = createBondLocationGeolocation({
        device,
        readLocation: async () => ({ kind: "manual", position: manual }),
      });
      const asked = vi.fn(nearbyProximityCore().avaiaProximity);
      const mapRenderer = createMapRendererDouble({ kind: "ready" });
      renderView({
        mapRenderer,
        geolocation,
        findItems: { avaiaProximity: asked },
        avatarChoice: createAvatarChoiceViewState("kai-study", undefined),
      });
      await vi.waitFor(() => expect(asked).toHaveBeenCalled());
      const distance = asked.mock.calls[0]?.[0] ?? 0;
      expect(distance).toBeGreaterThan(5_000);
      expect(distance).toBeLessThan(8_000);
      await vi.waitFor(() =>
        expect(lastLabel(mapRenderer)?.detail).toContain(
          "from the manual position",
        ),
      );
      expect(readWorldMemory("0x0sky").avaia).toMatchObject(avaia);
      expect(device.readPermission).not.toHaveBeenCalled();
      expect(device.requestPosition).not.toHaveBeenCalled();
      expect(device.watchPosition).not.toHaveBeenCalled();
    });

    it("asks before revealing fog, then sends the Avaia to reveal it", async () => {
      vi.useFakeTimers();
      const fog = createFogFieldDouble();
      const setFogMarks = vi.fn();
      const mapRenderer = Object.assign(
        createMapRendererDouble({ kind: "ready" }),
        { fog, setFogMarks },
      );
      avaiaStandsAt(here);
      renderView({
        mapRenderer,
        findItems: nearbyProximityCore(),
        geolocation: createGeolocationDouble({ position: here }),
        avatarChoice: createAvatarChoiceViewState("kai-study", undefined),
      });
      await vi.waitFor(() =>
        expect(
          screen.getByRole("button", { name: "Map centred on this device" }),
        ).toBeVisible(),
      );
      await vi.waitFor(() => expect(screen.getByText("0m")).toBeVisible());
      // Standing in a cell is enough to lift it: the person is there.
      expect(fog.isRevealed(fog.cellAt(here).id)).toBe(true);
      const next = fog.cellAt(there).id;
      expect(
        setFogMarks.mock.lastCall?.[0].some(
          (mark: { cell: { id: string } }) => mark.cell.id === next,
        ),
      ).toBe(true);

      // Camera settling can render before the asynchronous Core proximity
      // answer. Flush that answer before requesting the reveal.
      await act(async () => Promise.resolve());
      act(() => mapRenderer.tapGround({ ...there, ground: "fog" }));
      const prompt = screen.getByRole("dialog", {
        name: "Reveal this patch of fog?",
      });
      expect(prompt).toHaveTextContent("x0skai will go there");
      fireEvent.click(within(prompt).getByRole("button", { name: "Reveal" }));

      expect(screen.queryByRole("dialog")).toBeNull();
      expect(avaiaLines("en", voice, "fog.reveal")).toContain(
        lastLabel(mapRenderer)?.speech,
      );
      act(() => vi.advanceTimersByTime(200));
      expect(lastAvaia(mapRenderer)).toMatchObject({ clipId: "walk" });
      expect(screen.getByRole("status")).toHaveTextContent("Revealing 1 of 3");

      // The reveal clock starts at arrival and the Core quote includes any
      // artifacts in this week's cell. Flush React effects between travel
      // ticks, then use the persisted job's actual deadline.
      const jobForCell = () =>
        readRevealJobs("0x0sky").find((job) => job.cell.id === next);
      for (let tick = 0; tick < 120; tick += 1) {
        if (jobForCell()?.waiting !== true) break;
        await act(async () => {
          await vi.advanceTimersByTimeAsync(1_000);
        });
      }
      const job = jobForCell();
      if (job === undefined || job.waiting === true) {
        throw new Error("Avaia did not start revealing the requested cell");
      }
      expect(job.pausedAt).toBeUndefined();
      const remaining = revealRemainingMs(job, Date.now());
      expect(remaining).toBeGreaterThan(0);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(remaining - 1);
      });
      expect(fog.isRevealed(next)).toBe(false);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1);
      });
      expect(fog.isRevealed(next)).toBe(true);
      expect(
        vi
          .mocked(mapRenderer.setObservedPositionLabel)
          .mock.calls.some(([label]) =>
            avaiaLines("en", voice, "fog.revealed").includes(
              label?.speech ?? "",
            ),
          ),
      ).toBe(true);
    });

    it("ignores closed-cell taps with the Bond at the wheel", async () => {
      vi.useFakeTimers();
      const fog = createFogFieldDouble();
      const mapRenderer = Object.assign(
        createMapRendererDouble({ kind: "ready" }),
        { fog, setFogMarks: vi.fn() },
      );
      avaiaStandsAt(here);
      renderView({
        mapRenderer,
        findItems: nearbyProximityCore(),
        geolocation: createGeolocationDouble({ position: here }),
      });
      await vi.waitFor(() =>
        expect(
          screen.getByRole("button", { name: "Map centred on this device" }),
        ).toBeVisible(),
      );
      fireEvent.click(
        screen.getByRole("button", { name: "Take the wheel as 0x0sky" }),
      );
      act(() => vi.advanceTimersByTime(5_000));
      const next = fog.cellAt(there).id;
      expect(fog.isRevealed(next)).toBe(false);
      act(() => mapRenderer.tapGround({ ...there, ground: "fog" }));
      expect(
        screen.queryByRole("dialog", { name: "Reveal this patch of fog?" }),
      ).toBeNull();
      act(() => vi.advanceTimersByTime(60_000));
      expect(fog.isRevealed(next)).toBe(false);
    });

    it("closes the fog prompt when a person moves the camera themselves", async () => {
      vi.useFakeTimers();
      const fog = createFogFieldDouble();
      const mapRenderer = Object.assign(
        createMapRendererDouble({ kind: "ready" }),
        { fog, setFogMarks: vi.fn() },
      );
      avaiaStandsAt(here);
      renderView({
        mapRenderer,
        findItems: nearbyProximityCore(),
        geolocation: createGeolocationDouble({ position: here }),
        avatarChoice: createAvatarChoiceViewState("kai-study", undefined),
      });
      await vi.waitFor(() =>
        expect(
          screen.getByRole("button", { name: "Map centred on this device" }),
        ).toBeVisible(),
      );
      await vi.waitFor(() => expect(screen.getByText("0m")).toBeVisible());

      // Camera settling can render before the asynchronous Core proximity
      // answer. Flush that answer before requesting the reveal.
      await act(async () => Promise.resolve());
      act(() => mapRenderer.tapGround({ ...there, ground: "fog" }));
      expect(
        screen.getByRole("dialog", { name: "Reveal this patch of fog?" }),
      ).toBeVisible();

      // A move the application itself made is not a person looking away.
      act(() => mapRenderer.moveCamera(mapRenderer.getCamera(), false));
      expect(screen.queryByRole("dialog")).not.toBeNull();

      act(() => mapRenderer.moveCamera(mapRenderer.getCamera(), true));
      expect(screen.queryByRole("dialog")).toBeNull();
    });

    it("closes the fog prompt when the Dock opens a detail screen", async () => {
      vi.useFakeTimers();
      const fog = createFogFieldDouble();
      const mapRenderer = Object.assign(
        createMapRendererDouble({ kind: "ready" }),
        { fog, setFogMarks: vi.fn() },
      );
      avaiaStandsAt(here);
      renderView({
        mapRenderer,
        findItems: nearbyProximityCore(),
        geolocation: createGeolocationDouble({ position: here }),
        avatarChoice: createAvatarChoiceViewState("kai-study", undefined),
      });
      await vi.waitFor(() =>
        expect(
          screen.getByRole("button", { name: "Map centred on this device" }),
        ).toBeVisible(),
      );
      await vi.waitFor(() => expect(screen.getByText("0m")).toBeVisible());

      // Camera settling can render before the asynchronous Core proximity
      // answer. Flush that answer before requesting the reveal.
      await act(async () => Promise.resolve());
      act(() => mapRenderer.tapGround({ ...there, ground: "fog" }));
      expect(
        screen.getByRole("dialog", { name: "Reveal this patch of fog?" }),
      ).toBeVisible();

      fireEvent.click(screen.getByRole("button", { name: "Edit x0skai" }));
      expect(screen.queryByRole("dialog")).toBeNull();
    });

    it("says why not when fog is out of reach", async () => {
      vi.useFakeTimers();
      const fog = createFogFieldDouble();
      const mapRenderer = Object.assign(
        createMapRendererDouble({ kind: "ready" }),
        { fog, setFogMarks: vi.fn() },
      );
      avaiaStandsAt(here);
      renderView({
        mapRenderer,
        findItems: nearbyProximityCore(),
        geolocation: createGeolocationDouble({ position: here }),
        avatarChoice: createAvatarChoiceViewState("kai-study", undefined),
      });
      await vi.waitFor(() =>
        expect(
          screen.getByRole("button", { name: "Map centred on this device" }),
        ).toBeVisible(),
      );
      await vi.waitFor(() => expect(screen.getByText("0m")).toBeVisible());

      act(() =>
        mapRenderer.tapGround({
          longitude: here.longitude + 0.05,
          latitude: here.latitude,
          ground: "fog",
        }),
      );

      expect(screen.queryByRole("dialog")).toBeNull();
      expect(avaiaLines("en", voice, "blocked.fog")).toContain(
        lastLabel(mapRenderer)?.speech,
      );
    });

    it("puts a fresh Avaia down where the device first located its Bond, once", async () => {
      vi.useFakeTimers();
      const fog = createFogFieldDouble();
      const mapRenderer = Object.assign(
        createMapRendererDouble({ kind: "ready" }),
        { fog, setFogMarks: vi.fn() },
      );
      expect(readWorldMemory("0x0sky").avaia).toBeUndefined();
      const geolocation = createGeolocationDouble({ position: here });
      renderView({
        mapRenderer,
        findItems: nearbyProximityCore(),
        geolocation,
        avatarChoice: createAvatarChoiceViewState("kai-study", undefined),
      });
      await vi.waitFor(() =>
        expect(
          screen.getByRole("button", { name: "Map centred on this device" }),
        ).toBeVisible(),
      );
      // She has a place now, so there is a distance to speak of.
      await vi.waitFor(() => expect(screen.getByText("0m")).toBeVisible());
      expect(readWorldMemory("0x0sky").avaia).toMatchObject({
        longitude: here.longitude,
        latitude: here.latitude,
      });

      // The Bond walks on; she is not carried along by being fresh.
      act(() =>
        geolocation.publish({
          kind: "observed",
          position: {
            ...here,
            longitude: here.longitude + 0.09,
            observedAt: here.observedAt + 60_000,
          },
        }),
      );
      await vi.waitFor(() => expect(screen.getByText(/km$/)).toBeVisible());
      expect(readWorldMemory("0x0sky").avaia).toMatchObject({
        longitude: here.longitude,
      });
      expect(screen.getByText(/too far to reveal fog/)).toBeInTheDocument();
    });

    it("does not move an Avaia who already has a place", async () => {
      vi.useFakeTimers();
      const fog = createFogFieldDouble();
      const mapRenderer = Object.assign(
        createMapRendererDouble({ kind: "ready" }),
        { fog, setFogMarks: vi.fn() },
      );
      const left = { ...here, longitude: here.longitude + 0.002 };
      avaiaStandsAt(left);
      renderView({
        mapRenderer,
        findItems: nearbyProximityCore(),
        geolocation: createGeolocationDouble({ position: here }),
        avatarChoice: createAvatarChoiceViewState("kai-study", undefined),
      });
      await vi.waitFor(() => expect(screen.getByText(/m$/)).toBeVisible());
      expect(readWorldMemory("0x0sky").avaia).toMatchObject({
        longitude: left.longitude,
      });
    });

    it("holds fog work, and says so, once Avaia is beyond the red line", async () => {
      vi.useFakeTimers();
      const fog = createFogFieldDouble();
      const mapRenderer = Object.assign(
        createMapRendererDouble({ kind: "ready" }),
        { fog, setFogMarks: vi.fn() },
      );
      avaiaStandsAt({ ...here, longitude: here.longitude + 0.09 });
      renderView({
        mapRenderer,
        findItems: nearbyProximityCore(),
        geolocation: createGeolocationDouble({ position: here }),
        avatarChoice: createAvatarChoiceViewState("kai-study", undefined),
      });
      await vi.waitFor(() =>
        expect(
          screen.getByRole("button", { name: "Recenter on this device" }),
        ).toBeVisible(),
      );
      await vi.waitFor(() => expect(screen.getByText(/km$/)).toBeVisible());
      expect(screen.getByText(/too far to reveal fog/)).toBeInTheDocument();
      act(() =>
        mapRenderer.tapGround({
          longitude: there.longitude,
          latitude: there.latitude,
          ground: "fog",
        }),
      );
      expect(screen.queryByRole("dialog")).toBeNull();
    });

    it("does not walk while its Bond is at the wheel", async () => {
      const mapRenderer = await renderWorld();
      fireEvent.click(
        screen.getByRole("button", { name: "Take the wheel as 0x0sky" }),
      );
      act(() => vi.advanceTimersByTime(5_000));
      vi.mocked(mapRenderer.setObservedPositionLabel).mockClear();

      act(() =>
        (
          mapRenderer as ReturnType<typeof renderer> & {
            tapGround: (tap: object) => void;
          }
        ).tapGround({ ...there, ground: "open" }),
      );
      act(() => vi.advanceTimersByTime(1_000));

      expect(lastLabel(mapRenderer)?.speech).toBeUndefined();
    });
  });

  it("keeps the world usable when the host has no location capability", async () => {
    const mapRenderer = renderer();

    renderView({ mapRenderer });

    const control = await screen.findByRole("button", {
      name: "Location unavailable on this host",
    });
    expect(control).toBeDisabled();
    expect(mapRenderer.setCamera).not.toHaveBeenCalled();
    expect(mapRenderer.setObservedPosition).toHaveBeenCalledWith(null);
    // A host without the capability is not a renderer failure.
    expect(screen.queryByText("Map unavailable")).toBeNull();
  });
});

describe("world readiness frame", () => {
  function localModel(
    host: Pick<LocalModelHost, "inspect" | "isCached">,
  ): LocalModelDependency {
    return {
      defaultModelId: "small",
      catalog: [
        {
          modelId: "small",
          family: "qwen",
          label: "Small",
          vramMb: 512,
          licence: "Apache-2.0",
          licenceName: "Apache 2.0",
          attribution: null,
          usePolicy: null,
          notices: [],
          faithfulness: null,
        },
      ],
      host: {
        ...host,
        describe: () => Promise.resolve({ bytes: null, source: "mirror" }),
        open: () => Promise.reject(new Error("never opened")),
        remove: () => Promise.resolve(),
      },
    };
  }

  function frame(container: HTMLElement): Element | null {
    return container.querySelector(".authenticated-map-home");
  }

  afterEach(cleanup);

  it("turns orange and says so when WebGPU cannot run the model", async () => {
    const { container } = renderView({
      localModel: localModel({
        inspect: () => Promise.resolve({ kind: "webgpu_missing" }),
        isCached: () => Promise.resolve(false),
      }),
    });

    expect(
      await screen.findByText("On-device model unavailable"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Unavailable: this browser has no WebGPU."),
    ).toBeInTheDocument();
    expect(frame(container)).toHaveAttribute("data-readiness", "degraded");
  });

  it("turns green once the model WebLLM needs is on this device", async () => {
    const { container } = renderView({
      localModel: localModel({
        inspect: () => Promise.resolve({ kind: "usable" }),
        isCached: () => Promise.resolve(true),
      }),
    });

    await vi.waitFor(() =>
      expect(frame(container)).toHaveAttribute("data-readiness", "connected"),
    );
  });

  it("fades a good answer after five seconds, and keeps a problem framed", async () => {
    vi.useFakeTimers();
    try {
      const good = renderView({
        localModel: localModel({
          inspect: () => Promise.resolve({ kind: "usable" }),
          isCached: () => Promise.resolve(true),
        }),
      });
      await act(async () => {
        await Promise.resolve();
      });
      expect(frame(good.container)).toHaveAttribute(
        "data-readiness",
        "connected",
      );
      expect(frame(good.container)).toHaveAttribute(
        "data-readiness-shown",
        "true",
      );
      act(() => {
        vi.advanceTimersByTime(READINESS_FRAME_SETTLE_MS);
      });
      expect(frame(good.container)).toHaveAttribute(
        "data-readiness-shown",
        "false",
      );
      good.unmount();

      const bad = renderView({
        mapRenderer: renderer({
          kind: "unavailable",
          reason: "styleLoadFailed",
        }),
      });
      act(() => {
        vi.advanceTimersByTime(READINESS_FRAME_SETTLE_MS * 2);
      });
      expect(frame(bad.container)).toHaveAttribute(
        "data-readiness-shown",
        "true",
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it("traces the frame along the screen edge, above every layer", () => {
    const { container } = renderView();

    expect(
      container.querySelector(
        ".app-shell__frame > .authenticated-map-home__readiness",
      ),
    ).not.toBeNull();
  });

  it("turns red when the map did not load", () => {
    const { container } = renderView({
      mapRenderer: renderer({
        kind: "unavailable",
        reason: "styleLoadFailed",
      }),
    });

    expect(frame(container)).toHaveAttribute("data-readiness", "failed");
  });

  it("turns orange and says so when location permission is refused", async () => {
    const { container } = renderView({
      geolocation: createGeolocationDouble({ permission: "denied" }),
    });

    await vi.waitFor(() =>
      expect(frame(container)).toHaveAttribute("data-readiness", "degraded"),
    );
    expect(
      within(screen.getByRole("region", { name: "World status" })).getByText(
        "Location permission denied",
      ),
    ).toBeInTheDocument();
  });
});

it("draws the remembered independent Avaia without inventing a device observation", async () => {
  const point = { longitude: 30.52, latitude: 50.45, bearingDeg: 90 };
  rememberWorld("0x0sky", { avaia: point });
  const mapRenderer = createMapRendererDouble({ kind: "ready" });
  renderView({
    mapRenderer,
    avatarChoice: createAvatarChoiceViewState("kai-study", undefined),
    avaiaAvailability: "ready",
  });
  await vi.waitFor(() =>
    expect(mapRenderer.avatars!.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        id: "avaia",
        lngLat: [point.longitude, point.latitude],
      }),
    ),
  );
  expect(
    vi
      .mocked(mapRenderer.setObservedPosition)
      .mock.calls.every(([position]) => position === null),
  ).toBe(true);
  const label = vi.mocked(mapRenderer.setObservedPositionLabel).mock
    .lastCall?.[0];
  expect(label?.at).toEqual([point.longitude, point.latitude]);
  expect(label?.detail).toBeUndefined();
});

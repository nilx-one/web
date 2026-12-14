// © 2026 aiaiaiai · aiaiaiai.org
// SPDX-License-Identifier: MPL-2.0

import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";

import {
  forgetAvatarChoices,
  readAvatarChoice,
  writeAvatarChoice,
} from "./avatar-wardrobe-store";
import {
  useAvatarSelection,
  useCommitAvatarSelection,
} from "./use-avatar-selection";

beforeEach(() => {
  window.localStorage.clear();
  forgetAvatarChoices();
});

describe("useAvatarSelection", () => {
  it("falls back to the given default while nothing has been chosen", () => {
    const { result } = renderHook(() =>
      useAvatarSelection("x0skai", "sky-study"),
    );

    expect(result.current?.modelId).toBe("sky-study");
  });

  it("answers nothing when there is neither a default nor a stored choice", () => {
    const { result } = renderHook(() =>
      useAvatarSelection("x0skai", undefined),
    );

    expect(result.current).toBeUndefined();
  });

  // The regression this hook exists to prevent: a body actually chosen and
  // remembered for this address must survive being handed a non-undefined
  // fallback on every subsequent render — that fallback is a default, not an
  // authority, and it must not silently outrank a real choice.
  it("prefers a remembered choice over the default it was handed", () => {
    writeAvatarChoice("x0skai", { modelId: "kai-study" });

    // The same deterministic default this address would ambiently get is
    // still handed in on every render — the point is that it must lose.
    const { result } = renderHook(() =>
      useAvatarSelection("x0skai", "sky-study"),
    );

    expect(result.current?.modelId).toBe("kai-study");
  });

  it("ignores a stored model this client no longer publishes", () => {
    // A model an older client stored.
    writeAvatarChoice("x0skai", { modelId: "retired-study" });

    const { result } = renderHook(() =>
      useAvatarSelection("x0skai", "sky-study"),
    );

    expect(result.current?.modelId).toBe("sky-study");
  });

  it("keeps each address's remembered choice separate", () => {
    writeAvatarChoice("x0skai", { modelId: "kai-study" });

    const { result } = renderHook(() =>
      useAvatarSelection("x0other-ai", "dasha-study"),
    );

    expect(result.current?.modelId).toBe("dasha-study");
  });
});

describe("useCommitAvatarSelection", () => {
  it("never writes a model for a subject whose body the service owns", () => {
    const commit = renderHook(() => useCommitAvatarSelection());
    act(() =>
      commit.result.current({
        address: "0x0sky",
        selection: { modelId: "dasha-study", appearance: {} },
      }),
    );

    // Nothing local was ever asked for this address, so nothing is remembered
    // for it — the service's own value is what would answer instead.
    const { result } = renderHook(() =>
      useAvatarSelection("0x0sky", undefined),
    );
    expect(result.current).toBeUndefined();
  });

  it("keeps a model this device noted earlier, and adds only the outfit", () => {
    writeAvatarChoice("0x0sky", { modelId: "kai-study" });
    const commit = renderHook(() => useCommitAvatarSelection());
    act(() =>
      commit.result.current({
        address: "0x0sky",
        selection: {
          modelId: "dasha-v2-study",
          appearance: { hair: "hair/loose-long" },
        },
      }),
    );

    const stored = readAvatarChoice("0x0sky");
    expect(stored.modelId).toBe("kai-study");
    expect(stored.appearances?.["dasha-v2-study"]).toBeDefined();
  });
});

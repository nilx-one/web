// © 2026 aiaiaiai · aiaiaiai.org
// SPDX-License-Identifier: MPL-2.0

import { describe, expect, it } from "vitest";

import { createAvatarChoiceViewState } from "./avatar-choice-view-model";

describe("avatar choice", () => {
  it("offers the three published studies and assigns no body by default", () => {
    const state = createAvatarChoiceViewState(undefined, undefined);

    expect(state.options.map((option) => option.model)).toEqual([
      "eva-study",
      "adam-study",
      "kai-study",
    ]);
    expect(state.options.every((option) => !option.selected)).toBe(true);
    expect(state.unchosen).toBe(true);
    expect(state.rendered).toBeUndefined();
    expect(state.unsupportedModel).toBeUndefined();
  });

  it("marks the stored choice and draws it", () => {
    const state = createAvatarChoiceViewState("kai-study", undefined);

    expect(
      state.options.filter((option) => option.selected).map((o) => o.model),
    ).toEqual(["kai-study"]);
    expect(state.rendered).toBe("kai-study");
    expect(state.unchosen).toBe(false);
    expect(state.busy).toBe(false);
  });

  it("shows an in-flight choice as made while the service confirms it", () => {
    const state = createAvatarChoiceViewState("eva-study", "adam-study");

    expect(state.rendered).toBe("adam-study");
    expect(state.busy).toBe(true);
    expect(
      state.options.find((option) => option.model === "adam-study")?.selected,
    ).toBe(true);
  });

  it("keeps a newer explicit model distinct from no choice", () => {
    const state = createAvatarChoiceViewState("future-study", undefined);

    expect(state.unchosen).toBe(false);
    expect(state.rendered).toBeUndefined();
    expect(state.unsupportedModel).toBe("future-study");
    expect(state.options.every((option) => !option.selected)).toBe(true);
  });

  it("names what the service refused", () => {
    expect(
      createAvatarChoiceViewState("kai-study", undefined, {
        kind: "rejected",
        reason: "rate-limited",
      }).error,
    ).toBe("Too many changes. Wait before trying again.");
    expect(
      createAvatarChoiceViewState("kai-study", undefined, {
        kind: "service-unavailable",
      }).error,
    ).toBe("Couldn’t save this choice. Try again.");
  });

  it("describes each study by its own name", () => {
    const state = createAvatarChoiceViewState(undefined, undefined);

    expect(state.options).toMatchObject([
      { name: "Eva", detail: "feminine study" },
      { name: "Adam", detail: "masculine study" },
      { name: "Kai", detail: "non-binary study" },
    ]);
  });
});

describe("avatar choice previews", () => {
  it("shows a still of the very study each option offers", () => {
    expect(
      createAvatarChoiceViewState(undefined, undefined).options.map(
        (option) => option.previewUrl,
      ),
    ).toEqual([
      "/avatars/0.7.0/eva-study.png",
      "/avatars/0.7.0/adam-study.png",
      "/avatars/0.7.0/kai-study.png",
    ]);
  });
});

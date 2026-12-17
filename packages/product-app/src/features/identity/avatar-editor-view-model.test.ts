// © 2026 aiaiaiai · aiaiaiai.org
// SPDX-License-Identifier: MPL-2.0

import { resolveAvatarAppearance } from "@nilx-one/application";
import { describe, expect, it } from "vitest";

import {
  chooseDraftModel,
  createAvatarEditorViewState,
  createAvatarFieldViewState,
  draftAppearance,
  draftFromSelection,
  draftMovedFrom,
  draftSelection,
  equipInDraft,
  type AvatarDraft,
} from "./avatar-editor-view-model";

const EVA = "eva-study" as const;

function persisted(model: typeof EVA | "adam-study" = EVA) {
  return {
    modelId: model,
    appearance: resolveAvatarAppearance(model, undefined),
  };
}

function editor(draft: AvatarDraft, busy = false) {
  return createAvatarEditorViewState({
    persisted: persisted(),
    draft,
    busy,
  });
}

describe("the model picker", () => {
  it("offers exactly the three published studies", () => {
    const state = editor(draftFromSelection(persisted()));
    expect(state.models).toHaveLength(3);
    expect(state.models.filter((option) => option.selected)).toHaveLength(1);
    expect(state.models.map((option) => option.thumbnailUrl)).toEqual([
      "/avatars/0.7.0/eva-study.png",
      "/avatars/0.7.0/adam-study.png",
      "/avatars/0.7.0/kai-study.png",
    ]);
  });

  it("lets every study change its clothes", () => {
    const state = editor(draftFromSelection(persisted()));
    expect(state.models.every((option) => option.editable)).toBe(true);
  });

  it("shows the chosen body immediately, before anything is saved", () => {
    const draft = chooseDraftModel(
      draftFromSelection(persisted()),
      "kai-study",
    );
    const state = editor(draft);
    expect(state.selected).toBe("kai-study");
    expect(state.scene.modelId).toBe("kai-study");
    expect(state.changed).toBe(true);
  });
});

describe("the shared wardrobe", () => {
  it("shows a section per slot she publishes, with stills of her own", () => {
    const state = editor(draftFromSelection(persisted()));
    expect(state.editable).toBe(true);
    expect(state.sections.map((section) => section.slot)).toEqual([
      "hair",
      "top",
      "bottom",
      "dress",
      "outerwear",
      "shoes",
      "headwear",
      "accessories",
    ]);
    const hair = state.sections[0];
    expect(hair?.label).toBe("Hair");
    expect(hair?.multiple).toBe(false);
    expect(hair?.items[0]?.thumbnailUrl).toBe(
      "/avatars/0.7.0/eva-study.hair-crop.png",
    );
    expect(hair?.items.filter((item) => item.selected)).toHaveLength(1);
  });

  it("lets several accessories be worn at once", () => {
    const state = editor(draftFromSelection(persisted()));
    expect(
      state.sections.find((section) => section.slot === "accessories")
        ?.multiple,
    ).toBe(true);
  });

  it("takes the separates off when a dress goes on", () => {
    const draft = equipInDraft(
      draftFromSelection(persisted()),
      "dress/slip-sage",
    );
    const state = editor(draft);
    const worn = (slot: string) =>
      state.sections
        .find((section) => section.slot === slot)
        ?.items.filter((item) => item.selected)
        .map((item) => item.id) ?? [];
    expect(worn("dress")).toEqual(["dress/slip-sage"]);
    expect(worn("top")).toEqual([]);
    expect(worn("bottom")).toEqual([]);
  });

  it("takes an item off when it is reached for again", () => {
    const dressed = draftFromSelection(persisted());
    const barefoot = equipInDraft(dressed, "shoes/sneakers-white");
    expect(draftAppearance(barefoot).shoes).toBeUndefined();
    expect(editor(barefoot).scene.visibleNodes).toContain("body:feet");
  });

  it("will not empty a slot the model requires", () => {
    const draft = draftFromSelection(persisted());
    expect(draftAppearance(equipInDraft(draft, "hair/long")).hair).toBe(
      "hair/long",
    );
  });

  it("ignores an item that was never published", () => {
    const draft = draftFromSelection(persisted());
    expect(equipInDraft(draft, "top/never-published")).toBe(draft);
  });
});

describe("a draft is a draft until it is saved", () => {
  it("has nothing to save until something changes", () => {
    const state = editor(draftFromSelection(persisted()));
    expect(state.changed).toBe(false);
    expect(state.canSave).toBe(false);
  });

  it("can be saved once it differs, and never while it is saving", () => {
    const draft = equipInDraft(
      draftFromSelection(persisted()),
      "shoes/boots-brown",
    );
    expect(editor(draft).canSave).toBe(true);
    expect(editor(draft, true).canSave).toBe(false);
    expect(editor(draft, true).busy).toBe(true);
  });

  it("finds a study as it was left when a person comes back to it", () => {
    const start = draftFromSelection(persisted());
    const changed = equipInDraft(start, "hair/ponytail");
    const away = chooseDraftModel(changed, "kai-study");
    const back = chooseDraftModel(away, EVA);
    expect(draftAppearance(back).hair).toBe("hair/ponytail");
  });

  it("never carries one study's clothes onto another", () => {
    const inADress = equipInDraft(
      draftFromSelection(persisted()),
      "dress/slip-sage",
    );
    const asAdam = chooseDraftModel(inADress, "adam-study");
    expect(draftSelection(asAdam)).toEqual({
      modelId: "adam-study",
      appearance: resolveAvatarAppearance("adam-study", undefined),
    });
  });

  it("carries a failure the service reported", () => {
    const state = createAvatarEditorViewState({
      persisted: persisted(),
      draft: chooseDraftModel(draftFromSelection(persisted()), "kai-study"),
      busy: false,
      error: "Couldn’t save this choice. Try again.",
    });
    expect(state.error).toBe("Couldn’t save this choice. Try again.");
  });
});

describe("the settings field", () => {
  it("names the body and offers to change it", () => {
    const field = createAvatarFieldViewState(persisted());
    expect(field.label).toBe("3D model");
    expect(field.modelName).toBe("Eva");
    expect(field.openLabel).toContain("Eva");
    expect(field.editable).toBe(true);
  });

  it("speaks of the Bond's own body, never an Avaia's", () => {
    expect(createAvatarFieldViewState(persisted()).openLabel).toBe(
      "Change your 3D model — currently Eva",
    );
    expect(createAvatarFieldViewState(undefined).openLabel).toBe(
      "Choose your 3D model",
    );
  });

  it("stands a still in only while the still shows this very outfit", () => {
    expect(createAvatarFieldViewState(persisted()).showStill).toBe(true);
    const changed = draftSelection(
      equipInDraft(draftFromSelection(persisted()), "hair/ponytail"),
    );
    expect(createAvatarFieldViewState(changed).showStill).toBe(false);
  });

  it("shows each study in its own default outfit from its own still", () => {
    const field = createAvatarFieldViewState(persisted("adam-study"));
    expect(field.showStill).toBe(true);
    expect(field.stillUrl).toBe("/avatars/0.7.0/adam-study.png");
    expect(field.editable).toBe(true);
  });
});

describe("whether a draft moved since the editor opened", () => {
  it("is still while a person only looks, even at a body never saved", () => {
    const opened = draftFromSelection(persisted());
    expect(draftMovedFrom(opened, opened)).toBe(false);
    // Going to another study and coming back is the same body again.
    const returned = chooseDraftModel(
      chooseDraftModel(opened, "adam-study"),
      EVA,
    );
    expect(draftMovedFrom(returned, opened)).toBe(false);
  });

  it("moves once another study is chosen", () => {
    const opened = draftFromSelection(persisted());
    expect(draftMovedFrom(chooseDraftModel(opened, "adam-study"), opened)).toBe(
      true,
    );
  });
});

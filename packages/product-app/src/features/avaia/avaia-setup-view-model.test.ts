// © 2026 aiaiaiai · aiaiaiai.org
// SPDX-License-Identifier: MPL-2.0

import { describe, expect, it } from "vitest";

import {
  composeAvaiaPubDress,
  createAvaiaSetupViewState,
  type AvaiaSetupInput,
} from "./avaia-setup-view-model";

const profile = {
  pubDress: "x0skai",
  ownerPubDress: "0x0sky",
  configurationState: "unconfigured",
} as const;

function input(overrides: Partial<AvaiaSetupInput> = {}): AvaiaSetupInput {
  return {
    load: { kind: "available", profile },
    pending: false,
    ...overrides,
  };
}

describe("Avaia setup surface", () => {
  it("carries the chassis the service keeps, and none it does not", () => {
    expect(createAvaiaSetupViewState(input()).avatarModel).toBeUndefined();
    const dressed = createAvaiaSetupViewState(
      input({
        load: {
          kind: "available",
          profile: { ...profile, avatarModel: "avaia-cleaner" },
        },
      }),
    );
    expect(dressed.avatarModel).toBe("avaia-cleaner");
  });

  it("forwards only explicit server travel revisions to the world", () => {
    const original = createAvaiaSetupViewState(input());
    expect(original.travelArrival).toBeUndefined();
    const destination = { longitude: 2.3522, latitude: 48.8566 };
    const traveled = createAvaiaSetupViewState(
      input({
        load: {
          kind: "available",
          profile: {
            ...profile,
            location: { coordinate: destination, travelRevision: "4" },
          },
        },
      }),
    );
    expect(traveled.travelArrival).toEqual({
      coordinate: destination,
      revision: "4",
    });
  });

  it("exposes only the editable Avaia slug stem", () => {
    const state = createAvaiaSetupViewState(
      input({
        load: {
          kind: "available",
          profile: { ...profile, pubDress: "x0vesnai" },
        },
        fallbackAddress: "x0skai",
      }),
    );

    expect(state).toMatchObject({
      address: "x0vesnai",
      prefix: "x0",
      slugStem: "vesn",
      suffix: "ai",
      candidatePubDress: "x0vesnai",
      editable: true,
    });
  });

  it("keeps both contract-owned affixes out of draft state", () => {
    const state = createAvaiaSetupViewState(input({ draftSlugStem: "sync." }));

    expect(state).toMatchObject({
      prefix: "x0",
      slugStem: "sync.",
      suffix: "ai",
      candidatePubDress: "x0sync.ai",
    });
  });

  it("reconstructs a service request from the stored discriminator", () => {
    expect(composeAvaiaPubDress("x0skai", "sync.")).toBe("x0sync.ai");
    expect(composeAvaiaPubDress("xfvesnai", "new")).toBe("xfnewai");
    expect(composeAvaiaPubDress("0skai", "new")).toBeUndefined();
    expect(composeAvaiaPubDress("not-an-avaia", "new")).toBeUndefined();
  });

  it("reads configuration from what was stored, and nothing else", () => {
    expect(createAvaiaSetupViewState(input()).configuration).toBe(
      "unconfigured",
    );
    expect(
      createAvaiaSetupViewState(
        input({
          load: {
            kind: "available",
            profile: { ...profile, configurationState: "configured" },
          },
        }),
      ).configuration,
    ).toBe("configured");
  });

  it("offers the derived address as-is to an Avaia nobody configured", () => {
    expect(createAvaiaSetupViewState(input()).canSave).toBe(true);
    expect(
      createAvaiaSetupViewState(input({ draftSlugStem: "sk" })).canSave,
    ).toBe(true);
    expect(createAvaiaSetupViewState(input({ pending: true })).canSave).toBe(
      false,
    );
  });

  it("offers a configured Avaia no save until the slug stem is changed", () => {
    const configured = {
      load: {
        kind: "available",
        profile: { ...profile, configurationState: "configured" },
      },
    } as const;
    expect(createAvaiaSetupViewState(input(configured)).canSave).toBe(false);
    expect(
      createAvaiaSetupViewState(input({ ...configured, draftSlugStem: "sk" }))
        .canSave,
    ).toBe(false);
    expect(
      createAvaiaSetupViewState(input({ draftSlugStem: "vesn", pending: true }))
        .canSave,
    ).toBe(false);
    expect(
      createAvaiaSetupViewState(input({ draftSlugStem: "vesn" })).canSave,
    ).toBe(true);
  });

  it("waits for a profile before offering anything to write", () => {
    const loading = createAvaiaSetupViewState(
      input({ load: { kind: "loading" }, fallbackAddress: "x0skai" }),
    );

    expect(loading.editable).toBe(false);
    expect(loading.canSave).toBe(false);
    expect(loading.address).toBe("x0skai");
    expect(loading.configuration).toBeUndefined();
    expect(loading.status).toBe("Reading this Avaia…");
  });

  it("keeps the service's refusal in the service's terms", () => {
    expect(
      createAvaiaSetupViewState(
        input({
          draftSlugStem: "sk",
          result: { kind: "rejected", reason: "owner-discriminator-mismatch" },
        }),
      ).error,
    ).toBe("An Avaia keeps the discriminator of the Bond that owns it.");
    expect(
      createAvaiaSetupViewState(
        input({ result: { kind: "rejected", reason: "unavailable" } }),
      ).error,
    ).toBe("That address belongs to another identity.");
    expect(
      createAvaiaSetupViewState(
        input({ result: { kind: "service-unavailable" } }),
      ).error,
    ).toBe("Couldn’t save this address. Try again.");
  });

  it("keeps a refused slug draft where the person left it", () => {
    const refused = createAvaiaSetupViewState(
      input({
        draftSlugStem: "taken",
        result: { kind: "rejected", reason: "unavailable" },
      }),
    );

    expect(refused.slugStem).toBe("taken");
    expect(refused.candidatePubDress).toBe("x0takenai");
    expect(refused.canSave).toBe(true);
  });
});

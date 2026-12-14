// © 2026 aiaiaiai · aiaiaiai.org
// SPDX-License-Identifier: MPL-2.0

import { describe, expect, it, vi } from "vitest";

import { createIdentityHttpAdapter } from "./index";

function response(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

describe("the Avaia's chassis", () => {
  it("posts the chosen chassis and reads the profile the service kept", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>();
    fetch.mockResolvedValue(
      response(200, {
        pub_dress: "x0skai",
        owner_pub_dress: "0x0sky",
        configuration_state: "configured",
        avatar_model: "avaia-cleaner",
      }),
    );
    const adapter = createIdentityHttpAdapter({
      fetch,
      getAuthorization: () => "tma signed",
    });

    const result = await adapter.chooseAvaiaAvatarModel?.("avaia-cleaner");
    expect(result).toEqual({
      kind: "chosen",
      profile: {
        pubDress: "x0skai",
        ownerPubDress: "0x0sky",
        configurationState: "configured",
        avatarModel: "avaia-cleaner",
      },
    });
    expect(fetch).toHaveBeenCalledWith("/api/v1/identity/avaia/avatar", {
      method: "POST",
      cache: "no-store",
      credentials: "same-origin",
      headers: {
        authorization: "tma signed",
        "content-type": "application/json",
        "x-0x1-csrf": "1",
      },
      body: JSON.stringify({ model: "avaia-cleaner" }),
    });
  });

  it("reads the stored chassis with the profile", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>();
    fetch.mockResolvedValue(
      response(200, {
        pub_dress: "x0skai",
        owner_pub_dress: "0x0sky",
        configuration_state: "configured",
        avatar_model: "avaia",
      }),
    );
    const adapter = createIdentityHttpAdapter({
      fetch,
      getAuthorization: () => "tma signed",
    });

    const result = await adapter.readAvaiaProfile();
    expect(result).toMatchObject({
      kind: "available",
      profile: { avatarModel: "avaia" },
    });
  });

  it.each([
    ["avaia_unavailable", 409, "avaia-unavailable"],
    ["unknown_avatar_model", 422, "unknown-model"],
    ["rate_limited", 429, "rate-limited"],
  ] as const)("answers %s as a rejection", async (code, status, reason) => {
    const fetch = vi.fn<typeof globalThis.fetch>();
    fetch.mockResolvedValue(response(status, { error: { code } }));
    const adapter = createIdentityHttpAdapter({
      fetch,
      getAuthorization: () => "tma signed",
    });

    const result = await adapter.chooseAvaiaAvatarModel?.("avaia");
    expect(result).toEqual({ kind: "rejected", reason });
  });
});

// © 2026 aiaiaiai · aiaiaiai.org
// SPDX-License-Identifier: MPL-2.0

import { describe, expect, it, vi } from "vitest";

import { createIdentityHttpAdapter, parseAvatarScale } from "./index";

function adapterAnswering(identity: Record<string, unknown>) {
  const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(
    new Response(JSON.stringify({ state: "authenticated", identity }), {
      status: 200,
      headers: { "content-type": "application/json" },
    }),
  );
  return createIdentityHttpAdapter({
    fetch,
    getAuthorization: () => undefined,
  });
}

describe("a body's scale", () => {
  it("carries the service's ratio of a Bond's height to its body's own", async () => {
    await expect(
      adapterAnswering({
        pub_dress: "0x0sky",
        avatar_model: "kai-study",
        avatar_scale: 1720 / 1760,
      }).readNativeContext(),
    ).resolves.toEqual({
      kind: "authenticated",
      identity: {
        pubDress: "0x0sky",
        avatarModel: "kai-study",
        avatarScale: 1720 / 1760,
      },
    });
  });

  it("leaves a scale it cannot trust out rather than stretching a body", async () => {
    await expect(
      adapterAnswering({
        pub_dress: "0x0sky",
        avatar_model: "kai-study",
        avatar_scale: 40,
      }).readNativeContext(),
    ).resolves.toEqual({
      kind: "authenticated",
      identity: { pubDress: "0x0sky", avatarModel: "kai-study" },
    });
  });

  it.each([
    [0.9, 0.9],
    [1, 1],
    [0.5, undefined],
    [2, undefined],
    [Number.NaN, undefined],
    ["1", undefined],
    [null, undefined],
  ])("reads %s as %s", (value, expected) => {
    expect(parseAvatarScale(value)).toBe(expected);
  });
});

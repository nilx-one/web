// © 2026 aiaiaiai · aiaiaiai.org
// SPDX-License-Identifier: MPL-2.0

import type {
  PubInfoAccessPort,
  PubInfoExperienceResult,
} from "@nilx-one/application";
import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";

import {
  forgetProgressionCache,
  queueExperience,
  updateProgression,
} from "./progression";
import { usePubInfoSync } from "./use-pub-info-sync";

const taken: PubInfoExperienceResult = {
  kind: "published",
  experience: { bondXp: 40, avaiaXp: 0 },
};

/** A service that answers when the test says so. */
function service() {
  let answer = taken;
  let release = () => {};
  let gate = Promise.resolve();
  const reply = async () => {
    await gate;
    return answer;
  };
  const port: PubInfoAccessPort = {
    readPubInfo: reply,
    publishExperience: reply,
  };
  return {
    port,
    hold() {
      gate = new Promise((resolve) => {
        release = resolve;
      });
    },
    release: () => release(),
    answerWith(next: PubInfoExperienceResult) {
      answer = next;
    },
  };
}

function earn(owner: string, id: string): void {
  updateProgression(owner, (current) =>
    queueExperience(current, { id, earner: "bond", amount: 10 }),
  );
}

beforeEach(() => {
  window.localStorage.clear();
  forgetProgressionCache();
});

describe("whether the service holds what this device earned", () => {
  it("says nothing about a sync on a host without the service", () => {
    const { result } = renderHook(() => usePubInfoSync("0x0sky", undefined));
    expect(result.current).toBeUndefined();
  });

  it("is syncing until the service answers, then says what it answered", async () => {
    const { port, hold, release } = service();
    hold();
    const { result } = renderHook(() => usePubInfoSync("0x0sky", port));
    expect(result.current).toBe("syncing");
    await act(async () => release());
    await waitFor(() => expect(result.current).toBe("synced"));
  });

  it("admits a refusal, and recovers with the next offer that is taken", async () => {
    const { port, answerWith } = service();
    answerWith({ kind: "service-unavailable" });
    const { result } = renderHook(() => usePubInfoSync("0x0sky", port));
    await waitFor(() => expect(result.current).toBe("unsynced"));

    answerWith(taken);
    act(() => earn("0x0sky", "xp:1"));
    await waitFor(() => expect(result.current).toBe("synced"));
  });

  it("never carries one Bond's answer over to another", async () => {
    const { port, hold, release } = service();
    const { result, rerender } = renderHook(
      ({ owner }) => usePubInfoSync(owner, port),
      { initialProps: { owner: "0x0sky" } },
    );
    await waitFor(() => expect(result.current).toBe("synced"));
    hold();
    rerender({ owner: "0x0mira" });
    expect(result.current).toBe("syncing");
    await act(async () => release());
    await waitFor(() => expect(result.current).toBe("synced"));
  });
});

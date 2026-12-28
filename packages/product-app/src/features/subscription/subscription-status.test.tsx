// © 2026 aiaiaiai · aiaiaiai.org
// SPDX-License-Identifier: MPL-2.0

import { act, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type {
  CoreRuntimePort,
  SubscriptionStatusPort,
  SubscriptionStatus,
} from "@nilx-one/application";
import { chooseLocale } from "../../shell/localization";
import {
  SubscriptionStatusProvider,
  SubscriptionIdentity,
  SubscriptionTerm,
} from "./subscription-status";

afterEach(() => vi.useRealTimers());
const activeBadges = (name: string) =>
  screen
    .queryAllByText(name)
    .filter((element) => element.getAttribute("aria-hidden") === "false");
const identity = (address: string) =>
  screen.getByText(address).closest(".subscription-identity");
const active = (
  tier: "exclusive" | "special" = "exclusive",
): SubscriptionStatus => ({
  kind: "active",
  bond_pub_dress: "0x0sky",
  tier,
  valid_until_ms: String(Date.now() + 60_000),
});
function setup() {
  let invalidate = () => {};
  const source: SubscriptionStatusPort = {
    read: vi.fn(async () => null),
    subscribe: vi.fn((_owner, listener) => {
      invalidate = listener;
      return vi.fn();
    }),
  };
  const resolve = vi.fn(async (): Promise<SubscriptionStatus> => active());
  const core = { subscriptionStatus: resolve } as unknown as CoreRuntimePort;
  const view = (
    owner = "0x0sky",
    avaia = "avaia-one",
    service: SubscriptionStatusPort | undefined = source,
  ) => (
    <SubscriptionStatusProvider
      owner={owner}
      avaia={avaia}
      core={core}
      source={service}
    >
      <SubscriptionIdentity address="0x0sky" badge />
      <SubscriptionIdentity address="avaia-one" badge />
      <SubscriptionIdentity address="0x1other" badge />
    </SubscriptionStatusProvider>
  );
  return { source, resolve, view, invalidate: () => invalidate() };
}
describe("one subscription status across surfaces", () => {
  it("styles only the owner and its associated Avaia, updates downgrade and revocation together", async () => {
    const s = setup();
    render(s.view());
    await waitFor(() => expect(activeBadges("Exclusive")).toHaveLength(2));
    expect(identity("0x1other")).not.toHaveAttribute("data-tier");
    s.resolve.mockResolvedValue(active("special"));
    act(s.invalidate);
    await waitFor(() => expect(activeBadges("Special")).toHaveLength(2));
    expect(activeBadges("Exclusive")).toHaveLength(0);
    s.resolve.mockResolvedValue({
      kind: "none",
      valid_until_ms: String(Date.now() + 60_000),
    });
    act(s.invalidate);
    await waitFor(() => expect(activeBadges("Special")).toHaveLength(0));
  });
  it("clears failed reads and ignores late responses after owner changes", async () => {
    const s = setup();
    const r = render(s.view());
    await waitFor(() => expect(activeBadges("Exclusive")).toHaveLength(2));
    let finish!: (status: SubscriptionStatus) => void;
    s.resolve.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    act(s.invalidate);
    await waitFor(() => expect(s.resolve).toHaveBeenCalledTimes(2));
    r.rerender(s.view("0x1other"));
    await act(async () => {
      finish(active());
    });
    expect(activeBadges("Exclusive")).toHaveLength(0);
    vi.mocked(s.source.read).mockRejectedValue(new Error("offline"));
    act(s.invalidate);
    expect(activeBadges("Exclusive")).toHaveLength(0);
  });
  it("clears a removed Avaia association immediately", async () => {
    const s = setup();
    const r = render(s.view());
    await waitFor(() => expect(activeBadges("Exclusive")).toHaveLength(2));
    r.rerender(s.view("0x0sky", "avaia-two"));
    expect(activeBadges("Exclusive")).toHaveLength(1);
    expect(identity("avaia-one")).not.toHaveAttribute("data-tier");
  });
  it("removes styling at the deadline while the next authority read is pending", async () => {
    vi.useFakeTimers();
    const s = setup();
    render(s.view());
    await act(async () => {
      await Promise.resolve();
    });
    expect(activeBadges("Exclusive")).toHaveLength(2);
    vi.mocked(s.source.read).mockImplementation(() => new Promise(() => {}));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    expect(activeBadges("Exclusive")).toHaveLength(0);
  });

  it("keeps the address and its badge in separate layout nodes", async () => {
    const s = setup();
    const { container } = render(s.view());
    await waitFor(() => expect(activeBadges("Exclusive")).toHaveLength(2));
    const own = container.querySelector<HTMLElement>('[data-tier="exclusive"]');
    if (own === null) throw new Error("Missing subscribed identity");
    const address = own.querySelector(".subscription-identity__address");
    const badges = own.querySelector<HTMLElement>(".subscription-badges");
    const exclusive = own.querySelector<HTMLElement>(
      '[data-level="exclusive"]',
    );
    expect(address).toHaveTextContent("0x0sky");
    expect(badges).toContainElement(exclusive);
    expect(address).not.toContainElement(badges);
  });

  it("does not fabricate a subscription without an authority adapter", () => {
    render(
      <SubscriptionStatusProvider owner="0x0sky" core={{} as CoreRuntimePort}>
        <SubscriptionIdentity address="0x0sky" badge />
      </SubscriptionStatusProvider>,
    );
    expect(identity("0x0sky")).not.toHaveAttribute("data-tier");
  });
});

describe("the subscription's row among a Bond's facts", () => {
  const DAY = 86_400_000;
  const term = (
    expiresAt: number | undefined,
    status: SubscriptionStatus = active(),
  ) => {
    const source: SubscriptionStatusPort = {
      read: async () =>
        expiresAt === undefined
          ? null
          : {
              bond_pub_dress: "0x0sky",
              checked_at_ms: String(Date.now()),
              refresh_after_ms: String(Date.now() + 60_000),
              entitlement: {
                tier: "exclusive",
                starts_at_ms: "0",
                expires_at_ms: String(expiresAt),
              },
            },
      subscribe: () => () => undefined,
    };
    const core = {
      subscriptionStatus: async () => status,
    } as unknown as CoreRuntimePort;
    return (
      <SubscriptionStatusProvider owner="0x0sky" core={core} source={source}>
        <dl>
          <SubscriptionTerm address="0x0sky" />
        </dl>
      </SubscriptionStatusProvider>
    );
  };

  it("names the tier, the day the record ends and how many are left", async () => {
    chooseLocale("en");
    const end = Date.now() + 9 * DAY - 60_000;
    render(term(end));
    const value = await screen.findByRole("definition");
    expect(value).toHaveTextContent("Exclusive");
    expect(value).toHaveTextContent(
      `Until ${new Intl.DateTimeFormat("en", { dateStyle: "medium" }).format(end)}`,
    );
    expect(value).toHaveTextContent("9 d. left");
  });

  it("names no day when the authority recorded none", async () => {
    chooseLocale("en");
    render(term(undefined));
    const value = await screen.findByRole("definition");
    expect(value).toHaveTextContent(/^Exclusive$/);
  });

  it("is no row at all without an active subscription", async () => {
    const { container } = render(
      term(Date.now() + DAY, {
        kind: "none",
        valid_until_ms: String(Date.now() + 60_000),
      }),
    );
    await act(async () => Promise.resolve());
    expect(container.querySelector("dl")).toBeEmptyDOMElement();
  });
});

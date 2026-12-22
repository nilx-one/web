// © 2026 aiaiaiai · aiaiaiai.org
// SPDX-License-Identifier: MPL-2.0

import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import type {
  ActivationReading,
  ActivationRequestView,
  ClientActivationAccessPort,
  ClientActivationState,
} from "@nilx-one/application";

import { ClientActivationGate } from "./client-activation-gate";
import { TransferCard } from "./transfer-card";

const ID = "0123456789abcdef0123456789abcdef";

const SYNCING: ActivationRequestView = {
  kind: "device",
  id: ID,
  role: "requester",
  status: "syncing",
  fromLabel: "iPhone · Telegram",
  toLabel: "Mac · Safari",
  createdAt: 1800000000,
  deadline: 1800000700,
  progress: {
    steps: [
      { step: "confirm", state: "done" },
      { step: "sync", state: "current" },
      { step: "switch", state: "waiting" },
    ],
    percent: 78,
    totalBytes: 1048576,
    uploadedBytes: 1048576,
    deliveredBytes: 614400,
  },
};

const LOGIN: ActivationRequestView = {
  kind: "login",
  id: ID,
  role: "requester",
  status: "pending",
  fromLabel: "iPhone · Telegram",
  toLabel: "Mac · Safari",
  createdAt: 1,
};

function reading(
  state: ClientActivationState,
  mayAct: boolean,
  request: ActivationRequestView | null,
): ActivationReading {
  return {
    kind: "state",
    view: {
      state,
      active: mayAct,
      mayAct,
      clientLabel: "Mac · Safari",
      activeClientLabel: "iPhone · Telegram",
      request,
      parked: null,
      missedAttempt: null,
    },
  };
}

function port(first: ActivationReading): ClientActivationAccessPort & {
  readonly requestActivation: ReturnType<typeof vi.fn>;
  readonly approveActivation: ReturnType<typeof vi.fn>;
} {
  return {
    readActivationState: vi.fn(async () => first),
    requestActivation: vi.fn(async () =>
      reading("activation_pending", false, {
        ...SYNCING,
        status: "pending",
        progress: {
          ...SYNCING.progress!,
          steps: [
            { step: "confirm", state: "current" },
            { step: "sync", state: "waiting" },
            { step: "switch", state: "waiting" },
          ],
          percent: 0,
        },
      }),
    ),
    cancelActivation: vi.fn(async () => first),
    approveActivation: vi.fn(async () => first),
    declineActivation: vi.fn(async () => first),
    uploadActivationSyncPart: vi.fn(async () => first),
    downloadActivationSyncPart: vi.fn(async () => ({
      kind: "unavailable" as const,
    })),
    completeActivation: vi.fn(async () => first),
    parkActivationPart: vi.fn(async () => first),
    downloadParkedPart: vi.fn(async () => ({ kind: "unavailable" as const })),
    acknowledgeParked: vi.fn(async () => first),
    dismissMissedAttempt: vi.fn(async () => first),
  };
}

function never(): never {
  throw new Error("unreachable");
}

async function renderGate(access: ClientActivationAccessPort) {
  const view = render(
    <ClientActivationGate access={access}>
      <button type="button">Walk</button>
    </ClientActivationGate>,
  );
  await act(async () => undefined);
  return view;
}

describe("TransferCard", () => {
  it("draws Core's steps, labels and percentage as given", () => {
    render(<TransferCard request={SYNCING} t={(key) => key} />);
    const steps = screen.getAllByRole("listitem");
    expect(steps.map((step) => step.dataset.state)).toEqual([
      "done",
      "current",
      "waiting",
    ]);
    expect(steps[1]).toHaveAttribute("aria-current", "step");
    expect(screen.getByRole("progressbar")).toHaveAttribute(
      "aria-valuenow",
      "78",
    );
    expect(screen.getByText("78%")).toBeInTheDocument();
    expect(screen.getByText("iPhone · Telegram")).toBeInTheDocument();
    expect(screen.getByText("Mac · Safari")).toBeInTheDocument();
  });

  it("shows a lower percentage when Core reports one", () => {
    const { rerender } = render(
      <TransferCard request={SYNCING} t={(key) => key} />,
    );
    rerender(
      <TransferCard
        request={{
          ...SYNCING,
          progress: { ...SYNCING.progress!, percent: 41 },
        }}
        t={(key) => key}
      />,
    );
    expect(screen.getByRole("progressbar")).toHaveAttribute(
      "aria-valuenow",
      "41",
    );
  });
});

describe("ClientActivationGate", () => {
  it("waits for an active browser session before mounting the game", async () => {
    const access = port({ kind: "unavailable" });
    const rememberActive = vi.fn();
    render(
      <ClientActivationGate
        access={access}
        onBrowserSessionState={rememberActive}
      >
        <button type="button">Walk</button>
      </ClientActivationGate>,
    );
    expect(screen.queryByRole("button", { name: "Walk" })).toBeNull();
    await screen.findByRole("heading", {
      name: "Could not check your game session",
    });
    expect(rememberActive).not.toHaveBeenCalled();
    vi.mocked(access.readActivationState).mockResolvedValueOnce(
      reading("active_elsewhere", false, null),
    );
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    await screen.findByRole("heading", { name: "Active on iPhone · Telegram" });
    expect(screen.queryByRole("button", { name: "Walk" })).toBeNull();
    expect(rememberActive).toHaveBeenCalledWith(false);
  });

  it("leaves the game alone while Core has no state to draw", async () => {
    await renderGate(port({ kind: "unavailable" }));
    expect(screen.getByRole("button", { name: "Walk" })).toBeVisible();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("freezes the game on an inactive client and asks to play here", async () => {
    const access = port(reading("active_elsewhere", false, null));
    const { container } = await renderGate(access);
    expect(
      screen.getByRole("heading", { name: "Active on iPhone · Telegram" }),
    ).toBeInTheDocument();
    expect(
      container.querySelector(".client-activation__world"),
    ).toHaveAttribute("inert");
    await userEvent.click(screen.getByRole("button", { name: "Play here" }));
    expect(access.requestActivation).toHaveBeenCalledOnce();
    expect(
      screen.getByRole("region", { name: "Moving the game" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeVisible();
  });

  it("shows a waiting sign-in as a prompt, not as a transfer", async () => {
    await renderGate(port(reading("activation_pending", false, LOGIN)));
    expect(
      screen.getByRole("dialog", {
        name: "Confirm sign-in on one active client",
      }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("progressbar")).toBeNull();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeVisible();
  });

  it("tells an approver a sign-in keeps the game here", async () => {
    await renderGate(port(reading("approval_requested", true, LOGIN)));
    expect(screen.getByText(/you keep playing here/)).toBeInTheDocument();
  });

  it("asks the active client to approve while the game keeps running", async () => {
    const access = port(
      reading("approval_requested", true, { ...SYNCING, status: "pending" }),
    );
    const { container } = await renderGate(access);
    const prompt = screen.getByRole("dialog", {
      name: "A sign-in attempt from Mac · Safari was noticed",
    });
    expect(
      container.querySelector(".client-activation__world"),
    ).not.toHaveAttribute("inert");
    await userEvent.click(
      within(prompt).getByRole("button", { name: "Approve" }),
    );
    expect(access.approveActivation).toHaveBeenCalledWith(ID);
  });

  it("names where the attempt came from and offers the password change", async () => {
    const access = {
      ...port(
        reading("approval_requested", true, {
          ...SYNCING,
          status: "pending",
          toPlace: "Kyiv, UA",
        }),
      ),
      readPasswordChangeUrl: vi.fn(
        async () => "https://auth.aiaiaiai.org/password?client_id=0x1",
      ),
    };
    await renderGate(access);
    const prompt = screen.getByRole("dialog", {
      name: "A sign-in attempt from Mac · Safari — Kyiv, UA was noticed",
    });
    expect(
      within(prompt).getByRole("link", {
        name: "Not you? Change the password",
      }),
    ).toHaveAttribute(
      "href",
      "https://auth.aiaiaiai.org/password?client_id=0x1",
    );
    expect(
      within(prompt).getByRole("button", { name: "Decline" }),
    ).toBeVisible();
  });

  it("shows a missed attempt to the active client until it was them", async () => {
    const missed: ActivationReading = {
      kind: "state",
      view: {
        state: "authenticated_active",
        active: true,
        mayAct: true,
        clientLabel: "iPhone · Telegram",
        activeClientLabel: null,
        request: null,
        parked: null,
        missedAttempt: {
          id: ID,
          label: "Mac · Safari",
          place: "Lviv, UA",
          attemptedAt: 1800000000,
        },
      },
    };
    const cleared: ActivationReading = {
      kind: "state",
      view: {
        ...(missed.kind === "state" ? missed.view : never()),
        missedAttempt: null,
      },
    };
    const access = {
      ...port(missed),
      dismissMissedAttempt: vi.fn(async () => cleared),
      readPasswordChangeUrl: vi.fn(
        async () => "https://auth.aiaiaiai.org/password?client_id=0x1",
      ),
    };
    const { container } = await renderGate(access);
    const notice = screen.getByRole("dialog", {
      name: "A sign-in attempt from Mac · Safari — Lviv, UA was noticed",
    });
    expect(
      within(notice).getByText("Nobody answered it within 15 minutes."),
    ).toBeVisible();
    expect(
      within(notice).getByRole("link", {
        name: "Not you? Change the password",
      }),
    ).toBeVisible();
    // The game is not frozen: the active client may act.
    expect(
      container.querySelector(".client-activation__world"),
    ).not.toHaveAttribute("inert");
    await userEvent.click(
      within(notice).getByRole("button", { name: "It was me" }),
    );
    expect(access.dismissMissedAttempt).toHaveBeenCalledWith(ID);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("offers no password link when the host does not name one", async () => {
    await renderGate(
      port(
        reading("approval_requested", true, { ...SYNCING, status: "pending" }),
      ),
    );
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("shows a notice the person may dismiss", async () => {
    await renderGate(
      port(
        reading("activation_expired", false, {
          ...SYNCING,
          status: "expired",
        }),
      ),
    );
    expect(
      screen.getByRole("heading", { name: "The request ran out of time." }),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(
      screen.getByRole("heading", { name: "Active on iPhone · Telegram" }),
    ).toBeInTheDocument();
  });

  it("applies parked data once active, then acknowledges it", async () => {
    const data = new Uint8Array([4, 5, 6]);
    const digest = "digest:3";
    const active = (parked: { totalBytes: number; digest: string } | null) => ({
      kind: "state" as const,
      view: {
        state: "authenticated_active" as const,
        active: true,
        mayAct: true,
        clientLabel: "Mac · Safari",
        activeClientLabel: null,
        request: null,
        parked,
        missedAttempt: null,
      },
    });
    const access = {
      ...port(active({ totalBytes: 3, digest })),
      downloadParkedPart: vi.fn(async () => ({
        kind: "bytes" as const,
        bytes: data,
      })),
      acknowledgeParked: vi.fn(async () => active(null)),
    };
    const applied: number[][] = [];
    render(
      <ClientActivationGate
        access={access}
        core={{
          activationSyncPart: async (total, offset) =>
            offset >= total
              ? { kind: "none" }
              : { kind: "part", offset, end: total, last: true },
          activationSyncDigest: async (bytes) => `digest:${bytes.length}`,
        }}
        payload={{
          build: () => new Uint8Array(),
          apply: (bytes) => {
            applied.push([...bytes]);
          },
        }}
      >
        <button type="button">Walk</button>
      </ClientActivationGate>,
    );
    await act(async () => undefined);
    await act(async () => undefined);
    expect(applied).toEqual([[4, 5, 6]]);
    expect(access.acknowledgeParked).toHaveBeenCalledWith(digest);
    expect(screen.getByRole("button", { name: "Walk" })).toBeVisible();
  });
});

// © 2026 aiaiaiai · aiaiaiai.org
// SPDX-License-Identifier: MPL-2.0

import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { chooseLocale } from "../../shell/localization";
import { DockQuickActions, DockSessions } from "./dock-tiles";

beforeEach(() => chooseLocale("en"));

describe("the sessions shelf", () => {
  const sessions = [
    {
      id: "current",
      icon: "browser",
      label: "Browser",
      detail: "Current session",
      current: true,
      connected: true,
    },
    {
      id: "telegram",
      icon: "telegram",
      label: "Telegram",
      detail: "Not connected",
      current: false,
      connected: false,
    },
  ] as const;

  it("opens the services from its title and from every tile", () => {
    const onOpen = vi.fn();
    render(
      <DockSessions sessions={sessions} loading={false} onOpen={onOpen} />,
    );
    const shelf = screen.getByRole("region", { name: "Sessions and devices" });
    for (const button of within(shelf).getAllByRole("button")) {
      fireEvent.click(button);
    }
    expect(onOpen).toHaveBeenCalledTimes(3);
  });

  it("checks this session only, and tells what is attached from what is not", () => {
    render(
      <DockSessions
        sessions={sessions}
        loading={false}
        onOpen={() => undefined}
      />,
    );
    const browser = screen.getByRole("button", { name: /^Browser/ });
    const telegram = screen.getByRole("button", { name: /^Telegram/ });
    expect(browser.querySelector(".dock-session__check")).not.toBeNull();
    expect(telegram.querySelector(".dock-session__check")).toBeNull();
    expect(telegram).toHaveAttribute("data-connected", "false");
    expect(telegram).toHaveTextContent("Not connected");
  });

  it("says the services are still on their way instead of listing none", () => {
    render(
      <DockSessions
        sessions={sessions.slice(0, 1)}
        loading
        onOpen={() => undefined}
      />,
    );
    expect(screen.getByRole("status")).toHaveTextContent(
      "Loading connections…",
    );
  });
});

describe("the quick actions shelf", () => {
  it("performs each action where it stands and opens the rest by its title", () => {
    const perform = vi.fn();
    const onOpen = vi.fn();
    render(
      <DockQuickActions
        onOpen={onOpen}
        actions={[
          { id: "world", icon: "world", label: "World", perform },
          {
            id: "xping",
            icon: "xping",
            label: "xPing",
            name: "xPing: under repair",
            lit: true,
            perform,
          },
        ]}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "World" }));
    expect(perform).toHaveBeenCalledOnce();
    const xping = screen.getByRole("button", { name: "xPing: under repair" });
    expect(xping).toHaveAttribute("data-lit", "true");
    expect(xping).toHaveTextContent(/^xPing$/);
    fireEvent.click(screen.getByRole("button", { name: "Quick actions" }));
    expect(onOpen).toHaveBeenCalledOnce();
  });
});

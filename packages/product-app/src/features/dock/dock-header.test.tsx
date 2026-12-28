// © 2026 aiaiaiai · aiaiaiai.org
// SPDX-License-Identifier: MPL-2.0

import { createEvent, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { chooseLocale } from "../../shell/localization";
import { DockHeader, type DockHeaderProps } from "./dock-header";

function header(overrides: Partial<DockHeaderProps> = {}) {
  return (
    <DockHeader
      status={{
        tone: "good",
        parts: ["sheet.status.online", "sheet.status.synced"],
      }}
      notices={0}
      attention={false}
      section="world"
      onNotices={() => undefined}
      onNavigate={() => undefined}
      {...overrides}
    />
  );
}

beforeEach(() => chooseLocale("en"));

describe("the Dock's header", () => {
  it("titles the page and says how things stand in one line", () => {
    const { container } = render(header());
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
      "Dock · 0x1",
    );
    expect(screen.getByText("Online · Synced")).toBeInTheDocument();
    expect(container.querySelector(".dock-dot")).toHaveAttribute(
      "data-tone",
      "good",
    );
  });

  it("counts what the bell holds, in its name too", () => {
    const onNotices = vi.fn();
    const { container, rerender } = render(header({ onNotices }));
    const badge = () => container.querySelector(".dock-round__badge");
    fireEvent.click(screen.getByRole("button", { name: "Notices" }));
    expect(onNotices).toHaveBeenCalledOnce();
    expect(badge()).toBeNull();

    rerender(header({ onNotices, notices: 3 }));
    expect(
      screen.getByRole("button", { name: "Notices: 3" }),
    ).toBeInTheDocument();
    expect(badge()).toHaveTextContent("3");

    rerender(header({ onNotices, notices: 12 }));
    expect(
      screen.getByRole("button", { name: "Notices: 12" }),
    ).toBeInTheDocument();
    expect(badge()).toHaveTextContent("9+");
  });

  it("leads to Settings with a real link that marks a waiting step", () => {
    const onNavigate = vi.fn();
    const { container, rerender } = render(header({ onNavigate }));
    const link = screen.getByRole("link", { name: "Settings" });
    expect(link).toHaveAttribute("href", "/settings");
    fireEvent.click(link);
    expect(onNavigate).toHaveBeenCalledExactlyOnceWith("/settings");

    // Opening it in a new tab is the browser's to do.
    const newTab = createEvent.click(link, { ctrlKey: true });
    fireEvent(link, newTab);
    expect(newTab.defaultPrevented).toBe(false);
    expect(onNavigate).toHaveBeenCalledOnce();

    rerender(header({ onNavigate, attention: true }));
    expect(
      screen.getByRole("link", { name: /^Settings — / }),
    ).toBeInTheDocument();
    expect(container.querySelectorAll(".dock-round__attention")).toHaveLength(
      1,
    );
  });
});

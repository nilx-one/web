// © 2026 aiaiaiai · aiaiaiai.org
// SPDX-License-Identifier: MPL-2.0

import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { chooseLocale } from "../../shell/localization";
import { DockNav, type DockTab } from "./dock-nav";

const TABS: readonly DockTab[] = ["dock", "map", "world", "actions"];

beforeEach(() => chooseLocale("en"));

describe("the Dock's navigation", () => {
  it("names every tab and says which one is showing", () => {
    render(
      <DockNav tabs={TABS} active="world" atRoot onSelect={() => undefined} />,
    );
    expect(
      screen.getByRole("navigation", { name: "Sections" }),
    ).toBeInTheDocument();
    expect(
      screen.getAllByRole("button").map((button) => button.textContent),
    ).toEqual(["Dock", "Map", "World", "Actions"]);
    expect(screen.getByRole("button", { name: "World" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(screen.getByRole("button", { name: "Dock" })).not.toHaveAttribute(
      "aria-current",
    );
  });

  it("keeps a tab lit under a screen opened from it, without calling it the page", () => {
    render(
      <DockNav
        tabs={TABS}
        active="actions"
        atRoot={false}
        onSelect={() => undefined}
      />,
    );
    expect(screen.getByRole("button", { name: "Actions" })).toHaveAttribute(
      "aria-current",
      "true",
    );
  });

  it("puts its light under the active tab", () => {
    render(
      <DockNav tabs={TABS} active="map" atRoot onSelect={() => undefined} />,
    );
    const nav = screen.getByRole("navigation");
    expect(nav.style.getPropertyValue("--dock-nav-count")).toBe("4");
    expect(nav.style.getPropertyValue("--dock-nav-index")).toBe("1");
  });

  it("reports every press, the active tab's too: it leads back to its root", () => {
    const onSelect = vi.fn();
    render(
      <DockNav tabs={TABS} active="dock" atRoot={false} onSelect={onSelect} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Map" }));
    fireEvent.click(screen.getByRole("button", { name: "Dock" }));
    expect(onSelect.mock.calls).toEqual([["map"], ["dock"]]);
  });
});

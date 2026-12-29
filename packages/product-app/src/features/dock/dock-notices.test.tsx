// © 2026 aiaiaiai · aiaiaiai.org
// SPDX-License-Identifier: MPL-2.0

import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { chooseLocale } from "../../shell/localization";
import { DockNotices } from "./dock-notices";

beforeEach(() => chooseLocale("en"));

describe("the notices behind the bell", () => {
  it("says it is quiet when there is nothing to say", () => {
    render(<DockNotices notices={[]} />);
    expect(screen.getByText(/^Quiet\./)).toBeInTheDocument();
    expect(screen.queryByRole("list")).toBeNull();
  });

  it("keeps each notice with what can be done about it", () => {
    const perform = vi.fn();
    const dismiss = vi.fn();
    render(
      <DockNotices
        notices={[
          {
            id: "map",
            tone: "bad",
            title: "Map unavailable",
            detail: "Please try again later.",
            action: { label: "Retry", perform },
          },
          { id: "saved", tone: "note", title: "Avaia saved", dismiss },
        ]}
      />,
    );
    const [map, saved] = screen.getAllByRole("listitem");
    if (map === undefined || saved === undefined) throw new Error("Missing");
    expect(map).toHaveTextContent("Please try again later.");
    fireEvent.click(within(map).getByRole("button", { name: "Retry" }));
    expect(perform).toHaveBeenCalledOnce();
    // It is still going on, so it cannot be put away.
    expect(within(map).getAllByRole("button")).toHaveLength(1);

    fireEvent.click(
      within(saved).getByRole("button", { name: "Dismiss: Avaia saved" }),
    );
    expect(dismiss).toHaveBeenCalledOnce();
  });
});

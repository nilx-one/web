// © 2026 aiaiaiai · aiaiaiai.org
// SPDX-License-Identifier: MPL-2.0

import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";

import { chooseLocale } from "../../shell/localization";
import { DockStateCard, shortCell } from "./dock-state-card";

const CELL = "8a1ec902c007fff";

beforeEach(() => chooseLocale("en"));

describe("how the Avaia is", () => {
  it("shows Core's needs as percent and what they make it do now", () => {
    render(
      <DockStateCard
        life={{ intent: "return_home", energy: 8_640, hunger: 1_249 }}
        cell={CELL}
        driving
      />,
    );
    const hunger = screen.getByRole("meter", { name: "Hunger" });
    expect(hunger).toHaveAttribute("aria-valuenow", "12");
    expect(hunger).toHaveTextContent("12%");
    const energy = screen.getByRole("meter", { name: "Energy" });
    expect(energy).toHaveAttribute("aria-valuenow", "86");
    expect(screen.getByText("Going home")).toBeInTheDocument();
    expect(screen.getByTitle(`Cell ${CELL}`)).toHaveTextContent(
      "8a1ec…fff · h3",
    );
  });

  it("measures nothing it was not told", () => {
    const { container, rerender } = render(
      <DockStateCard life={undefined} cell={undefined} driving={false} />,
    );
    expect(screen.queryByRole("meter")).toBeNull();
    expect(container.querySelector(".dock-gauge__fill")).toBeNull();
    expect(screen.getAllByText("—")).toHaveLength(3);
    expect(container.querySelector(".dock-chip")).toBeNull();
    expect(
      screen.getByText(
        "Hunger and energy are counted while the Avaia is at the wheel.",
      ),
    ).toBeInTheDocument();

    rerender(<DockStateCard life={undefined} cell={undefined} driving />);
    expect(
      screen.getByText("Waiting for the first readings…"),
    ).toBeInTheDocument();
  });

  it("leaves one gauge empty when Core sent only the other need", () => {
    render(
      <DockStateCard
        life={{ intent: "recover", energy: 0 }}
        cell={undefined}
        driving
      />,
    );
    expect(screen.queryByRole("meter", { name: "Hunger" })).toBeNull();
    // Nothing left is a reading, not a missing one.
    expect(screen.getByRole("meter", { name: "Energy" })).toHaveTextContent(
      "0%",
    );
    expect(screen.getByText("Resting")).toBeInTheDocument();
  });

  it("shortens a cell to its ends and leaves a short one alone", () => {
    expect(shortCell(CELL)).toBe("8a1ec…fff");
    expect(shortCell("8a1ec902c")).toBe("8a1ec902c");
  });
});

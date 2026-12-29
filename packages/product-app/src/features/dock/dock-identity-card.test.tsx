// © 2026 aiaiaiai · aiaiaiai.org
// SPDX-License-Identifier: MPL-2.0

import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { chooseLocale } from "../../shell/localization";
import {
  createBondDockViewState,
  type BondDockInput,
  type DockSeat,
} from "../map/bond-dock-view-model";
import {
  DockIdentityCard,
  DockLead,
  type DockIdentityCardProps,
} from "./dock-identity-card";

const onActivate = vi.fn();
const onOpenAvaia = vi.fn();
const onNavigate = vi.fn();

function card(
  seat: DockSeat,
  input: Partial<BondDockInput> = {},
  props: Partial<DockIdentityCardProps> = {},
) {
  const { places } = createBondDockViewState({
    pubDress: "0x0sky",
    avaiaPubDress: "x0skai",
    wheel: "avaia",
    avaia: "ready",
    avaiaConfiguration: "configured",
    focusable: true,
    downloadable: false,
    ...input,
  });
  return (
    <DockIdentityCard
      place={places[seat === "bond" ? 0 : 1]}
      level={{ level: 2, fill: 0.4 }}
      section="world"
      onActivate={onActivate}
      onOpenAvaia={onOpenAvaia}
      onNavigate={onNavigate}
      {...props}
    />
  );
}

const plate = () => document.querySelector(".dock-identity");
const level = () => document.querySelector(".dock-identity__level");

beforeEach(() => {
  chooseLocale("en");
  onActivate.mockReset();
  onOpenAvaia.mockReset();
  onNavigate.mockReset();
});

describe("an identity's place on the Dock", () => {
  it("says who it is, what it does and how far it has come", () => {
    render(card("avaia"));
    const focus = screen.getByRole("button", {
      name: "Focus the world on x0skai",
    });
    expect(focus).toHaveTextContent("Avaia");
    expect(focus).toHaveTextContent("x0skai");
    expect(focus).toHaveTextContent("driving");
    expect(level()).toHaveTextContent("Lv. 2");
    expect(
      document
        .querySelector<HTMLElement>(".dock-bar")
        ?.style.getPropertyValue("--fill"),
    ).toBe("0.4");
    expect(plate()).toHaveAttribute("data-driving", "true");

    fireEvent.click(focus);
    expect(onActivate).toHaveBeenCalledOnce();
    expect(onActivate.mock.calls[0]?.[0]).toMatchObject({ intent: "focus" });
  });

  it("says what the Avaia is doing in place of what it is", () => {
    render(card("avaia", {}, { doing: "Exploring" }));
    const focus = screen.getByRole("button", {
      name: "Focus the world on x0skai",
    });
    expect(focus).toHaveTextContent("Exploring");
    expect(focus).not.toHaveTextContent("driving");
  });

  it("opens the Avaia's screen by its chevron and the Bond's by a link", () => {
    const { unmount } = render(card("avaia"));
    fireEvent.click(screen.getByRole("button", { name: "Edit x0skai" }));
    expect(onOpenAvaia).toHaveBeenCalledOnce();
    unmount();

    render(card("bond"));
    const link = screen.getByRole("link", { name: "Edit 0x0sky" });
    expect(link).toHaveAttribute("href", "/identity");
    fireEvent.click(link);
    expect(onNavigate).toHaveBeenCalledExactlyOnceWith("/identity");
    expect(onActivate).not.toHaveBeenCalled();
  });

  it("is one control for an Avaia nobody has configured, with nothing earned", () => {
    render(
      card(
        "avaia",
        { wheel: "bond", avaiaConfiguration: "unconfigured" },
        { level: undefined },
      ),
    );
    const controls = screen.getAllByRole("button");
    expect(controls).toHaveLength(1);
    expect(controls[0]).toHaveAccessibleName("Set up x0skai");
    expect(controls[0]).toHaveTextContent("unconfigured");
    expect(level()).toBeNull();
    // Its chevron still points the way, for the eye only.
    expect(document.querySelector(".dock-identity__open")).toHaveAttribute(
      "aria-hidden",
      "true",
    );
    fireEvent.click(controls[0] as HTMLElement);
    expect(onActivate.mock.calls[0]?.[0]).toMatchObject({
      intent: "configure",
    });
  });

  it("offers the wheel to whoever only watches", () => {
    render(card("bond"));
    fireEvent.click(
      screen.getByRole("button", { name: "Take the wheel as 0x0sky" }),
    );
    expect(onActivate.mock.calls[0]?.[0]).toMatchObject({ intent: "wheel" });
    expect(plate()).toHaveAttribute("data-driving", "false");
  });
});

describe("the seam between the two", () => {
  it("points from whoever drives to whoever watches, and says so", () => {
    const { rerender } = render(
      <DockLead leader="bond" label="x0skai follows 0x0sky" />,
    );
    const seam = screen.getByRole("img", { name: "x0skai follows 0x0sky" });
    expect(seam).toHaveAttribute("data-leader", "bond");
    rerender(<DockLead leader="avaia" label="0x0sky follows x0skai" />);
    expect(
      screen.getByRole("img", { name: "0x0sky follows x0skai" }),
    ).toHaveAttribute("data-leader", "avaia");
  });
});

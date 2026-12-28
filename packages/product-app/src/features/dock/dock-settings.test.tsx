// © 2026 aiaiaiai · aiaiaiai.org
// SPDX-License-Identifier: MPL-2.0

import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { chooseLocale } from "../../shell/localization";
import { SILENT_SOUND } from "@nilx-one/host-contract";
import { createBondProvidersViewState } from "../identity/bond-providers-view-model";
import {
  DockAbout,
  DockSecurity,
  DockSettings,
  type DockSettingsProps,
} from "./dock-settings";

const onOpen = vi.fn();
const onNavigate = vi.fn();

function settings(overrides: Partial<DockSettingsProps> = {}) {
  return (
    <DockSettings
      pubDress="0x0sky"
      appearance="auto"
      dimension="volumetric"
      sound={undefined}
      model={undefined}
      finds={false}
      notices={0}
      services={undefined}
      security={false}
      contract={undefined}
      section="settings"
      onOpen={onOpen}
      onNavigate={onNavigate}
      {...overrides}
    />
  );
}

/** What each row says, its label and its value kept apart. */
function rows(): (string | null)[][] {
  return [
    ...within(screen.getByRole("list", { name: "Settings" })).getAllByRole(
      "listitem",
    ),
  ].map((row) => [
    row.querySelector(".dock-row__text")?.textContent ?? null,
    row.querySelector(".dock-row__value")?.textContent ?? null,
  ]);
}

beforeEach(() => {
  chooseLocale("en");
  window.localStorage.clear();
  onOpen.mockReset();
  onNavigate.mockReset();
});

describe("Settings on the Dock", () => {
  it("lists only what this host and this Bond can set", () => {
    render(settings());
    expect(rows().map(([label]) => label)).toEqual([
      "General",
      "Graphics",
      "Notices",
      "Connected services",
      "About 0x1",
    ]);
  });

  it("says what everything is set to, and opens each on its own screen", () => {
    render(
      settings({
        appearance: "dark",
        dimension: "flat",
        sound: { ...SILENT_SOUND, supported: true },
        model: { waiting: true },
        finds: true,
        notices: 4,
        security: true,
        contract: "0.1.0",
      }),
    );
    expect(rows()).toEqual([
      ["General", "English"],
      ["Graphics", "Dark · 2D"],
      ["Sound and voices", expect.any(String)],
      ["On-device model", null],
      ["Finds", null],
      ["Notices", "4"],
      ["Connected services", null],
      ["Security", null],
      ["About 0x1", "0.1.0"],
    ]);
    for (const button of within(
      screen.getByRole("list", { name: "Settings" }),
    ).getAllByRole("button")) {
      fireEvent.click(button);
    }
    expect(onOpen.mock.calls.flat()).toEqual([
      "general",
      "graphics",
      "sounds",
      "model",
      "finds",
      "notices",
      "providers",
      "security",
      "about",
    ]);
  });

  it("marks the one row a next step waits behind", () => {
    const { container } = render(settings({ model: { waiting: true } }));
    const marks = container.querySelectorAll(".attention-dot");
    expect(marks).toHaveLength(1);
    expect(marks[0]?.closest(".dock-row")).toHaveTextContent("On-device model");
  });

  it("shows the attached services by their marks, each with its name", () => {
    const { connected } = createBondProvidersViewState([
      { provider: "telegram" },
      { provider: "discord" },
    ]);
    render(settings({ services: connected }));
    expect(screen.getByRole("img", { name: "Telegram" })).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Discord" })).toBeInTheDocument();
    expect(screen.queryByRole("img", { name: "GitHub" })).toBeNull();
  });

  it("leads to the Bond itself by its own route", () => {
    render(settings());
    const link = screen.getByRole("link", { name: /0x0sky/ });
    expect(link).toHaveAttribute("href", "/identity");
    fireEvent.click(link);
    expect(onNavigate).toHaveBeenCalledExactlyOnceWith("/identity");
  });
});

describe("Security on the Dock", () => {
  it("offers only the ways this session really has", () => {
    const onLogout = vi.fn();
    const onMigrateToAis = vi.fn();
    const { rerender } = render(
      <DockSecurity onLogout={onLogout} onMigrateToAis={undefined} />,
    );
    expect(screen.getAllByRole("button")).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
    expect(onLogout).toHaveBeenCalledOnce();

    rerender(
      <DockSecurity onLogout={undefined} onMigrateToAis={onMigrateToAis} />,
    );
    expect(screen.queryByRole("button", { name: "Sign out" })).toBeNull();
    fireEvent.click(screen.getByRole("button"));
    expect(onMigrateToAis).toHaveBeenCalledOnce();
    expect(screen.queryByText(/ends this session on this device/)).toBeNull();
  });
});

describe("About on the Dock", () => {
  it("repeats the runtime's own words and never a contract nobody answered", () => {
    const { container, rerender } = render(
      <DockAbout
        runtime={{
          tone: "ready",
          label: "Shared Core ready",
          detail: "Contract 0.1.0 is available to the Web client.",
        }}
        contract="0.1.0"
        hostLabel="browser host"
      />,
    );
    const list = screen.getByRole("list", { name: "About 0x1" });
    expect(list).toHaveTextContent("Shared Core ready");
    expect(list).toHaveTextContent("Contract0.1.0");
    expect(container.querySelector(".dock-dot")).toHaveAttribute(
      "data-tone",
      "good",
    );

    rerender(
      <DockAbout
        runtime={{ tone: "blocked", label: "Shared Core required", detail: "" }}
        contract={undefined}
        hostLabel="browser host"
      />,
    );
    expect(screen.queryByText("Contract")).toBeNull();
    expect(container.querySelector(".dock-dot")).toHaveAttribute(
      "data-tone",
      "bad",
    );
  });
});

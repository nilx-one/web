// © 2026 aiaiaiai · aiaiaiai.org
// SPDX-License-Identifier: MPL-2.0

import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { chooseLocale } from "../../shell/localization";
import {
  DockOrganizations,
  type BondOrganizations,
} from "./dock-organizations";

const onCreate = vi.fn();

function organizations(overrides: Partial<BondOrganizations> = {}) {
  return (
    <DockOrganizations
      organizations={{
        loading: false,
        items: [],
        busy: false,
        onCreate,
        ...overrides,
      }}
    />
  );
}

const submit = () =>
  screen.getByRole("button", { name: "Create organization" });

beforeEach(() => {
  chooseLocale("en");
  onCreate.mockReset();
});

describe("the organizations behind a Bond", () => {
  it("lists what the service answered, each with the role it gave", () => {
    render(
      organizations({
        items: [
          { pubDress: "0xda-atelier", role: "owner", createdAt: 1 },
          { pubDress: "0xda-harbour", role: "night_keeper", createdAt: 2 },
        ],
      }),
    );
    const list = screen.getByRole("list", { name: "Organizations" });
    expect(list).toHaveTextContent("0xda-atelierOwner");
    // A role this client does not know is still said, not hidden or guessed.
    expect(list).toHaveTextContent("0xda-harbournight keeper");
  });

  it("tells waiting, a refusal and an empty list apart", () => {
    const { rerender } = render(organizations({ loading: true }));
    expect(screen.getByRole("status")).toHaveTextContent(
      "Loading organizations…",
    );
    rerender(organizations({ error: "forbidden" }));
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Unable to load organizations: forbidden",
    );
    rerender(organizations());
    expect(
      screen.getByText("This Bond is not part of an organization yet."),
    ).toBeInTheDocument();
    expect(screen.queryByRole("list")).toBeNull();
  });

  it("asks for a Business Bond by its address and the role taken in it", () => {
    render(organizations());
    expect(submit()).toBeDisabled();
    fireEvent.change(screen.getByLabelText("pub_dress"), {
      target: { value: "  0xda-atelier " },
    });
    fireEvent.change(screen.getByLabelText("Your role"), {
      target: { value: "maintainer" },
    });
    fireEvent.click(submit());
    expect(onCreate).toHaveBeenCalledExactlyOnceWith(
      "0xda-atelier",
      "maintainer",
    );
  });

  it("asks once while the service is still answering", () => {
    render(organizations({ busy: true, feedback: "Waiting for the service" }));
    expect(screen.getByLabelText("pub_dress")).toBeDisabled();
    expect(screen.getByRole("button", { name: "Creating…" })).toBeDisabled();
    expect(screen.getByRole("status")).toHaveTextContent(
      "Waiting for the service",
    );
  });
});

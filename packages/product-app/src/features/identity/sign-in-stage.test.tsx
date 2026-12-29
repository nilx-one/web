// © 2026 aiaiaiai · aiaiaiai.org
// SPDX-License-Identifier: MPL-2.0

import { render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { applyAppearance } from "../../shell/appearance";
import { chooseLocale } from "../../shell/localization";
import { SignInStage, SignInTitle } from "./sign-in-stage";

const chrome = document.createElement("meta");
chrome.setAttribute("name", "theme-color");

beforeEach(() => {
  document.head.append(chrome);
  applyAppearance("light");
});

afterEach(() => {
  chrome.remove();
  chooseLocale("auto");
  window.localStorage.clear();
});

const stage = (waiting?: boolean) => (
  <SignInStage
    hostLabel="browser host"
    safeArea={{ top: 24, right: 0, bottom: 34, left: 0 }}
    titleId="title"
    waiting={waiting}
  >
    <h1 id="title">
      <SignInTitle text="Sign in to 0x1" />
    </h1>
  </SignInStage>
);

describe("the page before the world", () => {
  it("names itself, its host and its way past the frame", () => {
    render(stage());

    expect(
      within(screen.getByRole("main")).getByRole("region", {
        name: "Sign in to 0x1",
      }),
    ).toBeVisible();
    expect(
      screen.getByRole("link", { name: "Skip to content" }),
    ).toHaveAttribute("href", "#main-content");
    expect(screen.getByRole("link", { name: "0x1 home" })).toHaveAttribute(
      "href",
      "/",
    );
    expect(screen.getByRole("contentinfo")).toHaveTextContent(
      "Current host: browser host",
    );
  });

  it("keeps clear of what the host puts over the page", () => {
    const { container } = render(stage());
    const style = container.querySelector<HTMLElement>(".sign-in-stage")?.style;

    expect(style?.getPropertyValue("--safe-top")).toBe("24px");
    expect(style?.getPropertyValue("--safe-bottom")).toBe("34px");
  });

  it("stands in the city of the reader's language", () => {
    for (const [locale, city, name] of [
      ["en", "kyiv", "Kyiv"],
      ["uk-UA", "kyiv", "Київ"],
      ["ru-RU", "petersburg", ""],
    ] as const) {
      chooseLocale(locale);
      const { container, unmount } = render(stage());

      expect(container.querySelector(".sign-in-stage")).toHaveAttribute(
        "data-city",
        city,
      );
      expect(
        container.querySelector(".sign-in-stage__hologram"),
      ).toHaveTextContent(name === "" ? /^$/ : name);
      unmount();
    }
  });

  it("says nothing about its scenery to a reader who cannot see it", () => {
    const { container } = render(stage());

    for (const part of ["scene", "company", "hologram"])
      expect(
        container.querySelector(`.sign-in-stage__${part}`),
      ).toHaveAttribute("aria-hidden", "true");
  });

  it("brings the evening only once somebody has to sign in", () => {
    const { container, rerender, unmount } = render(stage(true));

    expect(container.querySelector(".sign-in-stage__scene")).toBeNull();
    expect(chrome).toHaveAttribute("content", "#f3f8fc");

    rerender(stage(false));

    expect(container.querySelector(".sign-in-stage__scene")).not.toBeNull();
    expect(chrome).toHaveAttribute("content", "#8f97cc");
    applyAppearance("dark");
    expect(chrome).toHaveAttribute("content", "#1c2340");

    unmount();

    expect(chrome).toHaveAttribute("content", "#121116");
  });
});

describe("a title on the panel", () => {
  it("lifts out the name it is about and reads as one line", () => {
    render(
      <h1>
        <SignInTitle text="Перенести цей Bond до aiaiaiai" name="aiaiaiai" />
      </h1>,
    );

    expect(
      screen.getByRole("heading", { name: "Перенести цей Bond до aiaiaiai" }),
    ).toBeVisible();
    expect(screen.getByText("aiaiaiai")).toHaveClass("identity-copy__name");
  });

  it("stays plain where the name is not in it", () => {
    const { container } = render(<SignInTitle text="Welcome back." />);

    expect(container.innerHTML).toBe("Welcome back.");
  });
});

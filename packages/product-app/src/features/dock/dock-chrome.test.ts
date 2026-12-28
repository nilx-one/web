// © 2026 aiaiaiai · aiaiaiai.org
// SPDX-License-Identifier: MPL-2.0

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { dockChrome } from "./dock-chrome";

const VIEWPORT = 800;
const height = window.innerHeight;

/** jsdom lays nothing out, so a box says where it would stand. */
function box(selector: string, left: number, top: number, right: number): void {
  const element = document.querySelector(selector);
  if (element === null) throw new Error(`${selector} is not on the page.`);
  element.getBoundingClientRect = () =>
    DOMRect.fromRect({
      x: left,
      y: top,
      width: right - left,
      height: VIEWPORT - top,
    });
}

const world = () => document.querySelector(".world");

beforeEach(() => {
  window.innerHeight = VIEWPORT;
  document.body.innerHTML = `
    <div class="app-shell">
      <div class="world"></div>
      <div class="app-shell__bottom">
        <div class="app-shell__dock"></div>
        <nav></nav>
      </div>
    </div>`;
  box(".app-shell__bottom", 0, 500, 390);
  box(".app-shell__dock", 24, 80, 474);
  box("nav", 12, 720, 378);
});

afterEach(() => {
  window.innerHeight = height;
  document.body.innerHTML = "";
});

describe("what the Dock covers of the world", () => {
  it("covers the lower part of the view while the sheet stands", () => {
    expect(dockChrome(world(), "compact", true)).toEqual({
      bottom: 300,
      left: 0,
    });
  });

  it("covers no more than the navigation once the sheet is folded", () => {
    expect(dockChrome(world(), "compact", false)).toEqual({
      bottom: 80,
      left: 0,
    });
    expect(dockChrome(world(), "wide", false)).toEqual({ bottom: 80, left: 0 });
  });

  it("stands at the left of a wide view and leaves its height alone", () => {
    expect(dockChrome(world(), "wide", true)).toEqual({ bottom: 0, left: 474 });
  });

  it("never asks the camera for more than it can give", () => {
    box(".app-shell__bottom", 0, 40, 390);
    expect(dockChrome(world(), "compact", true)?.bottom).toBeCloseTo(
      VIEWPORT * 0.62,
    );
  });

  it("answers nothing where there is no layout to measure", () => {
    expect(dockChrome(null, "compact", true)).toBeUndefined();
    expect(dockChrome(document.body, "compact", true)).toBeUndefined();
    box(".app-shell__bottom", 0, VIEWPORT, 0);
    expect(dockChrome(world(), "compact", true)).toBeUndefined();
  });
});

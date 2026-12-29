// © 2026 aiaiaiai · aiaiaiai.org
// SPDX-License-Identifier: MPL-2.0

import { describe, expect, it } from "vitest";

import {
  detailUnder,
  dockDepth,
  dockTabOf,
  isTabScreen,
  openedDetail,
} from "./dock-screens";

describe("the Dock's screens", () => {
  it("tells the navigation's screens from the ones opened on them", () => {
    expect(isTabScreen("world")).toBe(true);
    expect(isTabScreen("actions")).toBe(true);
    expect(isTabScreen("business")).toBe(true);
    expect(isTabScreen("inventory")).toBe(false);
    expect(isTabScreen(undefined)).toBe(false);
  });

  it("remembers the tab a screen was opened on, and Back returns to it", () => {
    const actions = openedDetail("world", "actions", undefined);
    expect(actions).toEqual({ section: "world", detail: "actions" });

    const inventory = openedDetail("world", "inventory", actions, "avaia");
    expect(inventory).toEqual({
      section: "world",
      detail: "inventory",
      subject: "avaia",
      from: "actions",
    });
    expect(dockTabOf(inventory)).toBe("actions");
    expect(detailUnder(inventory)).toEqual(actions);

    // One more step in keeps the same tab under it.
    const avatar = openedDetail("world", "avatar", inventory, "bond");
    expect(avatar.from).toBe("actions");
  });

  it("has nothing under a screen opened from the Dock's own home", () => {
    const providers = openedDetail("world", "providers", undefined);
    expect(providers).toEqual({ section: "world", detail: "providers" });
    expect(dockTabOf(providers)).toBeUndefined();
    expect(detailUnder(providers)).toBeUndefined();
    expect(detailUnder(undefined)).toBeUndefined();
  });

  it("does not stack one tab on another", () => {
    const world = openedDetail("world", "world", undefined);
    const actions = openedDetail("world", "actions", world);
    expect(actions.from).toBeUndefined();
    expect(dockTabOf(actions)).toBe("actions");
  });

  it("orders peers to the right and steps further in", () => {
    const home = dockDepth("world", false, undefined);
    const world = dockDepth("world", false, "world");
    const actions = dockDepth("world", false, "actions");
    const inventory = dockDepth("world", false, "inventory");
    const settings = dockDepth("settings", false, undefined);
    const graphics = dockDepth("settings", false, "graphics");
    expect(home).toBe(0);
    expect(world).toBeGreaterThan(home);
    expect(actions).toBeGreaterThan(world);
    expect(inventory).toBeGreaterThan(actions);
    expect(settings).toBe(1);
    expect(graphics).toBe(2);
    expect(dockDepth("identity", true, undefined)).toBe(2);
  });
});

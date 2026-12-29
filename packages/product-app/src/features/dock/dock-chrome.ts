// © 2026 aiaiaiai · aiaiaiai.org
// SPDX-License-Identifier: MPL-2.0

import type { ShellPresentation } from "../../shell/shell-presentation";

/** How much of the world the Dock covers, in pixels from the viewport's edge. */
export interface DockChrome {
  readonly bottom: number;
  readonly left: number;
}

/**
 * The most of the viewport's height the camera gives up to the Dock. A sheet
 * pulled over the whole world must not push the body out at the top.
 */
const MOST_COVERED = 0.62;

/**
 * What the Dock covers right now, as it is laid out: the lower part of the
 * view, or the left of it on a wide one. `open` is what the sheet is on its
 * way to, so a sheet still leaving is already out of the way. Undefined when
 * there is no layout to measure.
 */
export function dockChrome(
  world: Element | null,
  presentation: ShellPresentation,
  open: boolean,
): DockChrome | undefined {
  const layer = world
    ?.closest(".app-shell")
    ?.querySelector(".app-shell__bottom");
  const viewport = globalThis.innerHeight;
  if (layer === null || layer === undefined || !(viewport > 0)) {
    return undefined;
  }
  if (presentation === "wide" && open) {
    const dock = layer.querySelector(".app-shell__dock");
    const right = dock?.getBoundingClientRect().right ?? 0;
    return right > 0 ? { bottom: 0, left: right } : undefined;
  }
  const covering = open ? layer : (layer.querySelector("nav") ?? layer);
  const box = covering.getBoundingClientRect();
  if (!(box.height > 0)) return undefined;
  return {
    bottom: Math.min(viewport - box.top, viewport * MOST_COVERED),
    left: 0,
  };
}

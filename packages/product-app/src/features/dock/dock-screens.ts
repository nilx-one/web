// © 2026 aiaiaiai · aiaiaiai.org
// SPDX-License-Identifier: MPL-2.0

import type { ShellSection } from "../../shell/routes";
import type { AvatarSubject } from "../identity/avatar-editor-view-model";
import type { DockTab } from "./dock-nav";

/** The navigation's screens beside the Dock's own home and the bare map. */
export type DockTabScreen = Exclude<DockTab, "dock" | "map">;

/** A screen of the Dock's own stack, never a separate route. */
export type DockDetail =
  | DockTabScreen
  | "providers"
  | "avaia"
  | "avatar"
  | "inventory"
  | "notices"
  | "xping"
  // What the list in Settings opens.
  | "general"
  | "graphics"
  | "sounds"
  | "model"
  | "finds"
  | "security"
  | "about";

/**
 * Detail is scoped to the section that opened it, so leaving that section
 * abandons it without a state synchronisation effect.
 */
export interface DockDetailState {
  readonly section: ShellSection;
  readonly detail: DockDetail;
  /** Whose body or inventory the screen was opened for. */
  readonly subject?: AvatarSubject;
  /** The navigation tab it was opened on, which is where Back returns to. */
  readonly from?: DockTabScreen;
}

const TAB_SCREENS: readonly DockDetail[] = ["world", "actions", "business"];

export function isTabScreen(
  detail: DockDetail | undefined,
): detail is DockTabScreen {
  return detail !== undefined && TAB_SCREENS.includes(detail);
}

/** The navigation tab a screen stands on: its own, or the one under it. */
export function dockTabOf(
  state: DockDetailState | undefined,
): DockTabScreen | undefined {
  if (state === undefined) return undefined;
  return isTabScreen(state.detail) ? state.detail : state.from;
}

/** A screen opened above the one that is showing, which it remembers. */
export function openedDetail(
  section: ShellSection,
  detail: DockDetail,
  current: DockDetailState | undefined,
  subject?: AvatarSubject,
): DockDetailState {
  const from = isTabScreen(detail) ? undefined : dockTabOf(current);
  return {
    section,
    detail,
    ...(subject === undefined ? {} : { subject }),
    ...(from === undefined ? {} : { from }),
  };
}

/** What Back leads to: the tab a screen was opened on, else its section. */
export function detailUnder(
  state: DockDetailState | undefined,
): DockDetailState | undefined {
  return state?.from === undefined
    ? undefined
    : { section: state.section, detail: state.from };
}

/**
 * How far from the Dock's home a screen is, which decides whether it arrives
 * as one more step in or as the way back. The navigation's screens are peers
 * of the home: each one only stands a little to the right of the last.
 */
export function dockDepth(
  section: ShellSection,
  editing: boolean,
  detail: DockDetail | undefined,
): number {
  if (section === "world" && isTabScreen(detail)) {
    return (TAB_SCREENS.indexOf(detail) + 1) / 10;
  }
  return (
    (section === "world" ? 0 : 1) +
    (editing ? 1 : 0) +
    (detail === undefined ? 0 : 1)
  );
}

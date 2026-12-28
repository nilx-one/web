// © 2026 aiaiaiai · aiaiaiai.org
// SPDX-License-Identifier: MPL-2.0

import type { Translate } from "../../shell/localization";
import type { ProviderRowViewState } from "../identity/bond-providers-view-model";
import type { DockIconName } from "./dock-icon";
import type { DockSession } from "./dock-tiles";

/** As many as the Dock's shelf shows; the rest is one press away. */
const SHOWN = 3;

type HostKind = "browser" | "telegram" | "discord" | "native";

/** The host names itself in the runtime's own words, never a person's. */
function hostKind(hostLabel: string): HostKind {
  const kind = hostLabel.split(" ", 1)[0];
  return kind === "telegram" || kind === "discord" || kind === "native"
    ? kind
    : "browser";
}

const HOST_ICONS: Readonly<Record<HostKind, DockIconName>> = {
  browser: "browser",
  telegram: "telegram",
  discord: "discord",
  native: "device",
};

/**
 * This session first, then the services attached to the Bond, then the ones
 * that could be. Nothing tells this client about the Bond's other sessions,
 * so it never lists any: a service is attached, not signed in.
 */
export function dockSessions(
  hostLabel: string,
  providers: readonly ProviderRowViewState[],
  t: Translate,
): readonly DockSession[] {
  const host = hostKind(hostLabel);
  const current: DockSession = {
    id: "current",
    icon: HOST_ICONS[host],
    label:
      host === "telegram"
        ? "Telegram"
        : host === "discord"
          ? "Discord"
          : t(host === "native" ? "sessions.native" : "sessions.browser"),
    detail: t("sessions.current"),
    current: true,
    connected: true,
  };
  const services = providers
    .filter((row) => row.provider !== host)
    .map((row): DockSession => ({
      id: row.provider,
      icon: row.provider,
      label: row.label,
      detail: t(row.connected ? "dock.connected" : "dock.notConnected"),
      current: false,
      connected: row.connected,
    }));
  return [
    current,
    ...services.filter((service) => service.connected),
    ...services.filter((service) => !service.connected),
  ].slice(0, SHOWN);
}

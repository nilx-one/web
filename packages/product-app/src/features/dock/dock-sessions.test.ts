// © 2026 aiaiaiai · aiaiaiai.org
// SPDX-License-Identifier: MPL-2.0

import type { BondProviderType } from "@nilx-one/application";
import { describe, expect, it } from "vitest";

import { translate } from "../../shell/localization";
import type { ProviderRowViewState } from "../identity/bond-providers-view-model";
import { dockSessions } from "./dock-sessions";

const t = (key: Parameters<typeof translate>[1]) => translate("en", key);

function row(
  provider: BondProviderType,
  label: string,
  connected: boolean,
): ProviderRowViewState {
  return {
    provider,
    label,
    connected,
    status: connected ? "Connected" : "Not connected",
    openUrl: undefined,
    openKind: undefined,
    openLabel: `Open ${label}`,
    connectHref: `/auth?provider=${provider}&intent=connect`,
    connectLabel: `Connect ${label}`,
    disconnectLabel: `Disconnect ${label}`,
  };
}

const rows = [
  row("telegram", "Telegram", false),
  row("discord", "Discord", true),
  row("github", "GitHub", true),
];

describe("the sessions on the Dock", () => {
  it("shows this session first, then what is attached, three at most", () => {
    const sessions = dockSessions("browser host", rows, t);
    expect(
      sessions.map(({ id, label, detail }) => [id, label, detail]),
    ).toEqual([
      ["current", "Browser", "Current session"],
      ["discord", "Discord", "Connected"],
      ["github", "GitHub", "Connected"],
    ]);
    expect(sessions.map((session) => session.current)).toEqual([
      true,
      false,
      false,
    ]);
  });

  it("offers what could be attached once nothing attached is left to show", () => {
    const sessions = dockSessions(
      "browser host",
      [row("telegram", "Telegram", false), row("discord", "Discord", true)],
      t,
    );
    expect(sessions.map(({ id, connected }) => [id, connected])).toEqual([
      ["current", true],
      ["discord", true],
      ["telegram", false],
    ]);
  });

  it("names the host this session runs in, and never lists it twice", () => {
    const sessions = dockSessions("telegram host", rows, t);
    expect(sessions[0]).toMatchObject({
      id: "current",
      icon: "telegram",
      label: "Telegram",
    });
    expect(sessions.slice(1).map((session) => session.id)).toEqual([
      "discord",
      "github",
    ]);
    expect(dockSessions("discord host", rows, t)[0]?.label).toBe("Discord");
    expect(dockSessions("native host", rows, t)[0]).toMatchObject({
      icon: "device",
      label: "App",
    });
  });

  it("claims no other session: with no services known there is only this one", () => {
    expect(dockSessions("browser host", [], t)).toHaveLength(1);
  });
});

// © 2026 aiaiaiai · aiaiaiai.org
// SPDX-License-Identifier: MPL-2.0

import type { TranslationKey } from "../../shell/localization";
import type { PubInfoSync } from "../progression/use-pub-info-sync";

export type DockStatusTone = "good" | "busy" | "bad";

export interface DockStatus {
  readonly tone: DockStatusTone;
  /** Said one after another, the most important first. */
  readonly parts: readonly TranslationKey[];
}

export interface DockStatusInput {
  /** What the browser says about this device's connection. */
  readonly online: boolean;
  /** The shared Core as the runtime reports it. */
  readonly core: "loading" | "ready" | "blocked";
  /** The world has settled and can be played in. */
  readonly worldReady: boolean;
  /** Absent when this host has no service to be in step with. */
  readonly sync: PubInfoSync | undefined;
}

const SYNC_PARTS: Readonly<Record<PubInfoSync, TranslationKey>> = {
  synced: "sheet.status.synced",
  syncing: "sheet.status.syncing",
  unsynced: "sheet.status.unsynced",
};

/**
 * The line under the Dock's name. It only repeats what something answered:
 * the browser for the connection, Core for the runtime, the identity service
 * for the sync. Without such a service it says the world is ready instead of
 * claiming a sync nobody confirmed.
 */
export function dockStatus({
  online,
  core,
  worldReady,
  sync,
}: DockStatusInput): DockStatus {
  if (core === "blocked") {
    return { tone: "bad", parts: ["sheet.status.unavailable"] };
  }
  if (!online) {
    return {
      tone: "bad",
      parts:
        sync === undefined || sync === "synced"
          ? ["sheet.status.offline"]
          : ["sheet.status.offline", "sheet.status.unsynced"],
    };
  }
  if (core === "loading" || !worldReady) {
    return { tone: "busy", parts: ["sheet.status.starting"] };
  }
  return {
    tone: sync === undefined || sync === "synced" ? "good" : "busy",
    parts: [
      "sheet.status.online",
      sync === undefined ? "sheet.status.playing" : SYNC_PARTS[sync],
    ],
  };
}

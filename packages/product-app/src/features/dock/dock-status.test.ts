// © 2026 aiaiaiai · aiaiaiai.org
// SPDX-License-Identifier: MPL-2.0

import { describe, expect, it } from "vitest";

import { dockStatus, type DockStatusInput } from "./dock-status";

const settled: DockStatusInput = {
  online: true,
  core: "ready",
  worldReady: true,
  sync: "synced",
};

describe("the line under the Dock's name", () => {
  it("says synced only when the service took what this device earned", () => {
    expect(dockStatus(settled)).toEqual({
      tone: "good",
      parts: ["sheet.status.online", "sheet.status.synced"],
    });
    expect(dockStatus({ ...settled, sync: "syncing" })).toEqual({
      tone: "busy",
      parts: ["sheet.status.online", "sheet.status.syncing"],
    });
    expect(dockStatus({ ...settled, sync: "unsynced" })).toEqual({
      tone: "busy",
      parts: ["sheet.status.online", "sheet.status.unsynced"],
    });
  });

  it("claims no sync on a host that has nothing to be in step with", () => {
    expect(dockStatus({ ...settled, sync: undefined })).toEqual({
      tone: "good",
      parts: ["sheet.status.online", "sheet.status.playing"],
    });
  });

  it("is still waking up until Core has answered and the world settled", () => {
    const starting = { tone: "busy", parts: ["sheet.status.starting"] };
    expect(dockStatus({ ...settled, core: "loading" })).toEqual(starting);
    expect(dockStatus({ ...settled, worldReady: false })).toEqual(starting);
  });

  it("puts a lost connection before everything that needs one", () => {
    expect(
      dockStatus({ ...settled, online: false, worldReady: false }),
    ).toEqual({ tone: "bad", parts: ["sheet.status.offline"] });
    // What is waiting to be sent is worth knowing while there is no way out.
    expect(
      dockStatus({ ...settled, online: false, sync: "unsynced" }).parts,
    ).toEqual(["sheet.status.offline", "sheet.status.unsynced"]);
  });

  it("puts a refused Core before a lost connection", () => {
    expect(dockStatus({ ...settled, core: "blocked", online: false })).toEqual({
      tone: "bad",
      parts: ["sheet.status.unavailable"],
    });
  });
});

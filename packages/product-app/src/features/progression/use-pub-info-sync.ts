// © 2026 aiaiaiai · aiaiaiai.org
// SPDX-License-Identifier: MPL-2.0

import type { PubInfoAccessPort } from "@nilx-one/application";
import { useEffect, useState } from "react";

import { publishProgression, subscribeProgression } from "./progression";

/** Whether the identity service holds what this device has earned so far. */
export type PubInfoSync = "syncing" | "synced" | "unsynced";

/**
 * Keeps one Bond's activity experience in step with `pub_info`: offers what
 * this device has not published yet, and adopts the report the service
 * redistributes. That report is the owner's assertion, labeled
 * `authority: "client"`. A host that cannot publish simply does not pass a
 * port, and then there is nothing to be in step with.
 *
 * The answer is the service's last word: it changes when an offer is taken or
 * refused, never on the hope that one will be.
 */
export function usePubInfoSync(
  owner: string,
  port: PubInfoAccessPort | undefined,
): PubInfoSync | undefined {
  const [answer, setAnswer] = useState<{
    readonly owner: string;
    readonly port: PubInfoAccessPort;
    readonly taken: boolean;
  }>();
  useEffect(() => {
    if (port === undefined) return;
    let cancelled = false;
    let queued = false;
    const schedule = (): void => {
      if (cancelled || queued) return;
      queued = true;
      queueMicrotask(() => {
        queued = false;
        if (cancelled) return;
        void publishProgression(owner, port).then((taken) => {
          if (cancelled || taken === undefined) return;
          setAnswer((current) =>
            current?.owner === owner &&
            current.port === port &&
            current.taken === taken
              ? current
              : { owner, port, taken },
          );
        });
      });
    };
    schedule();
    const unsubscribe = subscribeProgression(schedule);
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [owner, port]);

  if (port === undefined) return undefined;
  if (answer?.owner !== owner || answer.port !== port) return "syncing";
  return answer.taken ? "synced" : "unsynced";
}

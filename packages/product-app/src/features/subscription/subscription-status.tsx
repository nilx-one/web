// © 2026 aiaiaiai · aiaiaiai.org
// SPDX-License-Identifier: MPL-2.0

import {
  createContext,
  useContext,
  useEffect,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import type {
  CoreRuntimePort,
  SubscriptionSnapshot,
  SubscriptionStatus,
  SubscriptionStatusPort,
} from "@nilx-one/application";
import { useLocalization } from "../../shell/localization";
import "./subscription.css";
import {
  createSubscriptionPreview,
  type SubscriptionPreviewPhase,
} from "./subscription-preview";

const noPreviewSubscribe = () => () => {};
const noPreviewSnapshot = () => undefined;

const UNKNOWN: SubscriptionStatus = { kind: "unknown" };
interface StatusContext {
  owner: string;
  avaia: string | undefined;
  status: SubscriptionStatus;
  /** When the authority's record ends, beside the status Core read from it. */
  endsAt?: number | undefined;
  preview?: SubscriptionPreviewPhase | undefined;
}
const Context = createContext<StatusContext>({
  owner: "",
  avaia: undefined,
  status: UNKNOWN,
});

function recordedEnd(
  snapshot: SubscriptionSnapshot | null,
): number | undefined {
  const end = Number(snapshot?.entitlement?.expires_at_ms);
  return Number.isSafeInteger(end) && end > 0 ? end : undefined;
}

/** One authority read + Core decision shared by every React/map surface. */
export function SubscriptionStatusProvider({
  owner,
  avaia,
  core,
  source,
  previewCycle = false,
  children,
}: {
  owner: string;
  avaia?: string | undefined;
  core: CoreRuntimePort;
  source?: SubscriptionStatusPort | undefined;
  /** Explicit visual test for 0x0sky; never an entitlement grant. */
  previewCycle?: boolean;
  children: ReactNode;
}) {
  const [previewClock] = useState(createSubscriptionPreview);
  const previewEnabled = previewCycle && owner === "0x0sky";
  const preview = useSyncExternalStore(
    previewEnabled ? previewClock.subscribe : noPreviewSubscribe,
    previewEnabled ? previewClock.getSnapshot : noPreviewSnapshot,
    noPreviewSnapshot,
  );
  const [result, setResult] = useState<{
    owner: string;
    source: SubscriptionStatusPort;
    core: CoreRuntimePort;
    status: SubscriptionStatus;
    endsAt?: number | undefined;
  }>();
  useEffect(() => {
    if (!source || !core.subscriptionStatus) return;
    let generation = 0;
    let stopped = false;
    let abort: AbortController | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const refresh = () => {
      if (stopped) return;
      const current = ++generation;
      abort?.abort();
      clearTimeout(timer);
      abort = new AbortController();
      // No stale privilege styling during refresh, logout or revocation.
      setResult({ owner, source, core, status: UNKNOWN });
      void source
        .read(owner, abort.signal)
        .then(async (snapshot) => ({
          status: await core.subscriptionStatus!(snapshot, owner, Date.now()),
          endsAt: recordedEnd(snapshot),
        }))
        .then(({ status, endsAt }) => {
          if (stopped || current !== generation) return;
          setResult({ owner, source, core, status, endsAt });
          const delay =
            status.kind === "unknown"
              ? 30_000
              : Number(BigInt(status.valid_until_ms) - BigInt(Date.now()));
          timer = setTimeout(
            refresh,
            Math.min(2_147_483_647, Math.max(1, delay)),
          );
        })
        .catch(() => {
          if (stopped || current !== generation) return;
          setResult({ owner, source, core, status: UNKNOWN });
          timer = setTimeout(refresh, 30_000);
        });
    };
    const visible = () => {
      if (document.visibilityState === "visible") refresh();
    };
    const unsubscribe = source.subscribe(owner, refresh);
    refresh();
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", visible);
    return () => {
      stopped = true;
      generation += 1;
      abort?.abort();
      clearTimeout(timer);
      unsubscribe();
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [owner, core, source]);
  const reading =
    result?.owner === owner && result.source === source && result.core === core
      ? result
      : undefined;
  const status = reading?.status ?? UNKNOWN;
  return (
    <Context.Provider
      value={{ owner, avaia, status, endsAt: reading?.endsAt, preview }}
    >
      {children}
    </Context.Provider>
  );
}

export function useSubscriptionTier(address: string) {
  const { owner, avaia, status, preview } = useContext(Context);
  if (address !== owner && address !== avaia) return undefined;
  if (preview !== undefined) return preview === "none" ? undefined : preview;
  if (
    status.kind !== "active" ||
    status.bond_pub_dress !== owner ||
    (address !== owner && address !== avaia)
  )
    return undefined;
  return status.tier;
}

/**
 * When an active subscription ends, as the authority recorded it. Core still
 * decides whether it is active at all; `valid_until_ms` says only how long
 * that reading may be kept. A preview has no record, so it names no day.
 */
export function useSubscriptionEnd(address: string): number | undefined {
  const { endsAt, preview } = useContext(Context);
  const tier = useSubscriptionTier(address);
  return tier === undefined || preview !== undefined ? undefined : endsAt;
}

const TIER_NAMES = { special: "Special", exclusive: "Exclusive" } as const;

const DAY_MS = 86_400_000;

/**
 * What an address is subscribed to and until when, as one row of a definition
 * list. Without an active subscription there is no row, not an empty one.
 */
export function SubscriptionTerm({ address }: { address: string }) {
  const { t, resolved } = useLocalization();
  const tier = useSubscriptionTier(address);
  const endsAt = useSubscriptionEnd(address);
  const [openedAt] = useState(() => Date.now());
  if (tier === undefined) return null;
  const days =
    endsAt === undefined ? 0 : Math.ceil((endsAt - openedAt) / DAY_MS);
  return (
    <div>
      <dt>{t("card.subscription")}</dt>
      <dd>
        <span className="subscription-term">
          <strong>{TIER_NAMES[tier]}</strong>
          {endsAt === undefined || days < 1 ? null : (
            <small>
              {t("card.subscriptionUntil").replace(
                "{date}",
                new Intl.DateTimeFormat(resolved, {
                  dateStyle: "medium",
                }).format(endsAt),
              )}
              {" · "}
              {t("card.subscriptionDays").replace("{days}", String(days))}
            </small>
          )}
        </span>
      </dd>
    </div>
  );
}

/** Shared name treatment: never infer another person's tier from this owner. */
export function SubscriptionIdentity({
  address,
  badge = false,
}: {
  address: string;
  badge?: boolean;
}) {
  const tier = useSubscriptionTier(address);
  const { owner, avaia } = useContext(Context);
  const isSubject = address === owner || address === avaia;
  const name = tier === undefined ? undefined : TIER_NAMES[tier];
  return (
    <span
      key={address}
      className="subscription-identity"
      data-tier={tier}
      title={name}
    >
      <span className="subscription-identity__address">{address}</span>
      {badge && isSubject ? (
        <span className="subscription-badges" aria-hidden={tier === undefined}>
          <span
            className="subscription-badge"
            data-level="special"
            aria-hidden={tier !== "special"}
          >
            Special
          </span>
          <span
            className="subscription-badge"
            data-level="exclusive"
            aria-hidden={tier !== "exclusive"}
          >
            Exclusive
          </span>
        </span>
      ) : null}
    </span>
  );
}

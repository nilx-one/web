// © 2026 aiaiaiai · aiaiaiai.org
// SPDX-License-Identifier: MPL-2.0

import type {
  BusinessSurfacePort,
  BusinessNavigationPort,
  CourierDirectoryPort,
} from "@nilx-one/application";
import { DEFAULT_AUTH_SELECTION } from "@aiaiaiai/auth-view";

import {
  ChooseAvatarModel,
  AuthenticateNativeIdentity,
  BeginBrowserProviderAuthorization,
  DisconnectBrowserProvider,
  DisconnectSelfProvider,
  ForgetRememberedBond,
  LinkBrowserProvider,
  LinkTelegramProvider,
  LogoutNativeIdentity,
  ReadBrowserProviderConnections,
  ReadBrowserProviderContext,
  ReadNativeIdentityContext,
  ReadProviderIdentity,
  ReadRuntimeReadiness,
  RegisterNativeIdentity,
  ReadAvaiaProfile,
  RegisterProviderIdentity,
  RenamePubDressSlug,
  SetProviderPassword,
  ResolvePubDress,
  UpdateAvaiaProfile,
  formatPubDress,
  parsePubDress,
  hasAvaiaProfileAccess,
  hasBusinessStationAccess,
  hasNearbySpeechAccess,
  hasCommittedAwardAccess,
  hasFindAttestation,
  hasSeedsWalletAccess,
  hasXpingEngineAccess,
  hasPubInfoAccess,
  type BondProviderConnections,
  type BondProviderType,
  type BrowserIdentityProvider,
  type CoreRuntimePort,
  type IdentityAccessPort,
  type AvatarModel,
  type AvaiaProfileReadResult,
  type AvaiaTravelResult,
  type NativeIdentityContextResult,
  type ProviderPasswordHost,
  type PubDressSelection,
} from "@nilx-one/application";
import {
  hasAuthenticatedHostSession,
  type HostPort,
  type HostSnapshot,
} from "@nilx-one/host-contract";
import type { MapPointSelection, MapRenderer } from "@nilx-one/map-contract";
import {
  QueryClient,
  QueryClientProvider,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import {
  Outlet,
  RouterProvider,
  createRootRouteWithContext,
  createRoute,
  createRouter,
  useMatchRoute,
  useLocation,
  useNavigate,
} from "@tanstack/react-router";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

import type { SubscriptionStatusPort } from "@nilx-one/application";
import "./product.css";
import { SubscriptionStatusProvider } from "./features/subscription/subscription-status";
import { BusinessDock } from "./features/business/business-dock";
import { BusinessWorld } from "./features/business/business-world";
import "./features/identity/identity-field-feedback.css";
import { SystemInformerProvider } from "./features/system-informer/system-informer";
export {
  useSystemInformer,
  type SystemNotice,
} from "./features/system-informer/system-informer";
import { FailureNoticeProvider } from "./features/failures/failure-toast-region";
import {
  confirmAisMigration,
  readAisMigrationReturn,
  startAisMigration,
  type AisMigrationFailure,
} from "./features/identity/ais-migration";
import { AisMigrationScreen } from "./features/identity/ais-migration-screen";
import {
  aisSignInHref,
  readAisSignInFailure,
} from "./features/identity/ais-sign-in";
import { IdentityFoundationView } from "./features/identity/identity-foundation-view";
import {
  createIdentityFoundationViewModel,
  createNativeIdentityViewState,
  createProviderIdentityViewState,
  createPubDressStatusViewState,
  type IdentityViewState,
} from "./features/identity/identity-foundation-view-model";
import { normalizePubDressCredentialInput } from "./features/identity/pub-dress-credential-input";
import { createAvatarChoiceViewState } from "./features/identity/avatar-choice-view-model";
import { createAvatarChoiceStepViewState } from "./features/identity/identity-foundation-view-model";
import { createProfileSlugViewState } from "./features/identity/profile-slug-view-model";
import {
  composeAvaiaPubDress,
  createAvaiaSetupViewState,
} from "./features/avaia/avaia-setup-view-model";
import { AuthenticatedMapHomeView } from "./features/map/authenticated-map-home-view";
import {
  ProductActivation,
  parkBeforeSignOut,
} from "./features/activation/product-activation";
import type { EmbeddedMarketCatalogPort } from "./features/courier/market-dock";
import type { ManualMoveOutcome } from "./features/map/use-bond-manual-walk";
import { avaiaAvailability } from "./features/map/bond-dock-view-model";
import { MapFoundationView } from "./features/map/map-foundation-view";
import type { LocalModelDependency } from "./shell/local-model-host";
import {
  applyAppearance,
  declareDeviceAppearance,
  useAppearance,
} from "./shell/appearance";
import {
  IDENTITY_ROUTE,
  SETTINGS_ROUTE,
  WORLD_ROUTE,
  type ShellRoute,
  type ShellSection,
} from "./shell/routes";
import { useSoundPreferenceSync } from "./shell/sound-preference";
import { ToastViewportProvider } from "./shell/toast-viewport";

export {
  usePublishFailure,
  type PublishFailure,
  type PublishFailureOptions,
} from "./features/failures/failure-toast-region";
export {
  chooseLocalModel,
  LOCAL_MODEL_CHOICE_STORAGE_KEY,
  readLocalModelChoice,
} from "./shell/local-model-choice";
export type {
  LocalModelCatalogEntry,
  LocalModelDependency,
  LocalModelDescription,
  LocalModelDeviceVerdict,
  LocalModelDownloadProgress,
  LocalModelEngine,
  LocalModelHost,
} from "./shell/local-model-host";
export type { ManualMoveOutcome } from "./features/map/use-bond-manual-walk";

const noBusinessSubscribe = () => () => undefined;
const noBusinessSnapshot = () => null;

export interface ProductAppDependencies {
  subscriptions?: SubscriptionStatusPort;
  business?: {
    readonly directory: BusinessSurfacePort;
    readonly navigation: BusinessNavigationPort;
  };
  courierDirectory?: CourierDirectoryPort;
  marketCatalog?: EmbeddedMarketCatalogPort;
  core: CoreRuntimePort;
  host: HostPort;
  identity: IdentityAccessPort;
  mapRenderer: MapRenderer;
  /** Authenticated compare-and-set for a manually located Bond only. */
  onManualBondMove?: (
    expected: MapPointSelection,
    target: MapPointSelection,
  ) => Promise<ManualMoveOutcome>;
  /**
   * The on-device model host, when this deployment has wired one — see
   * `./shell/local-model-host.ts` for why this package cannot build one itself. Omitted
   * rather than passed as undefined: it is an app-level composition decision, not a state
   * this package should be able to represent as "present but empty."
   */
  localModel?: LocalModelDependency;
}

export interface ProductAppProps extends ProductAppDependencies {
  routerBasepath?: string;
}

interface ProductRouterContext {
  dependencies: ProductAppDependencies;
}

interface PendingAutofillCredential {
  password: string;
  selection: PubDressSelection;
}

function useHostSnapshot(host: HostPort): HostSnapshot {
  const [snapshot, setSnapshot] = useState(() => host.getSnapshot());
  useEffect(() => host.subscribe(setSnapshot), [host]);
  return snapshot;
}

const PUB_DRESS_RESOLUTION_DELAY_MS = 1_000;

function newIdempotencyKey(): string {
  if (typeof globalThis.crypto?.randomUUID === "function") {
    return globalThis.crypto.randomUUID();
  }
  return `0x1-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

// Password setup belongs to a verified provider session. A host without one
// never reaches this state, and never names a provider the service would trust.
function providerPasswordHost(
  kind: HostSnapshot["kind"],
): ProviderPasswordHost | undefined {
  switch (kind) {
    case "telegram":
      return "telegram";
    case "discord":
      return "discord";
    default:
      return undefined;
  }
}

function validNativePassword(password: string): boolean {
  const normalized = password.normalize("NFC");
  const length = [...normalized].length;
  return (
    length >= 8 &&
    length <= 128 &&
    normalized.trim() === normalized &&
    !/[\p{Cc}\u2028\u2029]/u.test(normalized)
  );
}

interface OrganizationMembership {
  readonly pubDress: string;
  readonly role: string;
  readonly createdAt: number;
}
type OrganizationsAccess = {
  readOrganizations(): Promise<
    | { kind: "available"; organizations: readonly OrganizationMembership[] }
    | { kind: "authentication-required" | "service-unavailable" }
  >;
  createOrganization(
    pubDress: string,
    creatorRole: "owner" | "maintainer",
  ): Promise<
    | { kind: "created" | "already-created" }
    | { kind: "rejected"; reason: string }
    | { kind: "service-unavailable" }
  >;
};
function hasOrganizationsAccess(
  identity: IdentityAccessPort,
): identity is IdentityAccessPort & OrganizationsAccess {
  return (
    "readOrganizations" in identity &&
    typeof identity.readOrganizations === "function" &&
    "createOrganization" in identity &&
    typeof identity.createOrganization === "function"
  );
}

function providerDisplayName(provider: BrowserIdentityProvider): string {
  switch (provider) {
    case "telegram":
      return "Telegram";
    case "discord":
      return "Discord";
    case "github":
      return "GitHub";
  }
}

/** The root only selects between the persistent product foundation and diagnostics. */
function RootRoute() {
  return <Outlet />;
}

const rootRoute = createRootRouteWithContext<ProductRouterContext>()({
  component: RootRoute,
});

/**
 * `/`, `/identity`, and `/settings` are presentation states of one foundation.
 * Keeping their shared owner on this pathless route prevents route selection
 * from becoming accidental ownership of the authenticated world lifecycle.
 */
function FoundationRouteView() {
  const { dependencies } = foundationRoute.useRouteContext();
  const matchRoute = useMatchRoute();
  const section: ShellSection = matchRoute({ to: SETTINGS_ROUTE })
    ? "settings"
    : matchRoute({ to: IDENTITY_ROUTE })
      ? "identity"
      : "world";

  return (
    <>
      <FoundationSurface dependencies={dependencies} section={section} />
      <Outlet />
    </>
  );
}

function ShellSectionRoute() {
  return null;
}

const foundationRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: "foundation",
  component: FoundationRouteView,
});

const worldRoute = createRoute({
  getParentRoute: () => foundationRoute,
  path: WORLD_ROUTE,
  component: ShellSectionRoute,
});

const identityRoute = createRoute({
  getParentRoute: () => foundationRoute,
  path: IDENTITY_ROUTE,
  component: ShellSectionRoute,
});

const settingsRoute = createRoute({
  getParentRoute: () => foundationRoute,
  path: SETTINGS_ROUTE,
  component: ShellSectionRoute,
});

// Renderer diagnostics. Never navigation: the map is the world, not a tab.
const mapRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/map",
  component: MapRoute,
});

function MapRoute() {
  const { dependencies } = mapRoute.useRouteContext();
  return <MapFoundationView renderer={dependencies.mapRenderer} />;
}

interface FoundationSurfaceProps {
  readonly dependencies: ProductAppDependencies;
  readonly section: ShellSection;
}

function FoundationSurface({ dependencies, section }: FoundationSurfaceProps) {
  const navigate = useNavigate();
  const currentLocation = useLocation();
  useEffect(() => {
    dependencies.business?.navigation.sync();
  }, [dependencies.business, currentLocation.href]);
  const businessContext = useSyncExternalStore(
    dependencies.business?.navigation.subscribe ?? noBusinessSubscribe,
    dependencies.business?.navigation.getSnapshot ?? noBusinessSnapshot,
    noBusinessSnapshot,
  );
  const business =
    businessContext !== null && section === "world"
      ? dependencies.business
      : undefined;
  const queryClient = useQueryClient();
  const host = useHostSnapshot(dependencies.host);
  const credentialHandoff = dependencies.host.credentialHandoff;
  const appearance = useAppearance();
  const browserHost = host.kind === "browser";
  // The Telegram Mini App signs in and registers only through aiaiaiai: its
  // identity is the AIS product session, read the way the browser reads it.
  const aisOnlyHost = host.kind === "telegram";
  const aisHost = browserHost || aisOnlyHost;
  const [lastActiveAddress, setLastActiveAddress] = useState(() => {
    if (!browserHost) return undefined;
    try {
      return (
        window.localStorage.getItem("nilx-one.last-active-ais-address") ??
        undefined
      );
    } catch {
      return undefined;
    }
  });
  const rememberActiveAddress = useCallback((address: string | undefined) => {
    setLastActiveAddress(address);
    try {
      if (address === undefined) {
        window.localStorage.removeItem("nilx-one.last-active-ais-address");
      } else {
        window.localStorage.setItem(
          "nilx-one.last-active-ais-address",
          address,
        );
      }
    } catch {
      // This browser may disable storage. A normal AIS sign-in still works.
    }
  }, []);
  const [selection, setSelection] = useState<PubDressSelection>({
    ...DEFAULT_AUTH_SELECTION,
  });
  // A return from aiaiaiai that did not sign the person in says why, once.
  const [aisFailure] = useState(() =>
    aisHost ? readAisSignInFailure(window.location.search) : undefined,
  );
  useEffect(() => {
    if (aisFailure === undefined) return;
    const clean = new URL(window.location.href);
    clean.searchParams.delete("auth_error");
    window.history.replaceState(window.history.state, "", clean);
  }, [aisFailure]);
  // Moving an existing Bond to aiaiaiai: the trip back leaves its stage in the
  // address; a failed step is shown on the same screen.
  const [migration, setMigration] = useState<
    { stage: "confirm" | "error"; reason?: AisMigrationFailure } | undefined
  >(() =>
    browserHost ? readAisMigrationReturn(window.location.search) : undefined,
  );
  const [migrationBusy, setMigrationBusy] = useState(false);
  useEffect(() => {
    const url = new URL(window.location.href);
    if (
      !url.searchParams.has("migration") &&
      !url.searchParams.has("migration_error")
    ) {
      return;
    }
    url.searchParams.delete("migration");
    url.searchParams.delete("migration_error");
    window.history.replaceState(window.history.state, "", url);
  }, []);
  const migrateToAis = () => {
    if (migrationBusy) return;
    setMigrationBusy(true);
    void startAisMigration().then((result) => {
      if (result.kind === "redirect") {
        window.location.assign(result.url);
        return;
      }
      setMigrationBusy(false);
      setMigration({ stage: "error", reason: result.reason });
    });
  };
  const confirmMigration = () => {
    if (migrationBusy) return;
    setMigrationBusy(true);
    void confirmAisMigration().then((result) => {
      if (result.kind === "attached") {
        // Signed in again through aiaiaiai: the Bond is the same, the door is new.
        window.location.assign(result.next);
        return;
      }
      setMigrationBusy(false);
      setMigration({ stage: "error", reason: result.reason });
    });
  };
  const [password, setPassword] = useState("");
  // A verified external provider must never attach to a stored native session
  // without the person's explicit create/connect decision.
  const [providerLinkApproved, setProviderLinkApproved] = useState(false);
  const [idempotencyKey, setIdempotencyKey] = useState(newIdempotencyKey);
  const [resolutionSelection, setResolutionSelection] = useState(selection);
  const [resolutionArmed, setResolutionArmed] = useState(false);
  const [useRememberedHint, setUseRememberedHint] = useState(true);
  // Undefined means the profile is showing the address the service holds.
  const [slugDraft, setSlugDraft] = useState<string | undefined>(undefined);
  // A new Bond is asked for a body once. Deciding later is a real answer, so
  // the step is not offered again in this session.
  const [avatarStepDeclined, setAvatarStepDeclined] = useState(false);
  // Undefined means the Avaia setup surface uses its stored slug stem.
  const [avaiaProfileSlugStemDraft, setAvaiaProfileSlugStemDraft] = useState<
    string | undefined
  >(undefined);
  const signedInOwner = useRef<string | undefined>(undefined);
  const pendingAutofillCredential = useRef<
    PendingAutofillCredential | undefined
  >(undefined);

  const readinessQuery = useQuery({
    queryKey: ["core-runtime-readiness"],
    queryFn: () => new ReadRuntimeReadiness(dependencies.core).execute(),
    retry: false,
    staleTime: Number.POSITIVE_INFINITY,
  });
  const pubDressLabelSlugLength = [...selection.slug].length;
  const pubDressLabelEnabled =
    pubDressLabelSlugLength >= 2 &&
    pubDressLabelSlugLength <= 32 &&
    dependencies.core.derivePubDressLabel !== undefined;
  const pubDressLabelQuery = useQuery({
    queryKey: ["core-pub-dress-label", selection.discriminator, selection.slug],
    queryFn: () => {
      const derive = dependencies.core.derivePubDressLabel;
      if (derive === undefined) {
        throw new Error("0x1 Core PubDress label derivation is unavailable");
      }
      return derive.call(dependencies.core, formatPubDress(selection));
    },
    enabled: pubDressLabelEnabled,
    retry: false,
    staleTime: Number.POSITIVE_INFINITY,
  });
  const nativeContextQuery = useQuery({
    queryKey: ["native-identity-context"],
    queryFn: () =>
      new ReadNativeIdentityContext(dependencies.identity).execute(),
    enabled: true,
    retry: false,
    staleTime: 0,
  });
  // An AIS product session, in the browser or in the Telegram Mini App: the
  // game waits for Core to confirm this client is the active one.
  const aisBrowserSession =
    aisHost &&
    nativeContextQuery.data?.kind === "authenticated" &&
    nativeContextQuery.data.sessionAuthority === "ais"
      ? nativeContextQuery.data.identity.pubDress
      : undefined;
  const onBrowserSessionState = useCallback(
    (active: boolean | null) => {
      // The reauthentication hint belongs to the browser alone.
      if (active !== null && browserHost)
        rememberActiveAddress(active ? aisBrowserSession : undefined);
    },
    [aisBrowserSession, browserHost, rememberActiveAddress],
  );
  const onBrowserSessionLost = useCallback(() => {
    void queryClient.invalidateQueries({
      queryKey: ["native-identity-context"],
    });
  }, [queryClient]);
  const browserProviderContextQuery = useQuery({
    queryKey: ["browser-provider-context"],
    queryFn: () =>
      new ReadBrowserProviderContext(dependencies.identity).execute(),
    enabled: browserHost,
    retry: false,
    staleTime: 0,
  });
  const browserProviderConnectionsQuery = useQuery({
    queryKey: ["browser-provider-connections"],
    queryFn: () =>
      new ReadBrowserProviderConnections(dependencies.identity).execute(),
    enabled: browserHost && nativeContextQuery.data?.kind === "authenticated",
    retry: false,
    staleTime: 0,
  });
  const providerIdentityQuery = useQuery({
    queryKey: ["provider-identity", host.kind],
    queryFn: () => new ReadProviderIdentity(dependencies.identity).execute(),
    enabled: !browserHost && hasAuthenticatedHostSession(host),
    retry: false,
  });

  const adminIdentity = browserHost
    ? nativeContextQuery.data?.kind === "authenticated"
      ? nativeContextQuery.data.identity.pubDress
      : undefined
    : providerIdentityQuery.data?.kind === "registered"
      ? providerIdentityQuery.data.identity.pubDress
      : undefined;
  const organizationsAccess = hasOrganizationsAccess(dependencies.identity)
    ? dependencies.identity
    : undefined;
  const organizationsQuery = useQuery({
    queryKey: ["bond-organizations", adminIdentity],
    queryFn: () =>
      organizationsAccess?.readOrganizations() ??
      Promise.resolve({ kind: "service-unavailable" as const }),
    enabled: adminIdentity !== undefined && organizationsAccess !== undefined,
    retry: false,
    staleTime: 0,
  });
  const createOrganization = useMutation({
    mutationFn: (input: { pubDress: string; role: "owner" | "maintainer" }) =>
      organizationsAccess?.createOrganization(input.pubDress, input.role) ??
      Promise.resolve({ kind: "service-unavailable" as const }),
    onSuccess: (result) => {
      if (result.kind === "created" || result.kind === "already-created") {
        void queryClient.invalidateQueries({
          queryKey: ["bond-organizations"],
        });
      }
    },
  });
  const adminInboxQuery = useQuery({
    queryKey: ["admin-role-inbox", adminIdentity],
    queryFn: () =>
      dependencies.identity.listAdminRoleRequests?.() ??
      Promise.resolve({ kind: "service-unavailable" as const }),
    enabled:
      adminIdentity !== undefined &&
      dependencies.identity.listAdminRoleRequests !== undefined,
    retry: false,
    refetchInterval: 30_000,
  });
  const adminRoleDecision = useMutation({
    mutationFn: (decision: { pubDress: string; approve: boolean }) =>
      dependencies.identity.decideAdminRoleRequest?.(
        decision.pubDress,
        decision.approve,
      ) ?? Promise.resolve({ kind: "service-unavailable" as const }),
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ["admin-role-inbox"] });
    },
  });

  const nativeCanResolve =
    nativeContextQuery.data?.kind === "anonymous" ||
    (nativeContextQuery.data?.kind === "remembered" && !useRememberedHint);
  const providerCanResolve =
    providerIdentityQuery.data?.kind === "not-registered";
  const canResolve = browserHost
    ? nativeCanResolve
    : providerCanResolve || nativeContextQuery.data?.kind !== "authenticated";
  const selectionMatchesResolution =
    selection.discriminator === resolutionSelection.discriminator &&
    selection.slug === resolutionSelection.slug;
  const resolutionSlugLength = [...resolutionSelection.slug].length;
  const resolutionEnabled =
    resolutionArmed &&
    canResolve &&
    resolutionSlugLength >= 2 &&
    resolutionSlugLength <= 32;
  const resolutionQuery = useQuery({
    queryKey: [
      "pub-dress-resolution",
      resolutionSelection.discriminator,
      resolutionSelection.slug,
    ],
    queryFn: () =>
      new ResolvePubDress(dependencies.identity).execute(resolutionSelection),
    enabled: resolutionEnabled,
    retry: false,
    staleTime: 0,
  });
  const status = createPubDressStatusViewState(
    selection,
    resolutionArmed && selectionMatchesResolution && resolutionQuery.isFetching,
    resolutionArmed && selectionMatchesResolution
      ? resolutionQuery.data
      : undefined,
  );

  useEffect(() => {
    const slugLength = [...selection.slug].length;
    if (!canResolve || slugLength < 2 || slugLength > 32) {
      return;
    }
    const timeout = window.setTimeout(() => {
      setResolutionSelection(selection);
      setResolutionArmed(true);
    }, PUB_DRESS_RESOLUTION_DELAY_MS);
    return () => window.clearTimeout(timeout);
  }, [canResolve, selection]);

  const nativeRegistration = useMutation({
    mutationFn: (input: { pubDress: string; password: string }) =>
      new RegisterNativeIdentity(dependencies.identity).execute(
        input.pubDress,
        input.password,
        idempotencyKey,
      ),
    onSuccess: (result) => {
      if (result.kind === "authenticated") setPassword("");
      if (
        result.kind === "rejected" &&
        (result.reason === "unavailable" ||
          result.reason === "already-committed")
      ) {
        void resolutionQuery.refetch();
      }
    },
  });
  const nativeAuthentication = useMutation({
    mutationFn: (input: { pubDress: string; password: string }) =>
      new AuthenticateNativeIdentity(dependencies.identity).execute(
        input.pubDress,
        input.password,
      ),
    // A browser password verifies an existing Bond before the move.
    onSuccess: (result) => {
      if (browserHost && result.kind === "authenticated") migrateToAis();
    },
  });

  const providerRegistration = useMutation({
    mutationFn: (selection: PubDressSelection) =>
      new RegisterProviderIdentity(dependencies.identity).execute(selection),
    onSuccess: (result) => {
      if (result.kind === "rejected" && result.reason === "unavailable") {
        void resolutionQuery.refetch();
      }
    },
  });
  const providerPassword = useMutation({
    mutationFn: (host: ProviderPasswordHost) =>
      new SetProviderPassword(dependencies.identity).execute(host, password),
    gcTime: 0,
    onSuccess: async (result) => {
      if (result.kind === "authenticated") setPassword("");
      // "already-set" means the provider-identity read that put this Bond on
      // the password-setup screen was stale: a credential exists server-side
      // already. Re-reading it is what lets createProviderIdentityViewState
      // see passwordRequired: false and fall through to "authenticated" —
      // without it, the screen (and the map behind it) never moves past this
      // dead end, no matter how many times the same password is resubmitted.
      if (result.kind === "rejected" && result.reason === "already-set") {
        await refreshIdentityProjections();
      }
    },
  });

  // Contract 8 answers for the Avaia its owner configured. A host whose identity
  // client does not publish that capability simply has no profile to read, and
  // the Dock stays what it was.
  const avaiaProfileAccess = hasAvaiaProfileAccess(dependencies.identity)
    ? dependencies.identity
    : undefined;
  // Only an authenticated Bond owns an Avaia to read, so the sign-in surface
  // asks the service nothing it would answer with an authentication error.
  // The identity queries are not refetched by a sign-in, registration or
  // password creation in this tab, so the session those mutations just opened
  // counts too: until the profile is read the Bond keeps the wheel, and it
  // must not wait for a reload to learn its Avaia is configured.
  const avaiaProfileEnabled =
    avaiaProfileAccess !== undefined &&
    (browserHost
      ? nativeContextQuery.data?.kind === "authenticated" ||
        nativeAuthentication.data?.kind === "authenticated" ||
        nativeRegistration.data?.kind === "authenticated"
      : providerIdentityQuery.data?.kind === "registered" ||
        providerPassword.data?.kind === "authenticated");
  const avaiaProfileQuery = useQuery({
    queryKey: ["avaia-profile"],
    queryFn: () => {
      if (avaiaProfileAccess === undefined) {
        throw new Error("This host cannot read an owned Avaia profile");
      }
      return new ReadAvaiaProfile(avaiaProfileAccess).execute();
    },
    enabled: avaiaProfileEnabled,
    retry: false,
    staleTime: 0,
  });
  const browserProviderLink = useMutation({
    mutationFn: (expectedPubDress: string) =>
      new LinkBrowserProvider(dependencies.identity).execute(expectedPubDress),
    onSuccess: (result) => {
      if (result.kind === "linked") {
        void queryClient.invalidateQueries({
          queryKey: ["browser-provider-context"],
        });
        void queryClient.invalidateQueries({
          queryKey: ["browser-provider-connections"],
        });
      }
    },
  });
  const telegramProviderLink = useMutation({
    mutationFn: (expectedPubDress: string) =>
      new LinkTelegramProvider(dependencies.identity).execute(expectedPubDress),
  });
  const browserProviderDisconnect = useMutation({
    mutationFn: (provider: BondProviderType) =>
      new DisconnectBrowserProvider(dependencies.identity).execute(provider),
    onSuccess: (result) => {
      if (result.kind === "disconnected") {
        void queryClient.invalidateQueries({
          queryKey: ["browser-provider-connections"],
        });
      }
    },
  });
  // Unlike browserProviderDisconnect, a successful self-disconnect detaches
  // the very identity this session is authenticated as: the Bond this host
  // was reading is no longer reachable from here, so both identity
  // projections must be refetched rather than just the connections list.
  const selfProviderDisconnect = useMutation({
    mutationFn: () =>
      new DisconnectSelfProvider(dependencies.identity).execute(),
    onSuccess: (result) => {
      if (result.kind === "disconnected") {
        void refreshIdentityProjections();
      }
    },
  });
  const forgetRemembered = useMutation({
    mutationFn: () => new ForgetRememberedBond(dependencies.identity).execute(),
    onSuccess: (result) => {
      if (result.kind !== "completed") {
        return;
      }
      queryClient.setQueryData(["native-identity-context"], {
        kind: "anonymous",
      });
      if (browserHost) rememberActiveAddress(undefined);
      nativeRegistration.reset();
      nativeAuthentication.reset();

      browserProviderLink.reset();
      setSelection({ ...DEFAULT_AUTH_SELECTION });
      setPassword("");
      setIdempotencyKey(newIdempotencyKey());
      setUseRememberedHint(false);
      pendingAutofillCredential.current = undefined;
    },
  });
  // A renamed address makes every projection of the previous one stale: the
  // mutation results that still name it, and both identity queries.
  async function refreshIdentityProjections(): Promise<void> {
    nativeRegistration.reset();
    nativeAuthentication.reset();

    providerRegistration.reset();
    await Promise.all([
      queryClient.invalidateQueries({
        queryKey: ["native-identity-context"],
      }),
      queryClient.invalidateQueries({ queryKey: ["provider-identity"] }),
    ]);
  }

  // The addresses a Bond may edit. A draft is local until the service accepts
  // it, and nothing else in the profile is a choice this surface can offer.
  const renameSlug = useMutation({
    mutationFn: (slug: string) =>
      new RenamePubDressSlug(dependencies.identity).execute(slug),
    gcTime: 0,
    onSuccess: async (result) => {
      if (result.kind !== "renamed") return;
      setSlugDraft(undefined);
      await refreshIdentityProjections();
    },
  });
  // Choosing a body is identity state, so it is saved where the Bond is, not
  // in this device's interface preferences.
  const chooseAvatar = useMutation({
    mutationFn: (model: AvatarModel) =>
      new ChooseAvatarModel(dependencies.identity).execute(model),
    gcTime: 0,
    onSuccess: async (result) => {
      if (result.kind !== "chosen") return;
      await refreshIdentityProjections();
    },
  });
  // The service still owns the whole canonical address. This mutation receives
  // only a candidate reconstructed from stored immutable affixes plus the local
  // slug-stem draft; the editable state itself never carries a full address.
  const saveAvaiaProfile = useMutation({
    mutationFn: (pubDress: string) => {
      if (avaiaProfileAccess === undefined) {
        throw new Error("This host cannot configure an owned Avaia");
      }
      return new UpdateAvaiaProfile(avaiaProfileAccess).execute(pubDress);
    },
    gcTime: 0,
    onSuccess: async (result) => {
      if (result.kind !== "updated") return;
      setAvaiaProfileSlugStemDraft(undefined);
      queryClient.setQueryData(["avaia-profile"], {
        kind: "available",
        profile: result.profile,
      });
      await refreshIdentityProjections();
    },
  });
  const logout = useMutation({
    mutationFn: async () => {
      await parkBeforeSignOut(
        dependencies.identity,
        dependencies.core,
        signedInOwner.current,
      );
      return new LogoutNativeIdentity(dependencies.identity).execute();
    },
    onSuccess: async (result) => {
      if (result.kind !== "completed") {
        return;
      }
      nativeRegistration.reset();
      nativeAuthentication.reset();

      browserProviderLink.reset();
      setUseRememberedHint(true);
      pendingAutofillCredential.current = undefined;
      await queryClient.invalidateQueries({
        queryKey: ["native-identity-context"],
      });
    },
  });

  const nativePending =
    nativeRegistration.isPending ||
    nativeAuthentication.isPending ||
    forgetRemembered.isPending ||
    logout.isPending;
  const latestAuthentication = nativeAuthentication.data;
  const nativeIdentityState = createNativeIdentityViewState(
    nativeContextQuery.data?.kind === "remembered" && !useRememberedHint
      ? { kind: "anonymous" }
      : nativeContextQuery.isError
        ? { kind: "service-unavailable" }
        : nativeContextQuery.data,
    status,
    nativeRegistration.data,
    latestAuthentication,
    nativePending,
  );
  const pendingBrowserProvider =
    browserProviderContextQuery.data?.kind === "pending"
      ? browserProviderContextQuery.data.provider
      : undefined;
  // Browser provider attachments are service truth and survive reload.
  // Provider-native hosts still know the one account whose host proof they
  // carry; they do not fabricate any other attachment.
  const providerConnections: BondProviderConnections | undefined = browserHost
    ? browserProviderConnectionsQuery.data?.kind === "available"
      ? browserProviderConnectionsQuery.data.connections
      : undefined
    : host.kind === "telegram" || host.kind === "discord"
      ? [{ provider: host.kind }]
      : [];
  const providerDeepLinks: readonly BondProviderType[] =
    host.kind === "telegram" || host.kind === "discord" ? [host.kind] : [];
  const authenticatedNativePubDress =
    nativeIdentityState.kind === "authenticated"
      ? nativeIdentityState.pubDress
      : undefined;
  const providerOwnsSelectedBond =
    providerIdentityQuery.data?.kind === "registered" &&
    providerIdentityQuery.data.identity.pubDress === formatPubDress(selection);
  const useNativeSignInForExistingBond =
    !browserHost && status.kind === "registered" && !providerOwnsSelectedBond;

  useEffect(() => {
    if (
      !browserHost ||
      !providerLinkApproved ||
      pendingBrowserProvider === undefined ||
      authenticatedNativePubDress === undefined ||
      browserProviderLink.isPending ||
      browserProviderLink.data !== undefined
    ) {
      return;
    }
    browserProviderLink.mutate(authenticatedNativePubDress);
  }, [
    authenticatedNativePubDress,
    browserHost,
    browserProviderLink,
    pendingBrowserProvider,
    providerLinkApproved,
  ]);

  useEffect(() => {
    if (
      host.kind !== "telegram" ||
      !useNativeSignInForExistingBond ||
      latestAuthentication?.kind !== "authenticated" ||
      latestAuthentication.identity.pubDress !== formatPubDress(selection) ||
      telegramProviderLink.isPending ||
      telegramProviderLink.data !== undefined
    ) {
      return;
    }
    telegramProviderLink.mutate(latestAuthentication.identity.pubDress);
  }, [
    host.kind,
    latestAuthentication,
    selection,
    telegramProviderLink,
    useNativeSignInForExistingBond,
  ]);

  // A Telegram (or Discord) host has no native session of its own — any
  // native context here is ambient browser-cookie state this device happens
  // to carry from some other Bond entirely. It only counts as proof for the
  // *typed* selection when its own pubDress actually matches it; otherwise
  // trusting it would sign this flow into whatever Bond that stale session
  // belongs to instead of the one the person is trying to reach.
  const nativeContextForSelectedBond: NativeIdentityContextResult | undefined =
    nativeContextQuery.data?.kind === "authenticated" &&
    nativeContextQuery.data.identity.pubDress !== formatPubDress(selection)
      ? { kind: "anonymous" }
      : nativeContextQuery.data?.kind === "remembered" &&
          nativeContextQuery.data.pubDress !== formatPubDress(selection)
        ? { kind: "anonymous" }
        : nativeContextQuery.data;

  let identityState: IdentityViewState = aisHost
    ? nativeIdentityState
    : useNativeSignInForExistingBond
      ? createNativeIdentityViewState(
          nativeContextForSelectedBond,
          status,
          nativeRegistration.data,
          latestAuthentication,
          nativePending,
        )
      : createProviderIdentityViewState(
          host,
          providerIdentityQuery.data,
          providerRegistration.data,
          status,
          providerRegistration.isPending || providerPassword.isPending,
          providerPassword.data,
        );
  if (
    host.kind === "telegram" &&
    useNativeSignInForExistingBond &&
    latestAuthentication?.kind === "authenticated" &&
    nativeIdentityState.kind === "authenticated"
  ) {
    const linkResult = telegramProviderLink.data;
    if (linkResult?.kind === "linked") {
      identityState = nativeIdentityState;
    } else if (linkResult?.kind === "rejected") {
      identityState = {
        kind: "unavailable",
        detail:
          linkResult.reason === "provider-type-already-linked"
            ? "This Bond account is already linked to another Telegram account. Sign in with that account or unlink it in the web app before linking a different Telegram account."
            : linkResult.reason === "provider-already-linked"
              ? "This Telegram account is already linked to another Bond."
              : "Could not connect Telegram to this Bond. Try again.",
      };
    } else if (linkResult?.kind === "service-unavailable") {
      identityState = {
        kind: "unavailable",
        detail: "Could not connect Telegram to this Bond right now.",
      };
    } else {
      identityState = {
        kind: "loading",
        detail: "Connecting Telegram to " + nativeIdentityState.pubDress + "…",
      };
    }
  }

  if (
    browserHost &&
    providerLinkApproved &&
    pendingBrowserProvider !== undefined &&
    nativeIdentityState.kind === "authenticated"
  ) {
    const provider = providerDisplayName(pendingBrowserProvider);
    const linkResult = browserProviderLink.data;
    if (linkResult?.kind === "linked") {
      identityState = nativeIdentityState;
    } else if (linkResult?.kind === "rejected") {
      identityState = {
        kind: "unavailable",
        detail:
          linkResult.reason === "provider-already-linked"
            ? `${provider} is already connected to another Bond.`
            : `Could not connect ${provider} to this Bond. Authorize ${provider} again.`,
      };
    } else if (linkResult?.kind === "service-unavailable") {
      identityState = {
        kind: "unavailable",
        detail: `Could not connect ${provider} right now.`,
      };
    } else {
      identityState = {
        kind: "loading",
        detail: `Connecting ${provider} to ${nativeIdentityState.pubDress}…`,
      };
    }
  }
  const avatarChoice = createAvatarChoiceViewState(
    identityState.kind === "authenticated"
      ? identityState.avatarModel
      : undefined,
    chooseAvatar.isPending ? chooseAvatar.variables : undefined,
    chooseAvatar.data,
  );
  // Registration is the one moment a body is offered without being asked for:
  // a Bond that just came into existence, before its world opens.
  const registeredThisSession =
    nativeRegistration.data?.kind === "authenticated" ||
    providerPassword.data?.kind === "authenticated";
  const viewModel = createIdentityFoundationViewModel(
    host,
    readinessQuery.data,
    identityState.kind === "authenticated"
      ? createAvatarChoiceStepViewState(
          identityState,
          avatarChoice,
          registeredThisSession && !avatarStepDeclined,
        )
      : identityState,
  );
  // The Bond whose data a sign-out parks; read by the logout mutation.
  const signedInPubDress =
    viewModel.identity.kind === "authenticated"
      ? viewModel.identity.pubDress
      : undefined;
  useEffect(() => {
    signedInOwner.current = signedInPubDress;
  }, [signedInPubDress]);

  // The host answers for the device; the appearance store resolves a person's
  // standing choice over it. One resolution, stamped once on the document, is
  // what keeps the sign-in surface and the world the same colour.
  useEffect(() => {
    declareDeviceAppearance(host.theme);
    document.documentElement.dataset.host = host.kind;
  }, [host.kind, host.theme]);

  useEffect(() => {
    applyAppearance(appearance.resolved);
  }, [appearance.resolved]);

  function changeSelection(next: PubDressSelection): void {
    if (nativeContextQuery.data?.kind === "remembered") {
      setUseRememberedHint(false);
    }
    setResolutionArmed(false);
    setSelection(next);
    setPassword("");
    pendingAutofillCredential.current = undefined;
    setIdempotencyKey(newIdempotencyKey());
    nativeRegistration.reset();
    nativeAuthentication.reset();
  }

  function applySuggestedPubDress(pubDress: string): void {
    const suggestion = parsePubDress(pubDress);
    if (suggestion === undefined) return;
    setProviderLinkApproved(true);
    changeSelection(suggestion);
  }

  function chooseExistingIdentity(): void {
    setProviderLinkApproved(true);
    changeSelection({ ...DEFAULT_AUTH_SELECTION });
  }

  function applyAutofilledCredential(
    nextSelection: PubDressSelection,
    nextPassword: string,
  ): void {
    if (!browserHost) return;
    const normalizedSelection = normalizePubDressCredentialInput(
      nextSelection,
      selection,
    );
    setUseRememberedHint(false);
    setSelection(normalizedSelection);
    setPassword(nextPassword);
    setIdempotencyKey(newIdempotencyKey());
    setResolutionSelection(normalizedSelection);
    setResolutionArmed(true);
    pendingAutofillCredential.current = {
      password: nextPassword,
      selection: normalizedSelection,
    };
    nativeRegistration.reset();
    nativeAuthentication.reset();
  }

  function resolvePubDressNow(): void {
    const slugLength = [...selection.slug].length;
    if (!canResolve || slugLength < 2 || slugLength > 32) {
      return;
    }
    if (selectionMatchesResolution && resolutionArmed) {
      void resolutionQuery.refetch();
      return;
    }
    setResolutionSelection(selection);
    setResolutionArmed(true);
  }

  function resolvedNativePubDress(): string | undefined {
    if (identityState.kind !== "form") {
      return undefined;
    }
    if (identityState.mode === "remembered") {
      return identityState.rememberedPubDress;
    }
    if (!selectionMatchesResolution) {
      return undefined;
    }
    if (
      identityState.mode === "sign-in" &&
      resolutionQuery.data?.kind === "registered"
    ) {
      return resolutionQuery.data.pubDress;
    }
    if (
      identityState.mode === "register" &&
      resolutionQuery.data?.kind === "available"
    ) {
      return resolutionQuery.data.pubDress;
    }
    return undefined;
  }

  function submitIdentity(): void {
    if (identityState.kind === "provider-password") {
      const providerHost = providerPasswordHost(host.kind);
      if (
        providerHost !== undefined &&
        !identityState.busy &&
        validNativePassword(password)
      ) {
        providerPassword.mutate(providerHost);
      }
      return;
    }
    if (identityState.kind !== "form" || identityState.busy) {
      return;
    }
    switch (identityState.mode) {
      case "sign-in":
      case "remembered": {
        const pubDress = resolvedNativePubDress();
        if (pubDress === undefined) {
          return;
        }
        nativeAuthentication.reset();

        nativeAuthentication.mutate({ pubDress, password });
        break;
      }
      case "register": {
        // New Bonds are created through aiaiaiai, never with a password here.
        if (browserHost) return;
        const pubDress = resolvedNativePubDress();
        if (pubDress === undefined) {
          return;
        }
        nativeRegistration.mutate({ pubDress, password });
        break;
      }
      case "provider-register":
        if (status.kind !== "available") return;
        providerRegistration.mutate(selection);
        break;
      case "initial":
      case "resolving":
        break;
    }
  }

  function authorizeBrowserProvider(provider: BrowserIdentityProvider): void {
    const url = new BeginBrowserProviderAuthorization(
      dependencies.identity,
    ).execute(provider);
    if (url !== undefined) {
      window.location.assign(url);
    }
  }

  useEffect(() => {
    if (
      pendingAutofillCredential.current === undefined ||
      nativePending ||
      resolutionQuery.isFetching ||
      !validNativePassword(pendingAutofillCredential.current.password) ||
      pendingAutofillCredential.current.selection.discriminator !==
        resolutionSelection.discriminator ||
      pendingAutofillCredential.current.selection.slug !==
        resolutionSelection.slug ||
      !selectionMatchesResolution
    ) {
      return;
    }

    const credential = pendingAutofillCredential.current;
    const resolution = resolutionQuery.data;
    if (resolution?.kind === "registered") {
      pendingAutofillCredential.current = undefined;
      nativeAuthentication.reset();

      nativeAuthentication.mutate({
        pubDress: resolution.pubDress,
        password: credential.password,
      });
      return;
    }
    if (resolution?.kind === "available") {
      // Filling a credential is not consent to create a new account.
      pendingAutofillCredential.current = undefined;
      return;
    }
    if (
      resolution?.kind === "rejected" ||
      resolution?.kind === "rate-limited" ||
      resolution?.kind === "service-unavailable"
    ) {
      pendingAutofillCredential.current = undefined;
    }
  }, [
    nativeAuthentication,
    nativePending,
    nativeRegistration,
    password,
    resolutionQuery.data,
    resolutionQuery.isFetching,
    resolutionSelection.discriminator,
    resolutionSelection.slug,
    selectionMatchesResolution,
  ]);

  const adminRoleInbox =
    adminInboxQuery.data?.kind === "available"
      ? {
          requests: adminInboxQuery.data.requests,
          busy: adminRoleDecision.isPending,
          failed:
            adminRoleDecision.data?.kind === "service-unavailable" ||
            adminRoleDecision.isError,
          onDecide: (pubDress: string, approve: boolean) =>
            adminRoleDecision.mutate({ pubDress, approve }),
        }
      : undefined;

  if (migration !== undefined && viewModel.identity.kind === "authenticated") {
    return (
      <AisMigrationScreen
        hostLabel={viewModel.hostLabel}
        safeArea={viewModel.safeArea}
        stage={migration.stage}
        reason={migration.reason}
        busy={migrationBusy}
        onConfirm={confirmMigration}
        onBack={() => setMigration(undefined)}
      />
    );
  }

  if (viewModel.identity.kind === "authenticated") {
    // No Avaia runtime is published yet, so there is nothing to fetch on any
    // device. Both the Dock and the setup surface state that same device truth.
    const deviceAvaiaAvailability = avaiaAvailability({
      acceleratedGraphics: "gpu" in navigator,
    });
    const ownedAvaiaPubDress = viewModel.identity.avaiaPubDress;
    return (
      <ProductActivation
        identity={dependencies.identity}
        core={dependencies.core}
        owner={viewModel.identity.pubDress}
        {...(aisBrowserSession === undefined
          ? {}
          : { onBrowserSessionState, onBrowserSessionLost })}
      >
        <SubscriptionStatusProvider
          previewCycle={
            viewModel.identity.pubDress === "0x0sky" &&
            !dependencies.subscriptions &&
            !dependencies.marketCatalog?.subscriptions
          }
          owner={viewModel.identity.pubDress}
          avaia={ownedAvaiaPubDress}
          core={dependencies.core}
          source={
            dependencies.subscriptions ??
            dependencies.marketCatalog?.subscriptions
          }
        >
          <AuthenticatedMapHomeView
            {...(business === undefined
              ? {}
              : {
                  contextualDock: (observation) => (
                    <BusinessDock
                      directory={business.directory}
                      navigation={business.navigation}
                      geolocation={dependencies.host.geolocation}
                      {...(observation === undefined ? {} : { observation })}
                    />
                  ),
                })}
            {...(adminRoleInbox === undefined ? {} : { adminRoleInbox })}
            {...(organizationsAccess === undefined
              ? {}
              : {
                  organizations: {
                    loading: organizationsQuery.isPending,
                    items:
                      organizationsQuery.data?.kind === "available"
                        ? organizationsQuery.data.organizations
                        : [],
                    error:
                      organizationsQuery.data !== undefined &&
                      organizationsQuery.data.kind !== "available"
                        ? organizationsQuery.data.kind
                        : undefined,
                    busy: createOrganization.isPending,
                    feedback:
                      createOrganization.data?.kind === "created"
                        ? "Organization created"
                        : createOrganization.data?.kind === "already-created"
                          ? "Organization already exists"
                          : createOrganization.data?.kind === "rejected"
                            ? createOrganization.data.reason
                            : createOrganization.data?.kind ===
                                "service-unavailable"
                              ? "Service unavailable"
                              : undefined,
                    onCreate: (
                      pubDress: string,
                      role: "owner" | "maintainer",
                    ) => {
                      createOrganization.mutate({ pubDress, role });
                    },
                  },
                })}
            hostLabel={viewModel.hostLabel}
            key={viewModel.identity.pubDress}
            pubDress={viewModel.identity.pubDress}
            {...(viewModel.identity.pubDressUrl === undefined
              ? {}
              : { pubDressUrl: viewModel.identity.pubDressUrl })}
            renderer={dependencies.mapRenderer}
            geolocation={dependencies.host.geolocation}
            {...(dependencies.onManualBondMove === undefined
              ? {}
              : { onManualBondMove: dependencies.onManualBondMove })}
            feedback={dependencies.host}
            sound={dependencies.host.sound}
            runtime={viewModel.runtime}
            safeArea={viewModel.safeArea}
            section={section}
            {...(dependencies.localModel === undefined
              ? {}
              : { localModel: dependencies.localModel })}
            {...(hasPubInfoAccess(dependencies.identity)
              ? { pubInfo: dependencies.identity }
              : {})}
            {...(hasCommittedAwardAccess(dependencies.identity)
              ? { committedAwards: dependencies.identity }
              : {})}
            {...(hasXpingEngineAccess(dependencies.identity)
              ? { xpingEngine: dependencies.identity }
              : {})}
            {...(hasSeedsWalletAccess(dependencies.identity)
              ? { seedsWallet: dependencies.identity }
              : {})}
            {...(hasFindAttestation(dependencies.identity)
              ? { findAttestation: dependencies.identity }
              : {})}
            findItems={dependencies.core}
            {...(dependencies.marketCatalog === undefined
              ? {}
              : { marketCatalog: dependencies.marketCatalog })}
            {...(dependencies.courierDirectory === undefined
              ? {}
              : { courierDirectory: dependencies.courierDirectory })}
            {...(hasNearbySpeechAccess(dependencies.identity)
              ? { nearbySpeech: dependencies.identity }
              : {})}
            {...(hasBusinessStationAccess(dependencies.identity)
              ? { businessStations: dependencies.identity }
              : {})}
            {...(providerConnections === undefined
              ? {}
              : { connectedProviders: providerConnections })}
            {...(providerConnections === undefined
              ? {}
              : browserHost
                ? {
                    onDisconnectProvider: (provider: BondProviderType) => {
                      if (!browserProviderDisconnect.isPending) {
                        browserProviderDisconnect.mutate(provider);
                      }
                    },
                  }
                : host.kind === "telegram"
                  ? {
                      // This host's own proof authenticated it as "telegram", so
                      // there is exactly one row to disconnect and no `provider`
                      // to forward — the service resolves it from that same proof.
                      onDisconnectProvider: () => {
                        if (!selfProviderDisconnect.isPending) {
                          selfProviderDisconnect.mutate();
                        }
                      },
                    }
                  : {})}
            // A host that is itself Telegram or Discord can follow that provider's
            // URL scheme. Browser GitHub bindings intentionally have no deep link.
            providerDeepLinks={providerDeepLinks}
            onNavigate={(route: ShellRoute) => {
              void navigate({ to: route });
            }}
            avaiaAvailability={deviceAvaiaAvailability}
            slugEdit={createProfileSlugViewState(
              viewModel.identity.pubDress,
              slugDraft,
              renameSlug.isPending,
              renameSlug.data,
            )}
            {...(avaiaProfileAccess === undefined
              ? {}
              : {
                  avaiaSetup: createAvaiaSetupViewState({
                    load: avaiaProfileQuery.data ?? { kind: "loading" },
                    fallbackAddress: viewModel.identity.avaiaPubDress,
                    draftSlugStem: avaiaProfileSlugStemDraft,
                    pending: saveAvaiaProfile.isPending,
                    result: saveAvaiaProfile.data,
                  }),
                  ...(avaiaProfileAccess.travelAvaiaToBond === undefined
                    ? {}
                    : {
                        onBringAvaia: async (position: {
                          longitude: number;
                          latitude: number;
                        }): Promise<AvaiaTravelResult> => {
                          try {
                            const result =
                              await avaiaProfileAccess.travelAvaiaToBond!(
                                position,
                              );
                            if (result.kind === "arrived") {
                              queryClient.setQueryData(["avaia-profile"], {
                                kind: "available",
                                profile: result.profile,
                              });
                            }
                            return result;
                          } catch {
                            return { kind: "service-unavailable" };
                          }
                        },
                      }),
                  ...(avaiaProfileAccess.chooseAvaiaAvatarModel === undefined
                    ? {}
                    : {
                        // Drawn at once, kept by the service; a refusal reads
                        // back whatever the service actually holds.
                        onAvaiaAvatarModel: (model: string) => {
                          const current =
                            queryClient.getQueryData<AvaiaProfileReadResult>([
                              "avaia-profile",
                            ]);
                          if (current?.kind === "available") {
                            queryClient.setQueryData(["avaia-profile"], {
                              kind: "available",
                              profile: {
                                ...current.profile,
                                avatarModel: model,
                              },
                            });
                          }
                          void avaiaProfileAccess.chooseAvaiaAvatarModel!(model)
                            .catch(
                              () => ({ kind: "service-unavailable" }) as const,
                            )
                            .then((result) => {
                              if (result.kind === "chosen") {
                                queryClient.setQueryData(["avaia-profile"], {
                                  kind: "available",
                                  profile: result.profile,
                                });
                              } else {
                                void queryClient.invalidateQueries({
                                  queryKey: ["avaia-profile"],
                                });
                              }
                            });
                        },
                      }),
                  onAvaiaSetupChange: (slugStem: string) => {
                    saveAvaiaProfile.reset();
                    setAvaiaProfileSlugStemDraft(slugStem);
                  },
                  // The surface waits for the service before it closes, so the
                  // answer it acts on is the one that was actually stored.
                  onAvaiaSetupSubmit: async () => {
                    const currentAvaiaAddress =
                      avaiaProfileQuery.data?.kind === "available"
                        ? avaiaProfileQuery.data.profile.pubDress
                        : ownedAvaiaPubDress;
                    if (
                      currentAvaiaAddress === undefined ||
                      saveAvaiaProfile.isPending
                    ) {
                      return undefined;
                    }
                    // With no draft, the person accepted the address the Avaia
                    // already holds — saving it is what configures the Avaia.
                    const pubDress =
                      avaiaProfileSlugStemDraft === undefined
                        ? currentAvaiaAddress
                        : composeAvaiaPubDress(
                            currentAvaiaAddress,
                            avaiaProfileSlugStemDraft,
                          );
                    if (pubDress === undefined) return undefined;
                    return saveAvaiaProfile
                      .mutateAsync(pubDress)
                      .catch(() => undefined);
                  },
                })}
            onSlugChange={(next: string) => {
              renameSlug.reset();
              setSlugDraft(next);
            }}
            onSlugSubmit={() => {
              if (slugDraft !== undefined && !renameSlug.isPending) {
                renameSlug.mutate(slugDraft);
              }
            }}
            onSlugReset={() => {
              if (renameSlug.isPending) return;
              renameSlug.reset();
              setSlugDraft(undefined);
            }}
            avatarChoice={avatarChoice}
            {...(identityState.kind !== "authenticated" ||
            identityState.avatarScale === undefined
              ? {}
              : { bondBodyScale: identityState.avatarScale })}
            onAvatarChoice={async (model) =>
              chooseAvatar.isPending
                ? undefined
                : chooseAvatar.mutateAsync(model).catch(() => undefined)
            }
            {...(viewModel.identity.avaiaPubDress === undefined
              ? {}
              : { avaiaPubDress: viewModel.identity.avaiaPubDress })}
            {...(viewModel.identity.native
              ? { onLogout: () => logout.mutate() }
              : {})}
            {...(viewModel.identity.native && browserHost
              ? { onMigrateToAis: migrateToAis }
              : {})}
          />
        </SubscriptionStatusProvider>
      </ProductActivation>
    );
  }

  const resumePubDress =
    browserHost &&
    pendingBrowserProvider === undefined &&
    (nativeContextQuery.data?.kind === "anonymous" ||
      nativeContextQuery.data?.kind === "remembered")
      ? lastActiveAddress
      : undefined;
  const aisSignIn = browserHost
    ? {
        href: aisSignInHref("/", resumePubDress),
        failure: aisFailure,
        resumePubDress,
      }
    : aisOnlyHost
      ? {
          // Back to the Mini App's own path, inside the same Telegram view.
          href: aisSignInHref(window.location.pathname),
          failure: aisFailure,
          legacy: false,
        }
      : undefined;
  const providerContext = browserProviderContextQuery.data;
  const browserProviderAuth = browserHost
    ? {
        available:
          providerContext?.kind === "none" ||
          providerContext?.kind === "pending"
            ? providerContext.available
            : { telegram: false, discord: false, github: false },
        onAuthorize: authorizeBrowserProvider,
        onApplySuggestedPubDress: applySuggestedPubDress,
        onChooseExistingIdentity: chooseExistingIdentity,
        ...(providerContext?.kind === "pending" &&
        providerContext.suggestedPubDress !== undefined
          ? { suggestedPubDress: providerContext.suggestedPubDress }
          : {}),
        ...(pendingBrowserProvider === undefined
          ? {}
          : { pendingProvider: pendingBrowserProvider }),
      }
    : undefined;

  if (business !== undefined) {
    return (
      <BusinessWorld
        renderer={dependencies.mapRenderer}
        directory={business.directory}
        navigation={business.navigation}
        geolocation={dependencies.host.geolocation}
      />
    );
  }

  return (
    <IdentityFoundationView
      password={password}
      pubDressLabelDerivation={pubDressLabelQuery.data}
      pubDressLabelDerivationPending={
        pubDressLabelEnabled && pubDressLabelQuery.isFetching
      }
      selection={selection}
      viewModel={viewModel}
      browserProviderAuth={browserProviderAuth}
      aisSignIn={aisSignIn}
      {...(aisHost && identityState.kind === "unavailable"
        ? { onRetryContext: () => void nativeContextQuery.refetch() }
        : {})}
      onCredentialAutofill={applyAutofilledCredential}
      onAvatarChoice={(model) => {
        if (!chooseAvatar.isPending) chooseAvatar.mutate(model);
      }}
      onSkipAvatarChoice={() => setAvatarStepDeclined(true)}
      onForgetRemembered={() => forgetRemembered.mutate()}
      onLogout={() => logout.mutate()}
      onPasswordChange={(nextPassword) => {
        pendingAutofillCredential.current = undefined;
        setPassword(nextPassword);
      }}
      onResolvePubDress={resolvePubDressNow}
      onSelectionChange={changeSelection}
      onSubmit={submitIdentity}
      {...(credentialHandoff === undefined
        ? {}
        : {
            passwordHandoff: {
              open: () => dependencies.host.openExternal(credentialHandoff),
              returned: () => void refreshIdentityProjections(),
            },
          })}
    />
  );
}

const foundationRouteTree = foundationRoute.addChildren([
  worldRoute,
  identityRoute,
  settingsRoute,
]);

const routeTree = rootRoute.addChildren([foundationRouteTree, mapRoute]);

export function ProductApp({
  subscriptions,
  core,
  host,
  identity,
  mapRenderer,
  onManualBondMove,
  localModel,
  courierDirectory,
  marketCatalog,
  business,
  routerBasepath = "/",
}: ProductAppProps) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            refetchOnWindowFocus: false,
          },
        },
      }),
  );
  const [router] = useState(() =>
    createRouter({
      routeTree,
      basepath: routerBasepath,
      context: {
        dependencies: {
          ...(subscriptions === undefined ? {} : { subscriptions }),
          core,
          ...(business === undefined ? {} : { business }),
          host,
          identity,
          mapRenderer,
          ...(onManualBondMove === undefined ? {} : { onManualBondMove }),
          ...(localModel === undefined ? {} : { localModel }),
          ...(courierDirectory === undefined ? {} : { courierDirectory }),
          ...(marketCatalog === undefined ? {} : { marketCatalog }),
        },
      },
    }),
  );

  useEffect(() => {
    host.ready();
  }, [host]);
  useSoundPreferenceSync(host.sound);

  return (
    <QueryClientProvider client={queryClient}>
      <ToastViewportProvider>
        <SystemInformerProvider>
          <FailureNoticeProvider sound={host.sound} feedback={host}>
            <RouterProvider router={router} />
          </FailureNoticeProvider>
        </SystemInformerProvider>
      </ToastViewportProvider>
    </QueryClientProvider>
  );
}

declare module "@tanstack/react-router" {
  interface Register {
    router: ReturnType<typeof createRouter>;
  }
}

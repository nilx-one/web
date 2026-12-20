// © 2026 aiaiaiai · aiaiaiai.org
// SPDX-License-Identifier: MPL-2.0

import { parseAvatarScale } from "@nilx-one/identity-http";
import { useLocalization } from "@nilx-one/product-app/localization";
import { standingForPublishedExperience } from "@nilx-one/product-app/progression";
import { useEffect, useState, type ReactNode } from "react";

import "./public-bond.css";

/** A WGS84 coordinate in decimal degrees, as read from the wire's E7 form. */
export interface PublicCoordinate {
  longitude: number;
  latitude: number;
}

/**
 * The owner-published location for a Bond's Avaia (see
 * `IdentityRepository::read_avaia_location` in the identity service). This is
 * never the local, never-persisted walking position described in
 * `avaia-walk.md`.
 */
export interface PublicAvaiaLocation {
  coordinate: PublicCoordinate;
}

export interface PublicAvaiaProjection {
  pubDress: string;
  avatarModel?: string;
  /** This Avaia's height over its chassis's own, from the identity service. */
  avatarScale?: number;
  configurationState?: "configured" | "unconfigured";
  location?: PublicAvaiaLocation;
}

/** Activity experience published in this Bond's `pub_info`. */
export interface PublicExperience {
  bondXp: number;
  avaiaXp: number;
}

export interface PublicBondProjection {
  bondType?: "person" | "business";
  pubDress: string;
  pubDressUrl: string;
  avaia?: PublicAvaiaProjection;
  experience: PublicExperience;
}

export type PublicBondState =
  | { kind: "loading" }
  | { kind: "ready"; bond: PublicBondProjection }
  | { kind: "not-found" }
  | { kind: "unavailable" };

interface PublicBondPageProps {
  renderBusiness?: (bond: PublicBondProjection) => ReactNode;
  /** A person's Bond in the world; absent, the standalone card. */
  renderPerson?: (bond: PublicBondProjection) => ReactNode;
  fetchImpl?: typeof globalThis.fetch;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/** Matches the E7 wire scale in `ox1_contracts::GEO_COORDINATE_E7_SCALE`. */
const GEO_COORDINATE_E7_SCALE = 10_000_000;

function parseCoordinate(value: unknown): PublicCoordinate | undefined {
  if (
    !isRecord(value) ||
    typeof value.longitude_e7 !== "string" ||
    typeof value.latitude_e7 !== "string"
  ) {
    return undefined;
  }
  const longitudeE7 = Number(value.longitude_e7);
  const latitudeE7 = Number(value.latitude_e7);
  if (!Number.isFinite(longitudeE7) || !Number.isFinite(latitudeE7)) {
    return undefined;
  }
  return {
    longitude: longitudeE7 / GEO_COORDINATE_E7_SCALE,
    latitude: latitudeE7 / GEO_COORDINATE_E7_SCALE,
  };
}

function parseAvaiaLocation(value: unknown): PublicAvaiaLocation | undefined {
  if (!isRecord(value)) {
    return undefined;
  }
  const coordinate = parseCoordinate(value.coordinate);
  return coordinate === undefined ? undefined : { coordinate };
}

function avatarScale(value: unknown): { avatarScale?: number } {
  const scale = parseAvatarScale(value);
  return scale === undefined ? {} : { avatarScale: scale };
}

function parseAvaiaProjection(
  value: unknown,
): PublicAvaiaProjection | undefined {
  if (!isRecord(value) || typeof value.pub_dress !== "string") {
    return undefined;
  }
  const location = parseAvaiaLocation(value.location);
  const configurationState =
    value.configuration_state === "configured" ||
    value.configuration_state === "unconfigured"
      ? value.configuration_state
      : undefined;
  return {
    pubDress: value.pub_dress,
    ...(typeof value.avatar_model === "string"
      ? { avatarModel: value.avatar_model }
      : {}),
    ...avatarScale(value.avatar_scale),
    ...(configurationState === undefined ? {} : { configurationState }),
    ...(location === undefined ? {} : { location }),
  };
}

function parseExperience(value: unknown): PublicExperience {
  if (
    !isRecord(value) ||
    !isRecord(value.experience) ||
    value.experience.authority !== "client"
  ) {
    return { bondXp: 0, avaiaXp: 0 };
  }
  return {
    bondXp: experienceTotal(value.experience.bond_xp),
    avaiaXp: experienceTotal(value.experience.avaia_xp),
  };
}

function experienceTotal(value: unknown): number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0
    ? value
    : 0;
}

function parseProjection(value: unknown): PublicBondProjection | undefined {
  if (
    !isRecord(value) ||
    typeof value.pub_dress !== "string" ||
    typeof value.pub_dress_url !== "string"
  ) {
    return undefined;
  }
  const avaia = parseAvaiaProjection(value.avaia);
  return {
    ...(value.bond_type === "business"
      ? { bondType: "business" as const }
      : {}),
    pubDress: value.pub_dress,
    pubDressUrl: value.pub_dress_url,
    ...(avaia === undefined ? {} : { avaia }),
    experience: parseExperience(value.pub_info),
  };
}

function asciiFoldHostname(hostname: string): string {
  return hostname.replace(/[A-Z]/g, (character) => character.toLowerCase());
}

export function isPublicBondHostname(hostname: string): boolean {
  const normalized = asciiFoldHostname(hostname).replace(/\.$/, "");
  const zone = ".nilx.one";
  if (!normalized.endsWith(zone)) {
    return false;
  }
  const label = normalized.slice(0, -zone.length);
  return (
    label.length > 0 &&
    !label.includes(".") &&
    (label.startsWith("0x") || label.startsWith("xn--"))
  );
}

export async function readPublicBond(
  fetchImpl: typeof globalThis.fetch = globalThis.fetch.bind(globalThis),
): Promise<PublicBondState> {
  try {
    const response = await fetchImpl("/api/v1/identity/public", {
      cache: "no-store",
      credentials: "omit",
    });
    if (response.status === 404) {
      return { kind: "not-found" };
    }
    if (!response.ok) {
      return { kind: "unavailable" };
    }
    const projection = parseProjection(await response.json());
    return projection === undefined
      ? { kind: "unavailable" }
      : { kind: "ready", bond: projection };
  } catch {
    return { kind: "unavailable" };
  }
}

function experienceSummary(
  template: string,
  level: number,
  xp: number,
): string {
  return template.replace("{level}", String(level)).replace("{xp}", String(xp));
}

function PublicBondCard({ bond }: { bond: PublicBondProjection }) {
  const { t } = useLocalization();
  const standing = standingForPublishedExperience(bond.experience, {
    avaiaConfigured: bond.avaia?.configurationState === "configured",
  });
  const summary = t("public.experience.summary");
  return (
    <main className="public-bond-page">
      <article className="public-bond-card" aria-labelledby="public-bond-title">
        <p className="public-bond-kicker">0x1 · Bond</p>
        <h1 id="public-bond-title">{bond.pubDress}</h1>
        <a className="public-bond-address" href={bond.pubDressUrl}>
          {bond.pubDressUrl.replace(/^https:\/\//, "")}
        </a>

        <dl className="public-bond-facts">
          <div>
            <dt>{t("public.experience.bond")}</dt>
            <dd>
              {experienceSummary(
                summary,
                standing.bond.level,
                standing.bond.xp,
              )}
            </dd>
          </div>
          <div>
            <dt>{t("public.experience.avaia")}</dt>
            <dd>
              {experienceSummary(
                summary,
                standing.avaia.level,
                standing.avaia.xp,
              )}
            </dd>
          </div>
          <div className="public-bond-reported">
            <dt>{t("public.experience.reported")}</dt>
            <dd hidden />
          </div>
          {bond.avaia === undefined ? null : (
            <div>
              <dt>Avaia</dt>
              <dd>{bond.avaia.pubDress}</dd>
            </div>
          )}
          {bond.avaia?.avatarModel === undefined ? null : (
            <div>
              <dt>{t("public.body")}</dt>
              <dd>{bond.avaia.avatarModel}</dd>
            </div>
          )}
          {bond.avaia?.location === undefined ? null : (
            <div>
              <dt>{t("public.location")}</dt>
              <dd>
                {bond.avaia.location.coordinate.latitude.toFixed(4)},{" "}
                {bond.avaia.location.coordinate.longitude.toFixed(4)}
              </dd>
            </div>
          )}
        </dl>

        <a className="public-bond-home" href="https://nilx.one/">
          {t("public.enter")} <span aria-hidden="true">↗</span>
        </a>
      </article>
      <footer>© 2026 aiaiaiai · aiaiaiai.org</footer>
    </main>
  );
}

function PublicBondMessage({ state }: { state: "not-found" | "unavailable" }) {
  const { t } = useLocalization();
  return (
    <main className="public-bond-page">
      <section
        className="public-bond-card public-bond-card--message"
        role="status"
      >
        <p className="public-bond-kicker">0x1 · Bond</p>
        <h1>
          {state === "not-found"
            ? t("public.notFound")
            : t("public.unavailable")}
        </h1>
        <p>
          {state === "not-found"
            ? t("public.notFoundDetail")
            : t("public.unavailableDetail")}
        </p>
        <a className="public-bond-home" href="https://nilx.one/">
          nilx.one <span aria-hidden="true">↗</span>
        </a>
      </section>
      <footer>© 2026 aiaiaiai · aiaiaiai.org</footer>
    </main>
  );
}

export function PublicBondPage({
  fetchImpl,
  renderBusiness,
  renderPerson,
}: PublicBondPageProps) {
  const { t } = useLocalization();
  const [state, setState] = useState<PublicBondState>({ kind: "loading" });

  useEffect(() => {
    let active = true;
    void readPublicBond(fetchImpl).then((next) => {
      if (active) setState(next);
    });
    return () => {
      active = false;
    };
  }, [fetchImpl]);

  if (state.kind === "ready") {
    if (state.bond.bondType === "business" && renderBusiness !== undefined)
      return renderBusiness(state.bond);
    if (state.bond.bondType !== "business" && renderPerson !== undefined)
      return renderPerson(state.bond);
    return <PublicBondCard bond={state.bond} />;
  }
  if (state.kind === "not-found" || state.kind === "unavailable") {
    return <PublicBondMessage state={state.kind} />;
  }
  return (
    <main className="public-bond-page" aria-busy="true">
      <section className="public-bond-card public-bond-card--message">
        <p className="public-bond-kicker">0x1 · Bond</p>
        <h1>{t("public.resolving")}</h1>
      </section>
    </main>
  );
}

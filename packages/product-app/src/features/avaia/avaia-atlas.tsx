// © 2026 aiaiaiai · aiaiaiai.org
// SPDX-License-Identifier: MPL-2.0

import type { MapLandmark } from "@nilx-one/map-contract";
import { useId, type ReactNode } from "react";

import { useLocalization, type ProductLocale } from "../../shell/localization";
import { landmarkKindLabel, landmarkLabel } from "../map/avaia-lines";
import type { DescribedLandmark } from "../map/landmark-notebook";
import { placeLandmark, type FondPlace } from "../map/place-affinity";

export interface AvaiaAtlasProps {
  /** The places it keeps coming back to, dearest first. */
  readonly favourites: readonly FondPlace[];
  readonly studied: readonly { readonly landmark: MapLandmark }[];
  readonly seen: readonly { readonly landmark: MapLandmark }[];
  /** What it said about each landmark, kept on the drive's `keep`. */
  readonly descriptions: readonly DescribedLandmark[];
  /** Rare finds it saw and left for its Bond. */
  readonly leads: readonly {
    readonly artifactId: string;
    readonly tier: number;
  }[];
}

/** What the Avaia knows of the world it walks: its own places and finds. */
export function AvaiaAtlas({
  favourites,
  studied,
  seen,
  descriptions,
  leads,
}: AvaiaAtlasProps) {
  const { t, resolved: locale } = useLocalization();
  return (
    <>
      {favourites.length === 0 ? null : (
        <AtlasSection title={t("avaia.favourites.title")}>
          <ul className="avaia-notebook__list">
            {favourites.map((place) => (
              <li key={place.id}>
                <strong>
                  {place.lovedAt === undefined ? null : (
                    <span aria-hidden="true">♥ </span>
                  )}
                  {landmarkLabel(locale, placeLandmark(place))}
                </strong>
                <small>
                  {[
                    locale === "en"
                      ? place.kind
                      : landmarkKindLabel(locale, place.kind),
                    ...(place.lovedAt === undefined
                      ? []
                      : [t("avaia.favourites.loved")]),
                    t("avaia.favourites.visits").replace(
                      "{count}",
                      String(place.visits),
                    ),
                  ].join(" · ")}
                </small>
              </li>
            ))}
          </ul>
        </AtlasSection>
      )}
      <AtlasSection title={t("avaia.notebook.title")}>
        {studied.length === 0 ? (
          <p className="profile-edit__note">{t("avaia.notebook.empty")}</p>
        ) : (
          <NotebookLandmarks
            locale={locale}
            landmarks={studied}
            descriptions={descriptions}
          />
        )}
        <p className="interface-settings__note">{t("avaia.notebook.note")}</p>
      </AtlasSection>
      {seen.length === 0 ? null : (
        <AtlasSection title={t("avaia.seen.title")}>
          <NotebookLandmarks
            locale={locale}
            landmarks={seen}
            descriptions={descriptions}
          />
        </AtlasSection>
      )}
      <AtlasSection title={t("avaia.finds.title")}>
        {leads.length === 0 ? (
          <p className="profile-edit__note">{t("avaia.finds.empty")}</p>
        ) : (
          <ul className="avaia-notebook__list">
            {leads.map((lead) => (
              <li key={lead.artifactId}>
                <strong>
                  {t("avaia.finds.leadTitle").replace(
                    "{tier}",
                    String(lead.tier),
                  )}
                </strong>
                <small>{t("avaia.finds.leadDetail")}</small>
              </li>
            ))}
          </ul>
        )}
        <p className="interface-settings__note">{t("avaia.finds.note")}</p>
      </AtlasSection>
    </>
  );
}

function AtlasSection({
  title,
  children,
}: {
  readonly title: string;
  readonly children: ReactNode;
}) {
  const id = useId();
  return (
    <section className="avaia-notebook" aria-labelledby={id}>
      <span className="interface-settings__eyebrow" id={id}>
        {title}
      </span>
      {children}
    </section>
  );
}

/** Landmarks from the notebook, each with the archive's kind and facts. */
function NotebookLandmarks({
  locale,
  landmarks,
  descriptions,
}: {
  readonly locale: ProductLocale;
  readonly landmarks: readonly { readonly landmark: MapLandmark }[];
  readonly descriptions: readonly DescribedLandmark[];
}) {
  return (
    <ul className="avaia-notebook__list">
      {landmarks.map(({ landmark }) => (
        <li key={landmark.id}>
          <strong>{landmarkLabel(locale, landmark)}</strong>
          <NotebookDescription
            text={
              descriptions.find((entry) => entry.landmarkId === landmark.id)
                ?.text
            }
          />
          <small>
            {[
              locale === "en"
                ? landmark.kind
                : landmarkKindLabel(locale, landmark.kind),
              ...Object.entries(landmark.facts)
                .filter(([key]) => !key.startsWith("name"))
                .map(([key, value]) => `${key}: ${value}`),
            ].join(" · ")}
          </small>
        </li>
      ))}
    </ul>
  );
}

function NotebookDescription({ text }: { readonly text: string | undefined }) {
  return text === undefined ? null : (
    <p className="avaia-notebook__description">{text}</p>
  );
}

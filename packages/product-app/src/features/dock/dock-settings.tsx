// © 2026 aiaiaiai · aiaiaiai.org
// SPDX-License-Identifier: MPL-2.0

import type { SoundCapability } from "@nilx-one/host-contract";
import type { MapDimension } from "@nilx-one/map-contract";

import type { AppearancePreference } from "../../shell/appearance";
import { LANGUAGE_KEYS } from "../../shell/language-settings";
import {
  HOST_LABEL_KEYS,
  RUNTIME_LABEL_KEYS,
  translateFirst,
  useLocalization,
} from "../../shell/localization";
import {
  IDENTITY_ROUTE,
  type ShellRoute,
  type ShellSection,
} from "../../shell/routes";
import { useSoundPreference } from "../../shell/sound-preference";
import type { ProviderRowViewState } from "../identity/bond-providers-view-model";
import type { RuntimeViewState } from "../identity/identity-foundation-view-model";
import { SubscriptionIdentity } from "../subscription/subscription-status";
import { BondEmblem } from "./dock-emblem";
import {
  DockFactRow,
  DockLinkRow,
  DockList,
  DockRow,
  DockService,
} from "./dock-list";
import type { DockDetail } from "./dock-screens";

export interface DockSettingsProps {
  readonly pubDress: string;
  readonly appearance: AppearancePreference;
  readonly dimension: MapDimension;
  /** Absent or unsupported, this host has no sound to set. */
  readonly sound: SoundCapability | undefined;
  /** Absent where no model can run; `waiting` marks its next step. */
  readonly model: { readonly waiting: boolean } | undefined;
  /** This Bond's finds are picked up by a rule it may change. */
  readonly finds: boolean;
  readonly notices: number;
  /** The services attached to this Bond, once they are known. */
  readonly services: readonly ProviderRowViewState[] | undefined;
  /** The session can be ended or moved from here. */
  readonly security: boolean;
  /** The Core contract this world runs on, when Core has answered. */
  readonly contract: string | undefined;
  readonly section: ShellSection;
  onOpen(detail: DockDetail): void;
  onNavigate(route: ShellRoute): void;
}

/** Everything that can be set, each with what it is set to right now. */
export function DockSettings({
  pubDress,
  appearance,
  dimension,
  sound,
  model,
  finds,
  notices,
  services,
  security,
  contract,
  section,
  onOpen,
  onNavigate,
}: DockSettingsProps) {
  const { t, preference: language } = useLocalization();
  const loudness = useSoundPreference();
  return (
    <>
      <DockList profile>
        <DockLinkRow
          icon={<BondEmblem />}
          label={<SubscriptionIdentity address={pubDress} badge />}
          detail={t("settings.profile")}
          route={IDENTITY_ROUTE}
          section={section}
          onNavigate={onNavigate}
        />
      </DockList>
      <DockList label={t("header.settings")}>
        <DockRow
          icon="general"
          label={t("settings.general")}
          value={t(LANGUAGE_KEYS[language])}
          onPress={() => onOpen("general")}
        />
        <DockRow
          icon="graphics"
          label={t("settings.graphics")}
          value={[
            t(`settings.appearance.${appearance}`),
            t(
              dimension === "flat"
                ? "settings.depth.twoD"
                : "settings.depth.threeD",
            ),
          ].join(" · ")}
          onPress={() => onOpen("graphics")}
        />
        {sound?.supported === true ? (
          <DockRow
            icon="sound"
            label={t("settings.sounds")}
            value={t(`settings.sound.${loudness}`)}
            onPress={() => onOpen("sounds")}
          />
        ) : null}
        {model === undefined ? null : (
          <DockRow
            icon="model"
            label={t("settings.localModel.legend")}
            attention={model.waiting}
            onPress={() => onOpen("model")}
          />
        )}
        {finds ? (
          <DockRow
            icon="finds"
            label={t("settings.finds")}
            onPress={() => onOpen("finds")}
          />
        ) : null}
        <DockRow
          icon="bell"
          label={t("notices.title")}
          value={notices === 0 ? t("settings.noticesNone") : notices}
          onPress={() => onOpen("notices")}
        />
        <DockRow
          icon="services"
          label={t("settings.services")}
          {...(services === undefined || services.length === 0
            ? {}
            : {
                value: services.map((service) => (
                  <DockService
                    key={service.provider}
                    provider={service.provider}
                    label={service.label}
                  />
                )),
              })}
          onPress={() => onOpen("providers")}
        />
        {security ? (
          <DockRow
            icon="security"
            label={t("settings.security")}
            onPress={() => onOpen("security")}
          />
        ) : null}
        <DockRow
          icon="about"
          label={t("settings.about")}
          {...(contract === undefined ? {} : { value: contract })}
          onPress={() => onOpen("about")}
        />
      </DockList>
      <p className="interface-settings__note">{t("settings.presentation")}</p>
    </>
  );
}

export interface DockSecurityProps {
  /** Absent where this session cannot be ended from the inside. */
  readonly onLogout: (() => void) | undefined;
  /** Offered to native sessions: the Bond moves to aiaiaiai Identity. */
  readonly onMigrateToAis: (() => void) | undefined;
}

export function DockSecurity({ onLogout, onMigrateToAis }: DockSecurityProps) {
  const { t } = useLocalization();
  return (
    <>
      <DockList label={t("settings.security")}>
        {onMigrateToAis === undefined ? null : (
          <DockRow
            icon="transfer"
            label={t("header.moveToAis")}
            onPress={onMigrateToAis}
          />
        )}
        {onLogout === undefined ? null : (
          <DockRow
            icon="signOut"
            label={t("header.signOut")}
            acts
            onPress={onLogout}
          />
        )}
      </DockList>
      {onLogout === undefined ? null : (
        <p className="interface-settings__note">{t("settings.sessionNote")}</p>
      )}
    </>
  );
}

export interface DockAboutProps {
  readonly runtime: RuntimeViewState;
  readonly contract: string | undefined;
  readonly hostLabel: string;
}

/** What this world runs on, in the runtime's own words. */
export function DockAbout({ runtime, contract, hostLabel }: DockAboutProps) {
  const { t } = useLocalization();
  return (
    <DockList label={t("settings.about")}>
      <DockFactRow
        icon="about"
        label={translateFirst(t, runtime.label, RUNTIME_LABEL_KEYS)}
        value={
          <i
            className="dock-dot"
            data-tone={
              runtime.tone === "ready"
                ? "good"
                : runtime.tone === "loading"
                  ? "busy"
                  : "bad"
            }
            aria-hidden="true"
          />
        }
      />
      {contract === undefined ? null : (
        <DockFactRow
          icon="layers"
          label={t("about.contract")}
          value={contract}
        />
      )}
      <DockFactRow
        icon="device"
        label={t("about.host")}
        value={translateFirst(t, hostLabel, HOST_LABEL_KEYS)}
      />
    </DockList>
  );
}

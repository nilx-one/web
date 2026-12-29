// © 2026 aiaiaiai · aiaiaiai.org
// SPDX-License-Identifier: MPL-2.0

import type { MapDimension } from "@nilx-one/map-contract";

import {
  chooseAppearance,
  type AppearancePreference,
} from "../../shell/appearance";
import { useLocalization } from "../../shell/localization";
import { SettingsSlider } from "../../shell/settings-slider";

export interface MapViewSettingsProps {
  readonly appearance: AppearancePreference;
  readonly dimension: MapDimension;
  onDimension(dimension: MapDimension): void;
}

/** How this device draws the world. It changes nothing in the world itself. */
export function MapViewSettings({
  appearance,
  dimension,
  onDimension,
}: MapViewSettingsProps) {
  const { t } = useLocalization();
  return (
    <>
      <fieldset className="interface-settings__appearance">
        <legend>{t("settings.appearance.legend")}</legend>
        <SettingsSlider
          id="appearance-level"
          label={t("settings.appearance.legend")}
          options={(
            [
              [
                "light",
                "settings.appearance.light",
                "settings.appearance.lightDetail",
              ],
              [
                "auto",
                "settings.appearance.auto",
                "settings.appearance.autoDetail",
              ],
              [
                "dark",
                "settings.appearance.dark",
                "settings.appearance.darkDetail",
              ],
            ] as const
          ).map(([value, label, detail]) => ({
            value,
            label: t(label),
            detail: t(detail),
          }))}
          value={appearance}
          onChange={chooseAppearance}
        />
      </fieldset>
      <fieldset className="interface-settings__appearance">
        <legend>{t("settings.depth.legend")}</legend>
        {(
          [
            [
              "volumetric",
              "settings.depth.threeD",
              "settings.depth.threeDDetail",
            ],
            ["flat", "settings.depth.twoD", "settings.depth.twoDDetail"],
          ] as const
        ).map(([mode, label, detail]) => (
          <label key={mode} className="interface-settings__option">
            <span>
              <strong>{t(label)}</strong>
              <small>{t(detail)}</small>
            </span>
            <input
              type="radio"
              name="dimension"
              value={mode}
              checked={dimension === mode}
              onChange={() => onDimension(mode)}
            />
          </label>
        ))}
      </fieldset>
    </>
  );
}

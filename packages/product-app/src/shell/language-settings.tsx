// © 2026 aiaiaiai · aiaiaiai.org
// SPDX-License-Identifier: MPL-2.0

import { SettingsSlider } from "./settings-slider";
import {
  chooseLocale,
  useLocalization,
  type LocalePreference,
  type TranslationKey,
} from "./localization";

const DETECTED_KEYS = {
  en: "settings.language.detected.en",
  "uk-UA": "settings.language.detected.uk",
  "ru-RU": "settings.language.detected.ru",
} as const satisfies Record<string, TranslationKey>;

/** What each choice is called; a language is named in that language. */
export const LANGUAGE_KEYS = {
  auto: "settings.language.auto",
  en: "settings.language.english",
  "uk-UA": "settings.language.ukrainian",
  "ru-RU": "settings.language.russian",
} as const satisfies Record<LocalePreference, TranslationKey>;

/** Local interface language choice. This never enters identity or Core state. */
export function LanguageSettings() {
  const localization = useLocalization();
  const options: readonly LocalePreference[] = [
    "auto",
    ...localization.offered,
  ];

  return (
    <fieldset className="interface-settings__appearance">
      <legend>{localization.t("settings.language.legend")}</legend>
      <SettingsSlider
        id="language-level"
        label={localization.t("settings.language.legend")}
        options={options.map((preference) => ({
          value: preference,
          label: localization.t(LANGUAGE_KEYS[preference]),
          ...(preference === "auto"
            ? { detail: localization.t(DETECTED_KEYS[localization.resolved]) }
            : {}),
        }))}
        value={localization.preference}
        onChange={chooseLocale}
      />
    </fieldset>
  );
}

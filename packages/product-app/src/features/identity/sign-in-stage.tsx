// © 2026 aiaiaiai · aiaiaiai.org
// SPDX-License-Identifier: MPL-2.0

import type { HostSnapshot } from "@nilx-one/host-contract";
import { useEffect, type CSSProperties, type ReactNode } from "react";

import { coverGround, type ResolvedAppearance } from "../../shell/appearance";
import {
  HOST_LABEL_KEYS,
  translateFirst,
  useLocalization,
  type ProductLocale,
} from "../../shell/localization";
import "../dock/dock-glass.css";
import "./sign-in-stage.css";

/**
 * The city behind the panel, and its name on the hologram. The language picks
 * it, as it does on the aiaiaiai sign-in page this one leads to.
 */
const CITIES: Readonly<
  Record<ProductLocale, { readonly scene: string; readonly name?: string }>
> = {
  en: { scene: "kyiv", name: "Kyiv" },
  "uk-UA": { scene: "kyiv", name: "Київ" },
  "ru-RU": { scene: "petersburg" },
};

/** The top of the sky, where a phone's own bar meets the page. */
const SKY: Readonly<Record<ResolvedAppearance, string>> = {
  light: "#8f97cc",
  dark: "#1c2340",
};

const TRAIL = [
  "M12 40C-14 40-30 50-26 62S-8 86 6 92",
  "M92 66C104 70 110 78 108 85S98 95 86 98",
] as const;

/** The sound wave of aiaiaiai, on its coin of gold. */
export function AisWave() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M4 10v4M8 7v10M12 4v16M16 7v10M20 10v4" />
    </svg>
  );
}

/** A title on the panel, with the name it is about in gold. */
export function SignInTitle({
  text,
  name = "0x1",
}: {
  readonly text: string;
  readonly name?: string;
}) {
  const start = text.indexOf(name);
  if (start === -1) return text;
  return (
    <>
      {text.slice(0, start)}
      <span className="identity-copy__name">{name}</span>
      {text.slice(start + name.length)}
    </>
  );
}

/** Who keeps the panel company: the Avaia on watch and the light she trails. */
function SignInCompany() {
  return (
    <div className="sign-in-stage__company" aria-hidden="true">
      <svg
        className="sign-in-stage__trail"
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
      >
        {TRAIL.map((path) => (
          <path key={path} d={path} />
        ))}
        {TRAIL.map((path) => (
          <path
            key={path}
            className="sign-in-stage__spark"
            pathLength="100"
            d={path}
          />
        ))}
      </svg>
      <div className="sign-in-stage__avaia">
        <span />
        <span />
      </div>
    </div>
  );
}

export interface SignInStageProps {
  readonly hostLabel: string;
  readonly safeArea: HostSnapshot["safeArea"];
  /** The heading inside `children` that names the panel. */
  readonly titleId: string;
  /**
   * Nothing is known yet about who is here. The page keeps the ground it was
   * opened with: a signed-in person passes through to the world and should not
   * see an evening flash by.
   */
  readonly waiting?: boolean | undefined;
  readonly children: ReactNode;
}

interface SafeAreaStyle extends CSSProperties {
  "--safe-top": string;
  "--safe-right": string;
  "--safe-bottom": string;
  "--safe-left": string;
}

/** The page a person sees before their world: glass over an evening city. */
export function SignInStage({
  hostLabel,
  safeArea,
  titleId,
  waiting = false,
  children,
}: SignInStageProps) {
  const { resolved, t } = useLocalization();
  const city = CITIES[resolved];
  const style: SafeAreaStyle = {
    "--safe-top": `${safeArea.top}px`,
    "--safe-right": `${safeArea.right}px`,
    "--safe-bottom": `${safeArea.bottom}px`,
    "--safe-left": `${safeArea.left}px`,
  };

  useEffect(() => (waiting ? undefined : coverGround(SKY)), [waiting]);

  return (
    <div
      className="sign-in-stage"
      data-city={city.scene}
      data-waiting={waiting}
      style={style}
    >
      <a className="skip-link" href="#main-content">
        {t("chrome.skip")}
      </a>
      {waiting ? null : (
        <div className="sign-in-stage__scene" aria-hidden="true">
          <span />
          <span />
        </div>
      )}
      <div className="sign-in-stage__panel">
        {waiting ? null : <SignInCompany />}
        <header className="sign-in-stage__brand">
          <span className="sign-in-stage__maker">
            <AisWave />
            aiaiaiai
          </span>
          <a
            className="sign-in-stage__product"
            href="/"
            aria-label={t("chrome.home")}
          >
            <span>0x1</span>
          </a>
        </header>
        <main id="main-content">
          <section className="identity-panel" aria-labelledby={titleId}>
            {children}
          </section>
        </main>
      </div>
      {waiting ? null : (
        <div className="sign-in-stage__hologram" aria-hidden="true">
          <div>{city.name === undefined ? null : <span>{city.name}</span>}</div>
        </div>
      )}
      <footer className="sign-in-stage__footer">
        <span>
          0x1 · {t("identity.stage")} ·{" "}
          <span className="visually-hidden">{t("chrome.currentHost")}: </span>
          {translateFirst(t, hostLabel, HOST_LABEL_KEYS)}
        </span>
        <span>© 2026 aiaiaiai · aiaiaiai.org</span>
      </footer>
    </div>
  );
}

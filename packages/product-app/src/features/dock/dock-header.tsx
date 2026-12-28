// © 2026 aiaiaiai · aiaiaiai.org
// SPDX-License-Identifier: MPL-2.0

import { useLocalization } from "../../shell/localization";
import {
  SETTINGS_ROUTE,
  type ShellRoute,
  type ShellSection,
} from "../../shell/routes";
import { ShellLink } from "../../shell/shell-link";
import { DockWave } from "./dock-emblem";
import { DockIcon } from "./dock-icon";
import type { DockStatus } from "./dock-status";

import "./dock-header.css";

export interface DockHeaderProps {
  readonly status: DockStatus;
  /** How many notices the bell holds. */
  readonly notices: number;
  /** A next step is waiting in Settings. */
  readonly attention: boolean;
  readonly section: ShellSection;
  onNotices(): void;
  onNavigate(route: ShellRoute): void;
}

/** The Dock's own name, what it is connected to, and its two controls. */
export function DockHeader({
  status,
  notices,
  attention,
  section,
  onNotices,
  onNavigate,
}: DockHeaderProps) {
  const { t } = useLocalization();
  return (
    <header className="dock-header">
      <DockWave />
      <div className="dock-header__name">
        <h1>{t("sheet.title")}</h1>
        <p>
          <i className="dock-dot" data-tone={status.tone} aria-hidden="true" />
          {status.parts.map((part) => t(part)).join(" · ")}
        </p>
      </div>
      <button
        className="dock-round"
        type="button"
        aria-label={
          notices === 0
            ? t("notices.title")
            : t("notices.openSome").replace("{count}", String(notices))
        }
        onClick={onNotices}
      >
        <DockIcon name="bell" />
        {notices === 0 ? null : (
          <i className="dock-round__badge" aria-hidden="true">
            {notices > 9 ? "9+" : notices}
          </i>
        )}
      </button>
      <ShellLink
        className="dock-round"
        route={SETTINGS_ROUTE}
        section={section}
        label={
          attention
            ? `${t("header.settings")} — ${t("header.attention")}`
            : t("header.settings")
        }
        onNavigate={onNavigate}
      >
        <DockIcon name="settings" />
        {attention ? (
          <i
            className="attention-dot dock-round__attention"
            aria-hidden="true"
          />
        ) : null}
      </ShellLink>
    </header>
  );
}

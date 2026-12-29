// © 2026 aiaiaiai · aiaiaiai.org
// SPDX-License-Identifier: MPL-2.0

import { useLocalization } from "../../shell/localization";
import { DockIcon } from "./dock-icon";

import "./dock-notices.css";

export interface DockNotice {
  readonly id: string;
  readonly tone: "bad" | "note";
  readonly title: string;
  readonly detail?: string | undefined;
  readonly action?:
    { readonly label: string; readonly perform: () => void } | undefined;
  /** Absent while the notice stands for something still going on. */
  readonly dismiss?: (() => void) | undefined;
}

/** Everything the world has said and nobody has put away yet. */
export function DockNotices({
  notices,
}: {
  readonly notices: readonly DockNotice[];
}) {
  const { t } = useLocalization();
  if (notices.length === 0) {
    return <p className="dock-notices__empty">{t("notices.empty")}</p>;
  }
  return (
    <ul className="dock-notices">
      {notices.map((notice) => (
        <li key={notice.id} className="dock-card dock-notice">
          <i className="dock-dot" data-tone={notice.tone} aria-hidden="true" />
          <div>
            <strong>{notice.title}</strong>
            {notice.detail === undefined ? null : <p>{notice.detail}</p>}
            {notice.action === undefined ? null : (
              <button
                className="bond-profile__action"
                type="button"
                onClick={notice.action.perform}
              >
                {notice.action.label}
              </button>
            )}
          </div>
          {notice.dismiss === undefined ? null : (
            <button
              className="dock-notice__close"
              type="button"
              aria-label={t("notices.dismissNamed").replace(
                "{title}",
                notice.title,
              )}
              onClick={notice.dismiss}
            >
              <DockIcon name="close" />
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}

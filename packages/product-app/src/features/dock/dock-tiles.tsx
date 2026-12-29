// © 2026 aiaiaiai · aiaiaiai.org
// SPDX-License-Identifier: MPL-2.0

import { useId, type ReactNode } from "react";

import { useLocalization } from "../../shell/localization";
import { DockIcon, type DockIconName } from "./dock-icon";

import "./dock-tiles.css";

/** A card whose title is the way into the screen that holds all of it. */
function DockShelf({
  title,
  kind,
  onOpen,
  children,
}: {
  readonly title: string;
  readonly kind: "sessions" | "quick";
  onOpen(): void;
  readonly children: ReactNode;
}) {
  const id = useId();
  return (
    <section className="dock-card dock-shelf" aria-labelledby={id}>
      <h2 id={id}>
        <button className="dock-shelf__open" type="button" onClick={onOpen}>
          {title}
          <DockIcon name="chevron" />
        </button>
      </h2>
      <div className={`dock-shelf__tiles dock-shelf__tiles--${kind}`}>
        {children}
      </div>
    </section>
  );
}

export interface DockSession {
  readonly id: string;
  readonly icon: DockIconName;
  readonly label: string;
  readonly detail: string;
  /** This very session, the one being looked at. */
  readonly current: boolean;
  /** Attached to this Bond. What is not is shown quietly. */
  readonly connected: boolean;
}

/** Where this Bond is signed in from, and what is attached to it. */
export function DockSessions({
  sessions,
  loading,
  onOpen,
}: {
  readonly sessions: readonly DockSession[];
  readonly loading: boolean;
  onOpen(): void;
}) {
  const { t } = useLocalization();
  return (
    <DockShelf title={t("sessions.title")} kind="sessions" onOpen={onOpen}>
      {sessions.map((session) => (
        <button
          key={session.id}
          className="dock-session"
          type="button"
          data-service={session.icon}
          data-current={session.current}
          data-connected={session.connected}
          onClick={onOpen}
        >
          <DockIcon name={session.icon} />
          <span>
            <strong>{session.label}</strong>
            <small>{session.detail}</small>
          </span>
          {session.current ? (
            <i className="dock-session__check" aria-hidden="true">
              <DockIcon name="check" />
            </i>
          ) : null}
        </button>
      ))}
      {loading ? (
        <p className="dock-shelf__note" role="status">
          {t("sessions.none")}
        </p>
      ) : null}
    </DockShelf>
  );
}

export interface DockQuickAction {
  readonly id: string;
  readonly icon: DockIconName;
  readonly label: string;
  /** What it does in full, where the tile only has room for a word. */
  readonly name?: string | undefined;
  /** Standing out in gold: it is ready and worth pressing now. */
  readonly lit?: boolean | undefined;
  perform(): void;
}

export function DockQuickActions({
  actions,
  onOpen,
}: {
  readonly actions: readonly DockQuickAction[];
  onOpen(): void;
}) {
  const { t } = useLocalization();
  return (
    <DockShelf title={t("quick.title")} kind="quick" onOpen={onOpen}>
      {actions.map((action) => (
        <button
          key={action.id}
          className="dock-quick"
          type="button"
          data-lit={action.lit === true}
          {...(action.name === undefined ? {} : { "aria-label": action.name })}
          onClick={() => action.perform()}
        >
          <DockIcon name={action.icon} />
          <span>{action.label}</span>
        </button>
      ))}
    </DockShelf>
  );
}

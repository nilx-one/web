// © 2026 aiaiaiai · aiaiaiai.org
// SPDX-License-Identifier: MPL-2.0

import {
  DOCK_ACTION_KEYS,
  DOCK_ROLE_KEYS,
  translateFirst,
  useLocalization,
} from "../../shell/localization";
import {
  IDENTITY_ROUTE,
  type ShellRoute,
  type ShellSection,
} from "../../shell/routes";
import { ShellLink } from "../../shell/shell-link";
import type {
  DockIdentityViewState,
  DockPlace,
  DockSeat,
} from "../map/bond-dock-view-model";
import { SubscriptionIdentity } from "../subscription/subscription-status";
import { AvaiaPortrait, BondEmblem, DockBar } from "./dock-emblem";
import { DockIcon } from "./dock-icon";

import "./dock-identity-card.css";

/** How far one identity has come, as progression counted it. */
export interface DockLevel {
  readonly level: number;
  /** From this level to the next, 0 to 1. */
  readonly fill: number;
}

export interface DockIdentityCardProps {
  readonly place: DockPlace;
  /** Absent for an Avaia nobody has configured: it has earned nothing yet. */
  readonly level: DockLevel | undefined;
  /** What it is doing right now, when something knows. */
  readonly doing?: string | undefined;
  readonly section: ShellSection;
  onActivate(identity: DockIdentityViewState): void;
  /** Opens the Avaia's own screen; the Bond's is a route of its own. */
  onOpenAvaia(): void;
  onNavigate(route: ShellRoute): void;
}

/**
 * One of the two places on the Dock. The card is what its identity does in
 * the world: focus it or take the wheel. Its chevron opens who it is.
 */
export function DockIdentityCard({
  place: { driving, identity, configure },
  level,
  doing,
  section,
  onActivate,
  onOpenAvaia,
  onNavigate,
}: DockIdentityCardProps) {
  const { t } = useLocalization();
  const open = translateFirst(t, configure.label, DOCK_ACTION_KEYS);
  // An Avaia nobody has configured opens its setup from anywhere on the card,
  // so its chevron only points the way instead of being a second control.
  const opensItself = identity.intent === "configure";
  return (
    <div
      className="dock-card dock-identity"
      data-seat={identity.seat}
      data-driving={driving}
    >
      <button
        className={`bond-dock__bond bond-dock__bond--${identity.seat}${
          driving ? " bond-dock__bond--active" : ""
        }${driving || identity.actionable ? "" : " bond-dock__bond--unavailable"}`}
        type="button"
        disabled={!identity.actionable}
        onClick={() => onActivate(identity)}
        aria-label={translateFirst(t, identity.actionLabel, DOCK_ACTION_KEYS)}
      >
        <span className="dock-identity__figure">
          {identity.seat === "bond" ? <BondEmblem /> : <AvaiaPortrait />}
        </span>
        <span className="dock-identity__facts">
          <span className="dock-identity__kind">
            {identity.seat === "bond" ? "Bond" : "Avaia"}
          </span>
          <strong>
            <SubscriptionIdentity address={identity.address} badge />
          </strong>
          <small>
            <i
              className={`bond-dock__status-dot bond-dock__status-dot--${identity.tone}`}
              aria-hidden="true"
            />
            <span>
              {doing ?? translateFirst(t, identity.role, DOCK_ROLE_KEYS)}
            </span>
          </small>
          {level === undefined ? null : (
            <span className="dock-identity__level">
              {t("card.levelShort").replace("{level}", String(level.level))}
              <DockBar fill={level.fill} />
            </span>
          )}
        </span>
      </button>
      {opensItself ? (
        <span className="dock-identity__open" aria-hidden="true">
          <DockIcon name="chevron" />
        </span>
      ) : configure.seat === "bond" ? (
        <ShellLink
          className="dock-identity__open"
          route={IDENTITY_ROUTE}
          section={section}
          label={open}
          onNavigate={onNavigate}
        >
          <DockIcon name="chevron" />
        </ShellLink>
      ) : (
        <button
          className="dock-identity__open"
          type="button"
          aria-label={open}
          onClick={onOpenAvaia}
        >
          <DockIcon name="chevron" />
        </button>
      )}
    </div>
  );
}

/**
 * The seam between the two cards: an arrow from whoever drives this device's
 * camera to whoever watches. It shows a camera, not a relationship.
 */
export function DockLead({
  leader,
  label,
}: {
  readonly leader: DockSeat;
  readonly label: string;
}) {
  return (
    <span
      className="dock-lead"
      data-leader={leader}
      role="img"
      aria-label={label}
    >
      <DockIcon name="chevron" />
    </span>
  );
}

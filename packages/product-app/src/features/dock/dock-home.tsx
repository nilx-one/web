// © 2026 aiaiaiai · aiaiaiai.org
// SPDX-License-Identifier: MPL-2.0

import type { ShellRoute, ShellSection } from "../../shell/routes";
import type {
  BondDockViewState,
  DockIdentityViewState,
  DockSeat,
} from "../map/bond-dock-view-model";
import {
  DockIdentityCard,
  DockLead,
  type DockLevel,
} from "./dock-identity-card";
import type { DockDetail } from "./dock-screens";
import { DockStateCard, type DockStateCardProps } from "./dock-state-card";
import {
  DockQuickActions,
  DockSessions,
  type DockQuickAction,
  type DockSession,
} from "./dock-tiles";

export interface DockHomeProps extends Omit<DockStateCardProps, "driving"> {
  readonly dock: BondDockViewState;
  readonly levels: Readonly<Record<DockSeat, DockLevel | undefined>>;
  /** Who drives and who watches, said in full. */
  readonly follows: string;
  /** What the Avaia is doing right now, when something knows. */
  readonly doing: string | undefined;
  readonly sessions: readonly DockSession[];
  readonly sessionsLoading: boolean;
  readonly actions: readonly DockQuickAction[];
  readonly section: ShellSection;
  onActivate(identity: DockIdentityViewState): void;
  onOpen(detail: DockDetail): void;
  onNavigate(route: ShellRoute): void;
}

/** What the Dock opens on: the pair, how the Avaia is, and what is at hand. */
export function DockHome({
  dock,
  levels,
  follows,
  doing,
  life,
  cell,
  sessions,
  sessionsLoading,
  actions,
  section,
  onActivate,
  onOpen,
  onNavigate,
}: DockHomeProps) {
  const card = (place: BondDockViewState["places"][number]) => (
    <DockIdentityCard
      place={place}
      level={levels[place.identity.seat]}
      {...(place.identity.seat === "avaia" ? { doing } : {})}
      section={section}
      onActivate={onActivate}
      onOpenAvaia={() => onOpen("avaia")}
      onNavigate={onNavigate}
    />
  );
  return (
    <div className="dock-home">
      <div className="dock-pair">
        {card(dock.places[0])}
        <DockLead leader={dock.wheel} label={follows} />
        {card(dock.places[1])}
      </div>
      <DockStateCard life={life} cell={cell} driving={dock.wheel === "avaia"} />
      <DockSessions
        sessions={sessions}
        loading={sessionsLoading}
        onOpen={() => onOpen("providers")}
      />
      <DockQuickActions actions={actions} onOpen={() => onOpen("actions")} />
    </div>
  );
}

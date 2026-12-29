// © 2026 aiaiaiai · aiaiaiai.org
// SPDX-License-Identifier: MPL-2.0

import type { CSSProperties } from "react";

import { useLocalization, type TranslationKey } from "../../shell/localization";
import { WeightedBlock } from "../../shell/weighted-block";
import { DockIcon, type DockIconName } from "./dock-icon";

import "./dock-glass.css";
import "./dock-nav.css";

export type DockTab = "dock" | "map" | "world" | "actions" | "business";

const TABS: Readonly<
  Record<
    DockTab,
    { readonly icon: DockIconName; readonly label: TranslationKey }
  >
> = {
  dock: { icon: "dock", label: "nav.dock" },
  map: { icon: "map", label: "nav.map" },
  world: { icon: "world", label: "nav.world" },
  actions: { icon: "actions", label: "nav.actions" },
  business: { icon: "layers", label: "nav.business" },
};

export interface DockNavProps {
  readonly tabs: readonly DockTab[];
  readonly active: DockTab;
  /** The active tab shows its own root, not a screen opened from it. */
  readonly atRoot: boolean;
  onSelect(tab: DockTab): void;
}

/**
 * The pill the whole Dock stands on. It outlives every screen above it, so
 * from anywhere one tap leads back to the Dock or out to the map.
 */
export function DockNav({ tabs, active, atRoot, onSelect }: DockNavProps) {
  const { t } = useLocalization();
  return (
    <WeightedBlock
      as="nav"
      className="dock-nav"
      mass={1.4}
      aria-label={t("nav.label")}
      style={
        {
          "--dock-nav-count": tabs.length,
          "--dock-nav-index": Math.max(0, tabs.indexOf(active)),
        } as CSSProperties
      }
    >
      <span className="dock-smoke" aria-hidden="true" />
      <span className="dock-nav__thumb" aria-hidden="true" />
      {tabs.map((tab) => (
        <button
          key={tab}
          className="dock-nav__tab"
          type="button"
          {...(tab === active
            ? { "aria-current": atRoot ? ("page" as const) : true }
            : {})}
          onClick={() => onSelect(tab)}
        >
          <DockIcon name={TABS[tab].icon} />
          <span>{t(TABS[tab].label)}</span>
        </button>
      ))}
    </WeightedBlock>
  );
}

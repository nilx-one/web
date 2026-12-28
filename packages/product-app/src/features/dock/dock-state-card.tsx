// © 2026 aiaiaiai · aiaiaiai.org
// SPDX-License-Identifier: MPL-2.0

import { useId, type CSSProperties } from "react";

import { useLocalization } from "../../shell/localization";
import type { AvaiaLifeSignal } from "../map/use-avaia-walk";
import { WorldTile } from "./dock-emblem";
import { DockIcon, type DockIconName } from "./dock-icon";

import "./dock-state-card.css";

type Life = Pick<AvaiaLifeSignal, "intent" | "energy" | "hunger">;

const INTENTS: Readonly<
  Record<
    Life["intent"],
    {
      readonly icon: DockIconName;
      readonly label: "state.explore" | "state.return_home" | "state.recover";
    }
  >
> = {
  explore: { icon: "explore", label: "state.explore" },
  return_home: { icon: "dock", label: "state.return_home" },
  recover: { icon: "rest", label: "state.recover" },
};

/** Core counts needs from 0 to 10 000; a person reads them as percent. */
function percent(need: number | undefined): number | undefined {
  return need === undefined
    ? undefined
    : Math.round(Math.min(10_000, Math.max(0, need)) / 100);
}

/** Ends and middle are enough to tell one cell from its neighbours. */
export function shortCell(id: string): string {
  return id.length <= 9 ? id : `${id.slice(0, 5)}…${id.slice(-3)}`;
}

/** An arc open at the bottom, where its value stands. */
function Gauge({
  tint,
  icon,
  label,
  value,
  fill,
}: {
  readonly tint: "gold" | "cyan" | "violet";
  readonly icon: DockIconName;
  readonly label: string;
  readonly value: string;
  /** 0 to 1; absent when there is nothing to measure. */
  readonly fill: number | undefined;
}) {
  const id = useId();
  const arc = "M10.2 73A46 46 0 1 1 89.8 73";
  return (
    <div className="dock-gauge" data-tint={tint}>
      <svg viewBox="0 0 100 76" aria-hidden="true">
        <path className="dock-gauge__track" d={arc} pathLength="100" />
        {fill === undefined ? null : (
          <path
            className="dock-gauge__fill"
            d={arc}
            pathLength="100"
            style={{ "--fill": fill } as CSSProperties}
          />
        )}
      </svg>
      <DockIcon name={icon} />
      <span className="dock-gauge__label" id={id}>
        {label}
      </span>
      {fill === undefined ? (
        <strong>{value}</strong>
      ) : (
        <strong
          role="meter"
          aria-labelledby={id}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(fill * 100)}
          aria-valuetext={value}
        >
          {value}
        </strong>
      )}
    </div>
  );
}

export interface DockStateCardProps {
  /** What Core last said; absent until the Avaia has been at the wheel. */
  readonly life: Life | undefined;
  /** The map cell the Avaia stands in, when the world has one there. */
  readonly cell: string | undefined;
  /** It is at the wheel, so a missing reading is one still on its way. */
  readonly driving: boolean;
}

/** How the Avaia is. Every number here is Core's; nothing is filled in. */
export function DockStateCard({ life, cell, driving }: DockStateCardProps) {
  const { t } = useLocalization();
  const title = useId();
  const hunger = percent(life?.hunger);
  const energy = percent(life?.energy);
  const now = life === undefined ? undefined : INTENTS[life.intent];
  return (
    <section className="dock-card dock-state" aria-labelledby={title}>
      <div className="dock-card__head">
        <h2 id={title}>{t("state.title")}</h2>
        {cell === undefined ? null : (
          <span
            className="dock-chip"
            title={t("state.cell").replace("{cell}", cell)}
          >
            <DockIcon name="pin" />
            {shortCell(cell)} · h3
          </span>
        )}
      </div>
      <div className="dock-state__body">
        <Gauge
          tint="gold"
          icon="hunger"
          label={t("state.hunger")}
          value={hunger === undefined ? "—" : `${hunger}%`}
          fill={hunger === undefined ? undefined : hunger / 100}
        />
        <Gauge
          tint="cyan"
          icon="energy"
          label={t("state.energy")}
          value={energy === undefined ? "—" : `${energy}%`}
          fill={energy === undefined ? undefined : energy / 100}
        />
        <Gauge
          tint="violet"
          icon={now?.icon ?? "explore"}
          label={t("state.now")}
          value={now === undefined ? "—" : t(now.label)}
          fill={undefined}
        />
        <WorldTile />
      </div>
      {life === undefined ? (
        <p className="dock-state__note">
          {t(driving ? "state.reading" : "state.noReading")}
        </p>
      ) : null}
    </section>
  );
}

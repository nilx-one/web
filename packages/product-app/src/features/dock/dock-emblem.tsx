// © 2026 aiaiaiai · aiaiaiai.org
// SPDX-License-Identifier: MPL-2.0

import { useId, type CSSProperties, type ReactNode } from "react";

import "./dock-emblem.css";

/** The gold sound wave: 0x1's mark at the head of the Dock. */
export function DockWave() {
  return (
    <svg className="dock-wave" viewBox="0 0 52 48" aria-hidden="true">
      <path d="M1.5 25h6M44.5 25h6M12.5 22.5v5M39.5 22.5v5M17 15.5v19M35 15.5v19M26 2v44" />
      <path d="M12.5 25h27" className="dock-wave__line" />
    </svg>
  );
}

/** A Bond: a ring of light standing over its place in the world. */
export function BondEmblem() {
  const id = useId();
  return (
    <svg className="bond-emblem" viewBox="0 0 100 104" aria-hidden="true">
      <defs>
        <linearGradient id={`${id}ring`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#8fe9ff" />
          <stop offset="0.45" stopColor="#e9fbff" />
          <stop offset="0.8" stopColor="#ffffff" />
          <stop offset="1" stopColor="#ffe3bd" />
        </linearGradient>
        <radialGradient id={`${id}halo`}>
          <stop offset="0.6" stopColor="#1f9fff" stopOpacity="0" />
          <stop offset="0.79" stopColor="#23b2ff" stopOpacity="0.62" />
          <stop offset="0.87" stopColor="#2a8bff" stopOpacity="0.3" />
          <stop offset="1" stopColor="#1f6fff" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={`${id}light`}>
          <stop offset="0" stopColor="#ffc98a" stopOpacity="0.85" />
          <stop offset="0.45" stopColor="#ff9d45" stopOpacity="0.34" />
          <stop offset="1" stopColor="#ff8a2b" stopOpacity="0" />
        </radialGradient>
      </defs>
      <ellipse cx="50" cy="90" rx="46" ry="13" fill={`url(#${id}light)`} />
      <ellipse
        className="bond-emblem__plate"
        cx="50"
        cy="91"
        rx="43"
        ry="6.4"
      />
      <ellipse className="bond-emblem__rim" cx="50" cy="91" rx="29" ry="4.2" />
      <circle cx="50" cy="46" r="49" fill={`url(#${id}halo)`} />
      <circle
        className="bond-emblem__ring"
        cx="50"
        cy="46"
        r="38"
        stroke={`url(#${id}ring)`}
        pathLength="100"
      />
    </svg>
  );
}

/** The Avaia's portrait. Decoration beside its address, never its name. */
export function AvaiaPortrait() {
  return <span className="avaia-portrait" aria-hidden="true" />;
}

/** How far along something is, 0 to 1. The words beside it say how far. */
export function DockBar({ fill }: { readonly fill: number }) {
  return (
    <i
      className="dock-bar"
      aria-hidden="true"
      style={{ "--fill": Math.min(1, Math.max(0, fill)) } as CSSProperties}
    />
  );
}

/** Whose screen this is: the figure from its card, and what is said first. */
export function DockHero({
  seat,
  children,
}: {
  readonly seat: "bond" | "avaia";
  readonly children: ReactNode;
}) {
  return (
    <div className="dock-hero" data-seat={seat}>
      <span className="dock-hero__figure">
        {seat === "bond" ? <BondEmblem /> : <AvaiaPortrait />}
      </span>
      <div className="dock-hero__facts">{children}</div>
    </div>
  );
}

/**
 * A piece of the world on a sheet of light. It is a picture of what a world
 * tile is, not a view of the one the Avaia stands on.
 */
export function WorldTile() {
  return <span className="world-tile" aria-hidden="true" />;
}

// © 2026 aiaiaiai · aiaiaiai.org
// SPDX-License-Identifier: MPL-2.0

import type { ReactNode } from "react";

import "./dock-icon.css";

/** A gear with eight teeth, drawn once rather than kept as a long literal. */
function gearOutline(): string {
  const at = (degrees: number, radius: number) => {
    const angle = (degrees * Math.PI) / 180;
    return `${(12 + radius * Math.sin(angle)).toFixed(2)} ${(12 - radius * Math.cos(angle)).toFixed(2)}`;
  };
  const points = Array.from({ length: 8 }, (_, tooth) => tooth * 45).flatMap(
    (turn) => [
      at(turn - 13, 6.7),
      at(turn - 8, 8.9),
      at(turn + 8, 8.9),
      at(turn + 13, 6.7),
    ],
  );
  return `M${points.join("L")}Z`;
}

/** Every line drawing the Dock uses, on one 24 by 24 grid. */
const SHAPES = {
  dock: <path d="M4 11.4 12 4.6l8 6.8M6 9.9v9.5h4.2v-4.6h3.6v4.6H18V9.9" />,
  map: (
    <>
      <path d="M12 20.6s6.4-5.7 6.4-10.9a6.4 6.4 0 1 0-12.8 0c0 5.2 6.4 10.9 6.4 10.9z" />
      <circle cx="12" cy="9.7" r="2" />
    </>
  ),
  world: (
    <>
      <rect x="4.4" y="4.4" width="6.2" height="6.2" rx="1.5" />
      <rect x="13.4" y="4.4" width="6.2" height="6.2" rx="1.5" />
      <rect x="4.4" y="13.4" width="6.2" height="6.2" rx="1.5" />
      <rect x="13.4" y="13.4" width="6.2" height="6.2" rx="1.5" />
    </>
  ),
  actions: (
    <>
      <path d="M12 5.2c.8 4.5 2.4 6.1 6.9 6.9-4.5.8-6.1 2.4-6.9 6.9-.8-4.5-2.4-6.1-6.9-6.9 4.5-.8 6.1-2.4 6.9-6.9z" />
      <path d="M5.4 4.2v3M3.9 5.7h3M18.6 4.2v3M17.1 5.7h3" />
    </>
  ),
  layers: (
    <path d="M12 4 20 8.2l-8 4.2-8-4.2zM4 12.2l8 4.2 8-4.2M4 15.9l8 4.1 8-4.1" />
  ),
  bell: (
    <>
      <path d="M5.6 16.6c1.3-1.3 1.8-2.6 1.8-5.4a4.6 4.6 0 0 1 9.2 0c0 2.8.5 4.1 1.8 5.4zM12 6.6V4.4" />
      <path d="M10.2 19.2a2 2 0 0 0 3.6 0" />
    </>
  ),
  settings: (
    <>
      <path d={gearOutline()} />
      <circle cx="12" cy="12" r="2.7" />
    </>
  ),
  chevron: <path d="m9.4 5.6 6.4 6.4-6.4 6.4" />,
  back: <path d="M14.8 5.4 8.2 12l6.6 6.6" />,
  check: <path d="m5.6 12.6 4.3 4.3 8.6-9.6" />,
  pin: (
    <>
      <path d="M12 20.6s6.4-5.7 6.4-10.9a6.4 6.4 0 1 0-12.8 0c0 5.2 6.4 10.9 6.4 10.9z" />
      <circle cx="12" cy="9.7" r="2" />
    </>
  ),
  energy: <path d="M13.2 3.6 6 13.3h5.1l-.6 7.1L18 10.6h-5.3z" />,
  hunger: (
    <path d="M6.6 4v4.7a2.6 2.6 0 0 0 5.2 0V4M9.2 4v16M16.9 20v-6.4c-2-.2-2.7-1.8-2.7-4.2 0-3 1-5.1 2.7-5.6z" />
  ),
  explore: (
    <>
      <circle cx="12" cy="12" r="8" />
      <path d="m15.4 8.6-2 4.8-4.8 2 2-4.8z" />
    </>
  ),
  rest: <path d="M19 14.4A7.7 7.7 0 1 1 9.6 5a6.3 6.3 0 0 0 9.4 9.4z" />,
  heart: (
    <path d="M12 19.4S4.6 15 4.6 9.7A3.9 3.9 0 0 1 12 8a3.9 3.9 0 0 1 7.4 1.7c0 5.3-7.4 9.7-7.4 9.7z" />
  ),
  inventory: (
    <>
      <path d="M6 8.6h12l1.2 9a2 2 0 0 1-2 2.2H6.8a2 2 0 0 1-2-2.2z" />
      <path d="M9.2 8.4V7a2.8 2.8 0 0 1 5.6 0v1.4M9.4 12.4c.6-.6 1.2-.6 1.8 0M12.8 12.4c.6-.6 1.2-.6 1.8 0" />
    </>
  ),
  market: (
    <>
      <path d="M6 8.6h12l1.2 9a2 2 0 0 1-2 2.2H6.8a2 2 0 0 1-2-2.2z" />
      <path d="M9.2 11V7a2.8 2.8 0 0 1 5.6 0v4" />
    </>
  ),
  xping: (
    <>
      <circle cx="12" cy="12" r="8.6" />
      <path d="M12 6.4v11.2M8.9 9.6v4.8M15.1 9.6v4.8M5.8 12h.9M17.3 12h.9" />
    </>
  ),
  telegram: (
    <path d="M20.4 4.8 3.8 11.3l5 1.9 1.6 5.2 2.8-3.2 4.2 3.3zM8.8 13.2l8-5.4" />
  ),
  browser: (
    <>
      <rect x="5.2" y="5.4" width="13.6" height="9.6" rx="1.4" />
      <path d="M3.2 18.4h17.6" />
    </>
  ),
  discord: (
    <>
      <path d="M8.2 6.6c2.5-.7 5.1-.7 7.6 0 2.4 3 3.6 6.3 3.4 10-1.3 1-2.7 1.7-4.1 2l-1-1.8c-1.4.3-2.8.3-4.2 0l-1 1.8c-1.4-.3-2.8-1-4.1-2-.2-3.7 1-7 3.4-10z" />
      <circle cx="9.6" cy="12.4" r=".9" />
      <circle cx="14.4" cy="12.4" r=".9" />
    </>
  ),
  github: (
    <>
      <circle cx="7.4" cy="6" r="1.9" />
      <circle cx="7.4" cy="18" r="1.9" />
      <circle cx="16.6" cy="8.4" r="1.9" />
      <path d="M7.4 7.9v8.2M16.6 10.3c0 3.6-4.7 3.2-7.6 5.4" />
    </>
  ),
  device: (
    <>
      <rect x="6.8" y="3.6" width="10.4" height="16.8" rx="2" />
      <path d="M10.8 17.6h2.4" />
    </>
  ),
  general: (
    <>
      <path d="M4.4 8.4h8M17.4 8.4h2.2M4.4 15.6h2.2M11.6 15.6h8" />
      <circle cx="14.9" cy="8.4" r="2.4" />
      <circle cx="9.1" cy="15.6" r="2.4" />
    </>
  ),
  graphics: (
    <>
      <rect x="4" y="5" width="16" height="11" rx="1.8" />
      <path d="M12 16v3.4M8.6 19.6h6.8" />
    </>
  ),
  sound: (
    <path d="M4.6 9.8v4.4H8l4.6 3.8V6L8 9.8zM15.6 9a4.2 4.2 0 0 1 0 6M18 6.6a7.6 7.6 0 0 1 0 10.8" />
  ),
  model: (
    <>
      <rect x="6.8" y="6.8" width="10.4" height="10.4" rx="1.8" />
      <rect x="10" y="10" width="4" height="4" rx=".8" />
      <path d="M9.6 4v2.8M14.4 4v2.8M9.6 17.2V20M14.4 17.2V20M4 9.6h2.8M4 14.4h2.8M17.2 9.6H20M17.2 14.4H20" />
    </>
  ),
  finds: (
    <path d="M7.4 5h9.2L20 9.6 12 19.2 4 9.6zM4 9.6h16M9.2 9.6l2.8 9.2 2.8-9.2L12 5z" />
  ),
  services: (
    <>
      <circle cx="17" cy="6" r="2.4" />
      <circle cx="7" cy="12" r="2.4" />
      <circle cx="17" cy="18" r="2.4" />
      <path d="m9.1 10.8 5.8-3.6M9.1 13.2l5.8 3.6" />
    </>
  ),
  security: (
    <>
      <path d="M12 3.8 18.8 6v5.5c0 4.2-2.7 7.3-6.8 8.8-4.1-1.5-6.8-4.6-6.8-8.8V6z" />
      <path d="M12 8.2v3.6M12 14.8v.1" />
    </>
  ),
  about: (
    <>
      <circle cx="12" cy="12" r="8.2" />
      <path d="M12 11v5M12 8v.1" />
    </>
  ),
  signOut: (
    <path d="M10.4 5H7a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h3.4M15 8.4l3.6 3.6-3.6 3.6M18.4 12h-9" />
  ),
  transfer: (
    <path d="M4.6 9h13M14.4 5.6 17.8 9l-3.4 3.4M19.4 15h-13M9.6 11.6 6.2 15l3.4 3.4" />
  ),
  wheel: (
    <>
      <circle cx="12" cy="12" r="8.2" />
      <circle cx="12" cy="12" r="2.2" />
      <path d="M4 11h5.9M14.1 11H20M12 14.2V20" />
    </>
  ),
  focus: (
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="M4.6 9V6.6a2 2 0 0 1 2-2H9M15 4.6h2.4a2 2 0 0 1 2 2V9M19.4 15v2.4a2 2 0 0 1-2 2H15M9 19.4H6.6a2 2 0 0 1-2-2V15" />
    </>
  ),
  locate: <path d="M20 4 4.4 10.6l6.7 2.3L13.4 20z" />,
  fog: (
    <path d="M6.4 11.4a5.4 5.4 0 0 1 10.6-1.3 3.4 3.4 0 0 1 .6 6.7H7.2a2.8 2.8 0 0 1-.8-5.4zM7 20h7M17 20h.6" />
  ),
  avatar: (
    <path d="M12 3.8 19.4 8v8L12 20.2 4.6 16V8zM12 12v8.2M4.6 8l7.4 4 7.4-4" />
  ),
  crown: (
    <path d="M5 18.4h14M5.4 15.4 4 7.6l4.6 3.2L12 5l3.4 5.8L20 7.6l-1.4 7.8z" />
  ),
  book: (
    <path d="M12 6.8C10.4 5.4 8 4.8 4.8 5v12.6c3.2-.2 5.6.4 7.2 1.8 1.6-1.4 4-2 7.2-1.8V5c-3.2-.2-5.6.4-7.2 1.8zM12 6.8v12.6" />
  ),
  eye: (
    <>
      <path d="M3.6 12S6.6 6.4 12 6.4 20.4 12 20.4 12 17.4 17.6 12 17.6 3.6 12 3.6 12z" />
      <circle cx="12" cy="12" r="2.4" />
    </>
  ),
  close: <path d="m6.6 6.6 10.8 10.8M17.4 6.6 6.6 17.4" />,
  remove: (
    <path d="M5 7.2h14M9.6 7V4.8h4.8V7M6.9 7.4l.8 11.8h8.6l.8-11.8M10.3 10.8v5M13.7 10.8v5" />
  ),
} as const satisfies Readonly<Record<string, ReactNode>>;

export type DockIconName = keyof typeof SHAPES;

/** One line drawing. It carries no name of its own: its control does. */
export function DockIcon({ name }: { readonly name: DockIconName }) {
  return (
    <svg className="dock-icon" viewBox="0 0 24 24" aria-hidden="true">
      {SHAPES[name]}
    </svg>
  );
}

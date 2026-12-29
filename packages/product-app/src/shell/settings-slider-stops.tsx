// © 2026 aiaiaiai · aiaiaiai.org
// SPDX-License-Identifier: MPL-2.0

import type { CSSProperties } from "react";

export function SettingsSliderStops({
  labels,
  current,
  colors,
  pending = 0,
}: {
  readonly labels: readonly string[];
  readonly current: number;
  readonly colors?: readonly string[];
  readonly pending?: number;
}) {
  return (
    <span
      className="interface-settings__slider-stops"
      aria-hidden="true"
      style={{ "--stops": labels.length } as CSSProperties}
    >
      {labels.map((label, index) => (
        <span
          key={index}
          data-current={index === current}
          data-pending={index < pending}
          style={{
            left: `${(index / Math.max(1, labels.length - 1)) * 100}%`,
            // The hue names the rarity; the white in it makes it readable on
            // the glass, with a bright world behind it too.
            color:
              colors?.[index] === undefined
                ? undefined
                : `color-mix(in srgb, ${colors[index]}, #fff 66%)`,
          }}
        >
          {label}
        </span>
      ))}
    </span>
  );
}

// © 2026 aiaiaiai · aiaiaiai.org
// SPDX-License-Identifier: MPL-2.0

import { render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { createBlockWeight } from "./block-weight";
import { GlassLayer, parseTint, readGlassPanel } from "./glass-layer";

describe("GlassLayer", () => {
  it("draws nothing and leaves the CSS glass where WebGPU is missing", () => {
    const subscribeFrame = vi.fn(() => () => undefined);
    const { container } = render(
      <div className="app-shell">
        <GlassLayer
          weight={createBlockWeight()}
          renderer={{ getCamera: vi.fn(), subscribeFrame }}
        />
      </div>,
    );

    const canvas = container.querySelector("canvas.glass-layer");
    expect(canvas).toHaveAttribute("aria-hidden", "true");
    expect(container.querySelector(".app-shell")).not.toHaveAttribute(
      "data-glass",
    );
    expect(subscribeFrame).not.toHaveBeenCalled();
  });
});

describe("the glass a block is drawn with", () => {
  it("reads the block's box, its own tint and which edge it stands on", () => {
    const shell = document.createElement("div");
    shell.className = "app-shell__bottom";
    const element = document.createElement("div");
    element.style.setProperty("--glass-tint", "rgb(255 190 118 / 0.55)");
    shell.append(element);
    document.body.append(shell);
    Object.defineProperties(element, {
      offsetWidth: { value: 200 },
      offsetHeight: { value: 176 },
    });
    element.getBoundingClientRect = () =>
      ({ left: 24, top: 500, width: 200, height: 176 }) as DOMRect;

    const panel = readGlassPanel(element, 1.15, 3)!;

    expect(panel.quad[0]).toEqual([24, 500]);
    expect(panel.quad[2]).toEqual([224, 676]);
    expect(panel.anchor).toBe("bottom");
    expect(panel.tint).toEqual([1, 190 / 255, 118 / 255]);
    expect(panel.swayX).toBe(3);
    expect(panel.mass).toBe(1.15);
    shell.remove();
  });

  it("skips a block the page has not laid out", () => {
    expect(readGlassPanel(document.createElement("div"), 1, 0)).toBeUndefined();
  });

  it("parses a CSS colour, and falls back to the warm key light", () => {
    expect(parseTint("rgba(55, 215, 229, 0.28)")).toEqual([
      55 / 255,
      215 / 255,
      229 / 255,
    ]);
    expect(parseTint("var(--unknown)")).toEqual([1, 0.72, 0.4]);
  });
});

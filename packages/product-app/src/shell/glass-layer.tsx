// © 2026 aiaiaiai · aiaiaiai.org
// SPDX-License-Identifier: MPL-2.0

import { useEffect, useRef } from "react";

import {
  boxQuad,
  composeBoxMatrix,
  createDockGlass,
  type DockGlass,
  type GlassPanel,
  type GlassScene,
  type Rgb,
} from "@nilx-one/graphics";
import type { MapRenderer } from "@nilx-one/map-contract";

import type { BlockWeight } from "./block-weight";
import { prefersReducedMotion } from "./motion";

const WARM: Rgb = [1, 0.72, 0.4];

/** `rgb(…)` or `rgba(…)` as 0–1 channels; anything else is the warm key light. */
export function parseTint(value: string): Rgb {
  const match = /rgba?\(([^)]*)\)/.exec(value);
  if (match === null) return WARM;
  const [red, green, blue] = match[1]!
    .split(/[\s,/]+/)
    .map((part) => Number.parseFloat(part) / 255);
  return [red, green, blue].every((channel) => Number.isFinite(channel))
    ? [red!, green!, blue!]
    : WARM;
}

/** Where the page drew a block this frame, and what its glass is made of. */
export function readGlassPanel(
  element: HTMLElement,
  mass: number,
  swayX: number,
): GlassPanel | undefined {
  const bounds = element.getBoundingClientRect();
  const width = element.offsetWidth;
  const height = element.offsetHeight;
  if (width === 0 || height === 0 || bounds.width === 0) return undefined;
  const style = getComputedStyle(element);
  const opacity = Number.parseFloat(style.opacity);
  return {
    quad: boxQuad(bounds, width, height, composeBoxMatrix(style)),
    width,
    height,
    radius: Number.parseFloat(style.borderTopLeftRadius) || 0,
    tint: parseTint(style.getPropertyValue("--glass-tint")),
    active: 0,
    opacity: Number.isFinite(opacity) ? opacity : 1,
    mass,
    anchor: element.closest(".app-shell__bottom") === null ? "top" : "bottom",
    tile: false,
    halo: 0.6,
    swayX,
  };
}

function readScene(
  weight: BlockWeight,
  renderer: Pick<MapRenderer, "getCamera">,
  time: number,
  dt: number,
): GlassScene {
  const panels: GlassPanel[] = [];
  for (const block of weight.blocks()) {
    const panel = readGlassPanel(block.element, block.mass, block.sway.x);
    if (panel !== undefined) panels.push(panel);
  }
  const camera = renderer.getCamera();
  return {
    panels,
    ribbons: [],
    bearing: camera.bearing,
    pitch: camera.pitch,
    // The Dock's glass is smoked by day as well as by night.
    dark: true,
    motion: !prefersReducedMotion(),
    time,
    dt,
  };
}

export interface GlassLayerProps {
  readonly weight: BlockWeight;
  readonly renderer: Pick<MapRenderer, "getCamera" | "subscribeFrame">;
}

/**
 * Draws every weighted block's glass on the GPU: the world refracted through
 * it, its rim, halo and weight. A spring network on the GPU deforms the glass
 * around each block's motion. Where WebGPU is missing, nothing is drawn and
 * the blocks keep their CSS glass.
 */
export function GlassLayer({ weight, renderer }: GlassLayerProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (canvas === null || globalThis.navigator?.gpu === undefined) return;
    const shell = canvas.closest<HTMLElement>(".app-shell");
    let glass: DockGlass | undefined;
    let frame: number | undefined;
    let last: number | undefined;
    let stopped = false;
    const stop = () => {
      stopped = true;
      if (frame !== undefined) window.cancelAnimationFrame(frame);
      frame = undefined;
      glass?.dispose();
      glass = undefined;
      if (shell !== null) delete shell.dataset.glass;
    };
    const tick = (now: number) => {
      frame = undefined;
      if (glass === undefined) return;
      const dt = last === undefined ? 1 / 60 : (now - last) / 1000;
      last = now;
      glass.draw(readScene(weight, renderer, now / 1000, dt));
      frame = window.requestAnimationFrame(tick);
    };
    createDockGlass(canvas, stop).then(
      (created) => {
        if (stopped) {
          created.dispose();
          return;
        }
        glass = created;
        if (shell !== null) shell.dataset.glass = "gpu";
        frame = window.requestAnimationFrame(tick);
      },
      () => {
        stopped = true;
      },
    );
    const unsubscribe = renderer.subscribeFrame?.((world) => {
      glass?.world(world, world.getBoundingClientRect());
    });
    return () => {
      unsubscribe?.();
      stop();
    };
  }, [renderer, weight]);

  return <canvas ref={canvasRef} className="glass-layer" aria-hidden="true" />;
}

// © 2026 aiaiaiai · aiaiaiai.org
// SPDX-License-Identifier: MPL-2.0

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

function read(relativePath: string): string {
  return readFileSync(resolve(process.cwd(), relativePath), "utf8");
}

function stylesheet(relativePath: string): string {
  // Comments explain the rules; they are never part of what a rule declares.
  return read(relativePath).replace(/\/\*[\s\S]*?\*\//g, "");
}

const shellCss = stylesheet("packages/product-app/src/shell/app-shell.css");
const shellSource = read("packages/product-app/src/shell/app-shell.tsx");
const toastCss = stylesheet("packages/ui/src/styles.css");
const worldView = read(
  "packages/product-app/src/features/map/authenticated-map-home-view.tsx",
);
const productApp = read("packages/product-app/src/index.tsx");
const dockCss = stylesheet(
  "packages/product-app/src/features/map/authenticated-map-settings.css",
);
const glassCss = stylesheet(
  "packages/product-app/src/features/dock/dock-glass.css",
);
const sheetCss = stylesheet(
  "packages/product-app/src/features/dock/dock-sheet.css",
);

function rule(css: string, selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = css.match(
    new RegExp(`(?:^|})\\s*${escaped}\\s*\\{([\\s\\S]*?)\\}`),
  );

  expect(match, `${selector} rule is required`).not.toBeNull();
  return match?.[1] ?? "";
}

function layerDepth(selector: string): number {
  const declaration = rule(shellCss, selector).match(/z-index:\s*(\d+)/);

  expect(declaration, `${selector} must declare its layer`).not.toBeNull();
  return Number(declaration?.[1]);
}

describe("shell layout contract", () => {
  it("keeps the Dock's lower edge attached to the bottom safe area", () => {
    const bottom = rule(shellCss, ".app-shell__bottom");

    expect(rule(shellCss, ".app-shell")).toMatch(
      /--shell-bottom:\s*calc\([^;]*--shell-inset[^;]*--safe-bottom/,
    );
    expect(bottom).toMatch(/bottom:\s*var\(--shell-bottom\)/);
    expect(bottom).toMatch(/max-height:\s*calc\([\s\S]*--shell-bottom/);
    expect(bottom).not.toMatch(/max-height:\s*calc\([\s\S]*--shell-inset/);
    expect(bottom).not.toMatch(/(^|\n)\s*top:/);
    expect(bottom).toMatch(/position:\s*absolute/);
  });

  it("grows the Dock upward instead of pushing it down", () => {
    const bottom = rule(shellCss, ".app-shell__bottom");
    const dock = rule(shellCss, ".app-shell__dock");

    expect(bottom).toContain("flex-direction: column-reverse");
    expect(bottom).toMatch(/max-height:\s*calc/);
    expect(dock).toContain("min-height: 0");
  });

  it("keeps a notice's height of world above the Dock where it spans the viewport", () => {
    expect(rule(shellCss, ".app-shell")).toMatch(/--shell-headroom:\s*4rem/);
    expect(rule(shellCss, ".app-shell__bottom")).toMatch(
      /max-height:\s*calc\([\s\S]*--shell-headroom/,
    );
    expect(rule(shellCss, '.app-shell[data-presentation="wide"]')).toMatch(
      /--shell-headroom:\s*0px/,
    );
  });

  it("stands the navigation under the Dock, never inside it", () => {
    const bottom = shellSource.slice(
      shellSource.indexOf('className="app-shell__bottom"'),
      shellSource.indexOf('className="app-shell__overlay"'),
    );

    expect(bottom).toContain('className="app-shell__nav"');
    expect(bottom).toContain('className="app-shell__dock"');
    // The column is reversed, so what comes first stands lowest.
    expect(bottom.indexOf('className="app-shell__nav"')).toBeLessThan(
      bottom.indexOf('className="app-shell__dock"'),
    );
    expect(rule(shellCss, ".app-shell__nav")).toContain("flex: none");
  });

  it("anchors the toast stack top right, clear of the safe area", () => {
    const toasts = rule(shellCss, ".app-shell__toasts");

    expect(toasts).toMatch(/top:\s*calc\([\s\S]*--shell-top/);
    expect(toasts).toMatch(/max-height:\s*max\([\s\S]*--shell-bottom/);
    expect(toasts).not.toMatch(/max-height:\s*max\([\s\S]*--shell-inset/);
    expect(toasts).toMatch(/right:\s*calc\([^;]*--safe-right/);
    expect(toasts).toContain("align-items: flex-end");
    expect(toasts).not.toMatch(/(^|\n)\s*bottom:/);
  });

  it("puts no bar across the top of the world", () => {
    expect(shellCss).not.toContain("app-shell__header");
    expect(shellCss).not.toContain("--shell-header-block");
    expect(shellSource).not.toContain("<header");
    expect(shellSource).not.toContain("header:");
  });

  it("keeps a top inset, and leaves the Dock's surface painted", () => {
    const shell = rule(shellCss, ".app-shell");
    const dock = rule(
      stylesheet(
        "packages/product-app/src/features/map/authenticated-map-home-view.css",
      ),
      ".bond-dock",
    );

    expect(shell).toMatch(/--shell-top:\s*calc\(/);
    expect(shell).toContain("--shell-inset");
    expect(dock).toMatch(/background:\s*var\(--map-glass\)/);
    expect(dock).not.toMatch(/background:\s*transparent/);

    // In the sheet the surface is the sheet's own smoke, one layer under the
    // text, which stays whoever draws the glass above the world.
    const smoke = rule(glassCss, ".dock-smoke");
    expect(smoke).toMatch(/background:\s*radial-gradient\(/);
    expect(smoke).toContain("var(--dock-smoke-deep)");
    expect(smoke).toMatch(/z-index:\s*-1/);
    expect(sheetCss).not.toContain(".dock-smoke");

    const detailHeader = rule(dockCss, ".bond-dock__detail-header");
    expect(detailHeader).toMatch(/background:\s*transparent/);
    expect(detailHeader).not.toMatch(/position:\s*(sticky|fixed)/);
    expect(detailHeader).not.toMatch(/--dock-pad-top/);
    expect(detailHeader).not.toMatch(/--map-glass/);

    const homeCss = stylesheet(
      "packages/product-app/src/features/map/authenticated-map-home-view.css",
    );
    expect(dock).not.toMatch(/overflow-y:\s*auto/);
    expect(dock).toMatch(/overflow:\s*hidden/);
    const scroll = rule(homeCss, ".bond-dock__scroll");
    expect(scroll).toMatch(/overflow-y:\s*auto/);
    expect(scroll).toMatch(/min-height:\s*0/);
  });

  it("uses the measured bottom layer as the toast ceiling", () => {
    const toasts = rule(shellCss, ".app-shell__toasts");

    expect(shellSource).toContain('"--shell-bottom-height"');
    expect(toasts).toContain("--shell-dock-clearance");
    expect(toasts).not.toContain("--shell-dock-height");
    // The measured height, the reserve until it is measured, and nothing at
    // all where the Dock stands to one side of the notices.
    expect(rule(shellCss, ".app-shell")).toMatch(
      /--shell-dock-clearance:\s*var\(--shell-bottom-height,\s*var\(--shell-dock-reserve\)\)/,
    );
    expect(rule(shellCss, '.app-shell[data-presentation="wide"]')).toMatch(
      /--shell-dock-clearance:\s*0px/,
    );
  });

  it("bounds the toast stack before it can reach the Dock", () => {
    const toasts = rule(shellCss, ".app-shell__toasts");

    expect(toasts).toMatch(/max-height:\s*max\(/);
    expect(toasts).toContain("overflow-y: auto");
  });

  it("passes map touches between notices but lets every notice be tapped", () => {
    expect(rule(shellCss, ".app-shell__toasts")).toContain(
      "pointer-events: none",
    );
    expect(rule(shellCss, ".app-shell__toasts > *")).toContain(
      "pointer-events: auto",
    );
  });

  it("anchors a shell-less toast region to the top as well", () => {
    const region = rule(toastCss, ".toast-region");

    expect(region).toMatch(/top:\s*calc/);
    expect(region).not.toMatch(/(^|\n)\s*bottom:/);
    expect(region).toContain("justify-content: flex-end");
  });

  it("lets the map watermark rise above the Dock without lifting the world", () => {
    const world = rule(shellCss, ".app-shell__world");
    const watermark = ".authenticated-map-home .maplibregl-ctrl-bottom-left";

    expect(world).not.toMatch(/z-index:/);
    expect(rule(shellCss, watermark)).toContain("pointer-events: none");
    expect(layerDepth(watermark)).toBeGreaterThan(
      layerDepth(".app-shell__bottom"),
    );
  });

  it("keeps the map's credits readable above a Dock that spans the viewport", () => {
    const credits = rule(
      shellCss,
      `.authenticated-map-home:not([data-presentation="wide"])
  .maplibregl-ctrl-bottom-right`,
    );

    expect(credits).toMatch(
      /bottom:\s*calc\(var\(--shell-bottom\) \+ var\(--shell-dock-clearance\)\)/,
    );
  });

  it("stacks Dock, watermark, toasts and overlays in that order", () => {
    const watermark = ".authenticated-map-home .maplibregl-ctrl-bottom-left";

    expect(layerDepth(watermark)).toBeGreaterThan(
      layerDepth(".app-shell__bottom"),
    );
    expect(layerDepth(".app-shell__toasts")).toBeGreaterThan(
      layerDepth(watermark),
    );
    expect(layerDepth(".app-shell__overlay")).toBeGreaterThan(
      layerDepth(".app-shell__toasts"),
    );
  });

  it("marks reduced motion with a persistent yellow viewport ring", () => {
    const worldCss = stylesheet(
      "packages/product-app/src/features/map/authenticated-map-home-view.css",
    );
    const media = "@media (prefers-reduced-motion: reduce) {";
    const [unconditional, reduced] = worldCss.split(media);

    expect(reduced).toBeDefined();
    expect(unconditional).not.toContain(".app-shell__frame::after");

    const ring = reduced?.match(
      /\.authenticated-map-home \.app-shell__frame::after\s*\{([^}]*)\}/,
    )?.[1];
    expect(ring).toContain('content: ""');
    expect(ring).toContain("position: absolute");
    expect(ring).toContain("inset: 0");
    expect(ring).toContain("box-shadow: inset 0 0 0 3px #facc15");
    expect(ring).toContain("pointer-events: none");

    // The readiness indicator may fade, but the independent yellow rim does not.
    const readiness = reduced?.match(
      /\.authenticated-map-home__readiness\s*\{([^}]*)\}/,
    )?.[1];
    expect(readiness).toContain("inset: 3px");
    expect(readiness).toContain("transition: none");
    expect(ring).not.toContain("data-readiness-shown");
    expect(rule(shellCss, ".app-shell__frame")).toContain(
      "pointer-events: none",
    );
  });

  it("leaves no authenticated success hero on the world surface", () => {
    expect(worldView).not.toContain("You’re in.");
    expect(worldView).not.toContain("Authenticated as");
  });

  it("keeps the Dock's edit action a touch target on a phone", () => {
    const target = (selector: string): number => {
      const block = dockCss.slice(dockCss.indexOf(selector));
      const declaration = block.match(/min-height:\s*([\d.]+)rem/);

      expect(declaration, `${selector} must declare its height`).not.toBeNull();
      return Number(declaration?.[1]);
    };

    expect(target(".bond-dock__edit,")).toBeGreaterThanOrEqual(2.5);
    expect(
      target('[data-presentation="compact"] .bond-dock__edit'),
    ).toBeGreaterThanOrEqual(2.5);
  });

  it("never gives the Bond surface ownership of application settings", () => {
    expect(worldView).not.toContain("bond-dock__settings");

    const dockMarkup = worldView.slice(
      worldView.indexOf('className="bond-dock"'),
      worldView.indexOf("overlay={"),
    );
    expect(dockMarkup).not.toContain("SETTINGS_ROUTE");
  });

  it("keeps the canonical routes and refuses the map a peer tab", () => {
    expect(productApp).toContain("path: IDENTITY_ROUTE");
    expect(productApp).toContain("path: SETTINGS_ROUTE");
    expect(productApp).not.toMatch(/<Link\s/);
    expect(productApp).not.toContain('aria-label="0x1 sections"');
  });
});

// © 2026 aiaiaiai · aiaiaiai.org
// SPDX-License-Identifier: MPL-2.0
/* global window, console */

import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { chromium } from "playwright";
import { createServer } from "vite";

// The footprint reference scene, on a virtual clock: Bond and Avaia walk the
// opposite pavements and into a square, the camera moves, they stop, motion
// is reduced and the host is hidden. Screenshots of each beat are kept beside
// the fog checks for review.

const out = "test-results/footprints";
await mkdir(out, { recursive: true });
const server = await createServer({
  optimizeDeps: { exclude: ["maplibre-gl"] },
  server: { host: "127.0.0.1", port: 4179, strictPort: true },
});
await server.listen();
let browser;
try {
  browser = await chromium.launch({
    args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
  });
  const open = async (query = "") => {
    const page = await browser.newPage({
      viewport: { width: 900, height: 900 },
    });
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(message.text());
    });
    await page.goto(
      `http://127.0.0.1:4179/packages/map-maplibre/tests/footprints.html${query}`,
    );
    await page.waitForFunction(
      () => window.footprintScene !== undefined,
      null,
      { timeout: 60_000 },
    );
    await page.evaluate(() => window.footprintScene.ready);
    return { page, errors };
  };
  const scene = (page, script, arg) =>
    page.evaluate(
      ([source, value]) =>
        new Function("scene", "arg", `return (${source})(scene, arg)`)(
          window.footprintScene,
          value,
        ),
      [script.toString(), arg],
    );
  const shot = (page, name) => page.screenshot({ path: `${out}/${name}.png` });
  const brief = (probe) =>
    JSON.stringify({
      blue: probe.blue,
      violet: probe.violet,
      blueBlobs: probe.blueBlobs.length,
      violetBlobs: probe.violetBlobs.length,
    });
  const distance = (blob, [x, y]) => Math.hypot(blob.x - x, blob.y - y);
  const mean = (values) =>
    values.reduce((sum, value) => sum + value, 0) / values.length;

  /** Steps, each its own print, behind their own body, fading with distance. */
  const assertSteps = (probe, label) => {
    for (const [colour, blobs, own, other] of [
      ["blue", probe.blueBlobs, probe.bondPixel, probe.avaiaPixel],
      ["violet", probe.violetBlobs, probe.avaiaPixel, probe.bondPixel],
    ]) {
      assert.ok(
        blobs.length >= 5,
        `${label}: ${colour} prints are separate steps: ${brief(probe)}`,
      );
      assert.ok(
        blobs.every((blob) => distance(blob, own) < distance(blob, other)),
        `${label}: ${colour} prints keep to their own body's pavement`,
      );
      const sorted = [...blobs].sort(
        (a, b) => distance(a, own) - distance(b, own),
      );
      const nearest = mean(sorted.slice(0, 3).map((blob) => blob.strength));
      const farthest = mean(sorted.slice(-3).map((blob) => blob.strength));
      assert.ok(
        nearest > farthest * 1.15,
        `${label}: ${colour} prints fade with distance (${nearest.toFixed(1)} near, ${farthest.toFixed(1)} far)`,
      );
    }
  };

  const { page, errors } = await open();

  // 1. Walk the street: separate steps behind each body, fading behind them.
  await scene(page, async (s) => {
    s.walkTo(20);
    await s.advance(7, true);
  });
  const street = await scene(page, (s) => s.probe());
  await shot(page, "01-street");
  assert.ok(street.blue > 120 && street.violet > 120, brief(street));
  assertSteps(street, "street");
  const stats = await scene(page, (s) => s.stats());
  assert.equal(stats.bodies, 2);
  assert.ok(stats.prints <= 160, `prints are capped: ${stats.prints}`);

  // 2. A close look at the newest prints of the Bond.
  await scene(page, async (s) => {
    s.closeUp("bond", { behind: 1.6, zoom: 22.6, pitch: 50 });
    await s.advance(0, false);
  });
  const close = await scene(page, (s) => s.probe());
  await shot(page, "02-close");
  const largest = Math.max(...close.blueBlobs.map((blob) => blob.pixels));
  assert.ok(largest > 150, `a close print has a shape: ${largest} px`);

  // 3. Move the camera mid-walk; the prints stay where they were laid.
  await scene(page, async (s) => {
    s.follow(true);
    s.camera({ bearing: 104, zoom: 20.4, pitch: 60 });
    await s.advance(1.5, true);
  });
  const turned = await scene(page, (s) => s.probe());
  await shot(page, "03-camera-turned");
  assert.ok(turned.blue > 100 && turned.violet > 100, brief(turned));

  // 4. Out of the street and into the open square.
  await scene(page, async (s) => {
    s.walkTo(86);
    // Steeper here: from further back, the south block would stand between
    // the camera and the Avaia's prints, and correctly hide them.
    s.camera({ bearing: 62, zoom: 20.2, pitch: 38 });
    await s.advance(8, true);
  });
  const square = await scene(page, (s) => s.probe());
  await shot(page, "04-square");
  assert.ok(square.blue > 100 && square.violet > 100, brief(square));

  // 5. Stop: the prints fade with time alone, then are gone.
  await scene(page, async (s) => s.advance(3, false));
  const fading = await scene(page, (s) => s.probe());
  assert.ok(
    fading.blue < square.blue && fading.violet < square.violet,
    `standing still fades the prints: ${brief(fading)} after ${brief(square)}`,
  );
  await scene(page, async (s) => s.advance(4.5, false));
  const faded = await scene(page, (s) => s.probe());
  assert.equal(faded.blue + faded.violet, 0, `faded: ${brief(faded)}`);

  // 6. Moving the camera alone prints nothing.
  await scene(page, async (s) => {
    s.follow(false);
    s.camera({ center: [0, 0], bearing: 40, zoom: 20.6 });
    await s.advance(1, false);
    s.camera({ center: [-20, 3], bearing: -10, pitch: 40 });
    await s.advance(1, false);
    s.follow(true);
  });
  const panned = await scene(page, (s) => s.probe());
  assert.equal(panned.blue + panned.violet, 0, `pan: ${brief(panned)}`);

  // 7. Reduced motion: no stride is drawn, so no step is printed.
  await scene(page, async (s) => {
    s.restart({ reducedMotion: true });
    s.walkTo(20);
    s.camera({ bearing: 90, zoom: 20.8, pitch: 55 });
    await s.advance(4, true);
  });
  const reduced = await scene(page, (s) => s.probe());
  await shot(page, "05-reduced-motion");
  assert.equal(reduced.blue + reduced.violet, 0, `reduced: ${brief(reduced)}`);

  // 8. Hidden host: everything is dropped and does not come back.
  await scene(page, async (s) => {
    s.restart();
    s.walkTo(20);
    await s.advance(3, true);
    s.hide();
    s.show();
    await s.advance(0.1, false);
  });
  const reopened = await scene(page, (s) => s.probe());
  assert.equal(reopened.blue + reopened.violet, 0, brief(reopened));

  // Render cost of the layer itself on this software rasteriser.
  await scene(page, async (s) => {
    s.restart();
    s.walkTo(20);
    await s.advance(6, true);
    s.renderTimes();
    for (let i = 0; i < 120; i += 1) await s.advance(1 / 60, true);
  });
  const times = await scene(page, (s) => s.renderTimes());
  times.sort((a, b) => a - b);
  const median = times[Math.floor(times.length / 2)];
  console.log(
    `footprints: ${times.length} frames, layer median ${median.toFixed(2)} ms, p95 ${times[Math.floor(times.length * 0.95)].toFixed(2)} ms`,
  );
  assert.deepEqual(errors, []);
  await page.close();

  // The dark city: the same steps, with a little light of their own.
  const dark = await open("?appearance=dark");
  await scene(dark.page, async (s) => {
    s.walkTo(20);
    await s.advance(7, true);
  });
  const darkStreet = await scene(dark.page, (s) => s.probe());
  await shot(dark.page, "06-street-dark");
  assert.ok(
    darkStreet.blue > 120 && darkStreet.violet > 120,
    brief(darkStreet),
  );
  assertSteps(darkStreet, "dark street");
  await scene(dark.page, async (s) => {
    s.closeUp("bond", { behind: 1.6, zoom: 22.6, pitch: 50 });
    await s.advance(0, false);
  });
  await shot(dark.page, "07-close-dark");
  assert.deepEqual(dark.errors, []);
} finally {
  await browser?.close();
  await server.close();
}

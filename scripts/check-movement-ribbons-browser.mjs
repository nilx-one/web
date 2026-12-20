// © 2026 aiaiaiai · aiaiaiai.org
// SPDX-License-Identifier: MPL-2.0
/* global window, console */

import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { chromium } from "playwright";
import { createServer } from "vite";

// The reactive city map's acceptance scene, on a virtual clock: Bond and
// Avaia walk opposite pavements, the camera moves, the data goes missing,
// motion is reduced and the host is hidden. Screenshots of each beat are
// kept beside the fog checks for review.

const out = "test-results/movement-ribbons";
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
      `http://127.0.0.1:4179/packages/map-maplibre/tests/movement-ribbons.html${query}`,
    );
    await page.waitForFunction(() => window.ribbonScene !== undefined, null, {
      timeout: 60_000,
    });
    await page.evaluate(() => window.ribbonScene.ready);
    return { page, errors };
  };
  const scene = (page, script, arg) =>
    page.evaluate(
      ([source, value]) =>
        new Function("scene", "arg", `return (${source})(scene, arg)`)(
          window.ribbonScene,
          value,
        ),
      [script.toString(), arg],
    );
  const shot = (page, name) => page.screenshot({ path: `${out}/${name}.png` });

  const { page, errors } = await open();

  // 1. Walk the street: two ribbons, each behind its own body.
  await scene(page, async (s) => {
    s.walkTo(40);
    await s.advance(6, true);
  });
  const street = await scene(page, (s) => s.probe());
  await shot(page, "01-street");
  assert.ok(street.blue > 400, `Bond ribbon drawn: ${JSON.stringify(street)}`);
  assert.ok(
    street.violet > 400,
    `Avaia ribbon drawn: ${JSON.stringify(street)}`,
  );
  const near = (centroid, a, b) =>
    Math.hypot(centroid[0] - a[0], centroid[1] - a[1]) <
    Math.hypot(centroid[0] - b[0], centroid[1] - b[1]);
  assert.ok(
    near(street.blueCentroid, street.bondPixel, street.avaiaPixel) &&
      near(street.violetCentroid, street.avaiaPixel, street.bondPixel),
    `each ribbon keeps to its own pavement: ${JSON.stringify(street)}`,
  );
  const stats = await scene(page, (s) => s.stats());
  assert.equal(stats.ribbons, 2);
  assert.ok(stats.samples <= 80, `samples are capped: ${stats.samples}`);

  // 2. Move the camera mid-walk; the ribbons stay on the street.
  await scene(page, async (s) => {
    s.camera({ bearing: 96, zoom: 20.7, pitch: 66 });
    await s.advance(1, true);
  });
  const turned = await scene(page, (s) => s.probe());
  await shot(page, "02-camera-turned");
  assert.ok(turned.blue > 300 && turned.violet > 300, JSON.stringify(turned));

  // 3. Past the end of the block and into the open square.
  await scene(page, async (s) => {
    s.walkTo(78);
    s.camera({ bearing: 88, zoom: 19.9, pitch: 50 });
    await s.advance(14, true);
  });
  await shot(page, "03-square");

  // 4. Stop and let them fade; then a camera pan alone draws nothing.
  await scene(page, async (s) => s.advance(8, false));
  const faded = await scene(page, (s) => s.probe());
  assert.equal(faded.blue + faded.violet, 0, `faded: ${JSON.stringify(faded)}`);
  await scene(page, async (s) => {
    s.follow(false);
    s.camera({ center: [0, 0], bearing: 40 });
    await s.advance(1, false);
    s.camera({ center: [-20, 3], bearing: -10 });
    await s.advance(1, false);
    s.follow(true);
  });
  const panned = await scene(page, (s) => s.probe());
  assert.equal(
    panned.blue + panned.violet,
    0,
    `pan: ${JSON.stringify(panned)}`,
  );

  // 5. No building data: a plain short ribbon, still drawn.
  await scene(page, async (s) => {
    s.restart({ footprints: false });
    s.walkTo(30);
    s.camera({ bearing: 78, zoom: 20.3, pitch: 60 });
    await s.advance(4, true);
  });
  const plain = await scene(page, (s) => s.probe());
  await shot(page, "05-no-building-data");
  assert.ok(plain.blue > 100 && plain.violet > 100, JSON.stringify(plain));

  // 6. Reduced motion: a short still trace, gone soon after the stop.
  await scene(page, async (s) => {
    s.restart({ reducedMotion: true });
    s.walkTo(30);
    await s.advance(4, true);
  });
  const reduced = await scene(page, (s) => s.probe());
  await shot(page, "06-reduced-motion");
  assert.ok(reduced.blue > 80, JSON.stringify(reduced));
  assert.ok(reduced.blue < street.blue, "a reduced trace is shorter");
  await scene(page, async (s) => s.advance(1.5, false));
  const reducedStopped = await scene(page, (s) => s.probe());
  assert.equal(reducedStopped.blue + reducedStopped.violet, 0);

  // 7. Hidden host: everything is dropped and does not come back.
  await scene(page, async (s) => {
    s.restart();
    s.walkTo(30);
    await s.advance(3, true);
    s.hide();
    s.show();
    await s.advance(0.1, false);
  });
  const reopened = await scene(page, (s) => s.probe());
  assert.equal(reopened.blue + reopened.violet, 0, JSON.stringify(reopened));

  // Render cost of the layer itself on this software rasteriser.
  await scene(page, async (s) => {
    s.restart();
    s.walkTo(30);
    s.renderTimes();
    for (let i = 0; i < 60; i += 1) await s.advance(1 / 30, true);
  });
  const times = await scene(page, (s) => s.renderTimes());
  times.sort((a, b) => a - b);
  const median = times[Math.floor(times.length / 2)];
  console.log(
    `movement ribbons: ${times.length} frames, layer median ${median.toFixed(2)} ms, p95 ${times[Math.floor(times.length * 0.95)].toFixed(2)} ms`,
  );
  assert.deepEqual(errors, []);
  await page.close();

  // The dark city: the same scene, with the ribbons' own light.
  const dark = await open("?appearance=dark");
  await scene(dark.page, async (s) => {
    s.walkTo(40);
    await s.advance(6, true);
  });
  await shot(dark.page, "07-street-dark");
  assert.deepEqual(dark.errors, []);
} finally {
  await browser?.close();
  await server.close();
}

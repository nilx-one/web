// © 2026 aiaiaiai · aiaiaiai.org
// SPDX-License-Identifier: MPL-2.0
/* global window, console, process */
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { createServer } from "vite";

const server = await createServer({
  optimizeDeps: { exclude: ["maplibre-gl"] },
  server: { host: "127.0.0.1", port: 4181, strictPort: true },
});
await server.listen();
let browser;
try {
  browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH,
    args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
  });
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("request", (r) => {
    if (
      /^https?:/.test(r.url()) &&
      !r.url().startsWith("http://127.0.0.1:4181/")
    )
      errors.push("unexpected remote request");
  });
  await page.goto(
    "http://127.0.0.1:4181/packages/map-maplibre/tests/footprints.html?ribbons",
  );
  await page.waitForFunction(() => window.footprintScene !== undefined);
  await page.evaluate(() => window.footprintScene.ready);
  const walk = async () => {
    for (let i = 0; i < 6; i++) {
      await page.evaluate(() => window.footprintScene.advance(0.35, true));
      await page.waitForTimeout(100);
    }
  };
  const colors = () =>
    page.evaluate(() => window.footprintScene.ribbonColors().sort());
  const both = async () =>
    page.waitForFunction(
      () => window.footprintScene.ribbonColors().length === 2,
      null,
      { timeout: 4000 },
    );
  await page.evaluate(() => {
    const s = window.footprintScene;
    s.follow(false);
    s.camera({ center: [-54, 0], zoom: 20, bearing: 5, pitch: 0 });
  });
  assert.deepEqual(await colors(), []);
  await walk();
  await both();
  assert.deepEqual(await colors(), ["#49baff", "#9559fa"]);
  await page.screenshot({ path: "test-results/ribbons/street.png" });
  await page.evaluate(() =>
    window.footprintScene.camera({
      center: [-53, 0],
      zoom: 19.6,
      bearing: 42,
      pitch: 40,
    }),
  );
  await both();
  await page.waitForFunction(
    () => window.footprintScene.ribbonColors().length === 0,
    null,
    { timeout: 5000 },
  );
  await page.evaluate(() => {
    const s = window.footprintScene;
    s.walkTo(92);
    s.follow(true);
  });
  await walk();
  await both();
  await page.screenshot({ path: "test-results/ribbons/square.png" });
  await page.evaluate(() => {
    const s = window.footprintScene;
    s.hide();
    s.show();
  });
  assert.deepEqual(await colors(), []);
  await page.evaluate(() =>
    window.footprintScene.restart({ reducedMotion: true }),
  );
  await walk();
  assert.deepEqual(await colors(), []);
  assert.deepEqual(errors, []);
  console.log(
    "Both ribbons rendered and expired. Camera, visibility, reduced motion and request checks passed.",
  );
} finally {
  await browser?.close();
  await server.close();
}

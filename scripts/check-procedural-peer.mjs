// © 2026 aiaiaiai · aiaiaiai.org
// SPDX-License-Identifier: MPL-2.0
/* global Blob, RTCPeerConnection, URL, window */

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright";
import ts from "typescript";

const source = await readFile(
  new URL("../packages/host-browser/src/procedural-peer.ts", import.meta.url),
  "utf8",
);
const { outputText } = ts.transpileModule(source, {
  compilerOptions: {
    module: ts.ModuleKind.ESNext,
    target: ts.ScriptTarget.ES2022,
  },
});
const browser = await chromium.launch();
try {
  const [a, b] = await Promise.all([browser.newPage(), browser.newPage()]);
  for (const page of [a, b]) {
    await page.evaluate(async (code) => {
      const url = URL.createObjectURL(
        new Blob([code], { type: "text/javascript" }),
      );
      const api = await import(url);
      URL.revokeObjectURL(url);
      const pc = new RTCPeerConnection({ iceServers: [] });
      const state = { pc, api, channel: null, received: null, ice: [] };
      // Trickle ICE: some hosts never report iceGatheringState "complete".
      pc.onicecandidate = ({ candidate }) => {
        if (candidate) state.ice.push(candidate.toJSON());
      };
      pc.ondatachannel = ({ channel }) => {
        state.channel = api.acceptProceduralChannel(channel, (wire) => {
          state.received = wire;
        });
      };
      window.peerSmoke = state;
    }, outputText);
  }
  await a.evaluate(() => {
    const state = window.peerSmoke;
    state.channel = state.api.offerProceduralChannel(state.pc, () => {});
  });
  async function description(from, to, type) {
    await from.evaluate(async (kind) => {
      const { pc } = window.peerSmoke;
      await pc.setLocalDescription(
        kind === "offer" ? await pc.createOffer() : await pc.createAnswer(),
      );
    }, type);
    const sdp = await from.evaluate(() =>
      window.peerSmoke.pc.localDescription.toJSON(),
    );
    await to.evaluate(
      (desc) => window.peerSmoke.pc.setRemoteDescription(desc),
      sdp,
    );
  }
  await description(a, b, "offer");
  await description(b, a, "answer");
  const forwarded = new Map([
    [a, 0],
    [b, 0],
  ]);
  async function forwardIce() {
    for (const [from, to] of [
      [a, b],
      [b, a],
    ]) {
      const ice = await from.evaluate(() => window.peerSmoke.ice);
      for (const candidate of ice.slice(forwarded.get(from))) {
        await to.evaluate(
          (value) => window.peerSmoke.pc.addIceCandidate(value),
          candidate,
        );
      }
      forwarded.set(from, ice.length);
    }
  }
  for (let attempt = 0; attempt < 100; attempt += 1) {
    await forwardIce();
    const open = await a.evaluate(
      () => window.peerSmoke.pc.connectionState === "connected",
    );
    if (open) break;
    await a.waitForTimeout(100);
  }
  const wire =
    '{"world_id":"world","entity_id":"animal:1","epoch":18446744073709551615,"sequence":0,"change":{"kind":"snapshot","state":450}}';
  await b.waitForFunction(() => window.peerSmoke.channel !== null);
  await a.waitForFunction(
    (value) => window.peerSmoke.channel.send(value),
    wire,
  );
  await b.waitForFunction(() => window.peerSmoke.received !== null);
  assert.equal(await b.evaluate(() => window.peerSmoke.received), wire);
} finally {
  await browser.close();
}

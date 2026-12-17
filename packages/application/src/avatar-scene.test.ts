// © 2026 aiaiaiai · aiaiaiai.org
// SPDX-License-Identifier: MPL-2.0

import { describe, expect, it } from "vitest";

import {
  clearAvatarSlot,
  equipWardrobeItem,
  resolveAvatarAppearance,
  type AvatarAppearance,
} from "./avatar-appearance";
import {
  AVATAR_IDENTITY_NODES,
  AVATAR_NODE_SEPARATOR,
  avatarBodyRegionNode,
  avatarWardrobeNode,
  resolveAvatarScene,
  resolveSelectedAvatarScene,
  sceneDrawsNode,
} from "./avatar-scene";

const EVA = "eva-study" as const;

function equip(appearance: AvatarAppearance, itemId: string): AvatarAppearance {
  const change = equipWardrobeItem(EVA, appearance, itemId);
  if (change.kind !== "changed") throw new Error(`cannot equip ${itemId}`);
  return change.appearance;
}

describe("one resolved body", () => {
  it("names the character's own parts apart from the asset's", () => {
    const scene = resolveAvatarScene(EVA, undefined);
    expect(scene.modular).toBe(true);
    for (const node of scene.visibleNodes) {
      expect(node).toContain(AVATAR_NODE_SEPARATOR);
    }
    expect(avatarBodyRegionNode("torso")).toBe("body:torso");
    expect(avatarWardrobeNode("top/tee-black")).toBe("wear:top/tee-black");
  });

  it("dresses every study in its own default", () => {
    const scene = resolveAvatarScene("adam-study", undefined);
    expect(scene.modular).toBe(true);
    expect(scene.visibleNodes).toContain("wear:outerwear/chore-jacket");
  });

  it("keeps the head and hands whatever is worn", () => {
    const bare = resolveAvatarScene(EVA, {});
    const dressed = resolveAvatarScene(EVA, undefined);
    for (const node of AVATAR_IDENTITY_NODES) {
      expect(sceneDrawsNode(bare, node)).toBe(true);
      expect(sceneDrawsNode(dressed, node)).toBe(true);
    }
  });

  it("draws the wearables that are on and no others", () => {
    const scene = resolveAvatarScene(EVA, undefined);
    expect(scene.visibleNodes).toContain("wear:top/tee-black");
    expect(scene.visibleNodes).not.toContain("wear:top/tee-white");
    expect(scene.visibleNodes).not.toContain("wear:dress/slip-sage");
  });

  it("hides the body a garment encloses and shows what it does not", () => {
    const scene = resolveAvatarScene(EVA, undefined);
    expect(scene.visibleNodes).not.toContain("body:torso");
    expect(scene.visibleNodes).toContain("body:upper_arms");
    expect(scene.visibleNodes).toContain("body:lower_arms");
  });

  it("brings a region back when the garment covering it comes off", () => {
    const dressed = resolveAvatarAppearance(EVA, undefined);
    const barefoot = clearAvatarSlot(EVA, dressed, "shoes");
    const scene = resolveAvatarScene(
      EVA,
      barefoot.kind === "changed" ? barefoot.appearance : dressed,
    );
    expect(scene.visibleNodes).toContain("body:feet");
    expect(scene.visibleNodes).not.toContain("wear:shoes/sneakers-white");
  });

  it("uncovers the shin under a skirt that a trouser leg covered", () => {
    const inJeans = equip(
      resolveAvatarAppearance(EVA, undefined),
      "bottom/jeans-indigo",
    );
    expect(resolveAvatarScene(EVA, inJeans).visibleNodes).not.toContain(
      "body:lower_legs",
    );
    const inASkirt = equip(inJeans, "bottom/skirt-midi");
    const scene = resolveAvatarScene(EVA, inASkirt);
    expect(scene.visibleNodes).toContain("body:lower_legs");
    expect(scene.visibleNodes).not.toContain("body:upper_legs");
  });

  it("never draws a body region and the garment slot that hides it at once", () => {
    const scene = resolveAvatarScene(EVA, undefined);
    for (const item of scene.equipped) {
      for (const region of item.hides) {
        expect(scene.visibleNodes).not.toContain(`body:${region}`);
      }
    }
  });
});

describe("the same state always draws the same body", () => {
  it("gives two resolutions of one state the same key", () => {
    const stored = { hair: "hair/loose-long", dress: "dress/slip-sage" };
    expect(resolveAvatarScene(EVA, stored).key).toBe(
      resolveAvatarScene(EVA, stored).key,
    );
    expect(resolveAvatarScene(EVA, stored).visibleNodes).toEqual(
      resolveAvatarScene(EVA, stored).visibleNodes,
    );
  });

  it("gives a changed outfit a different key", () => {
    const before = resolveAvatarScene(EVA, undefined);
    const after = resolveAvatarScene(
      EVA,
      equip(before.appearance, "shoes/boots-brown"),
    );
    expect(after.key).not.toBe(before.key);
    expect(after.modelId).toBe(before.modelId);
  });

  it("fills what another study's stored appearance leaves out from its own", () => {
    const scene = resolveAvatarScene("kai-study", {
      top: "top/tee-black",
    });
    expect(scene.appearance).toEqual({
      hair: "hair/bob",
      top: "top/tee-black",
    });
  });

  it("says whether the published still is a still of this very outfit", () => {
    expect(resolveAvatarScene(EVA, undefined).stillShowsThisAppearance).toBe(
      true,
    );
    expect(
      resolveAvatarScene(EVA, { dress: "dress/slip-sage" })
        .stillShowsThisAppearance,
    ).toBe(false);
    expect(
      resolveAvatarScene("adam-study", undefined).stillShowsThisAppearance,
    ).toBe(true);
  });

  it("resolves a selection the same way it resolves its parts", () => {
    const selection = { modelId: EVA, appearance: {} } as const;
    expect(resolveSelectedAvatarScene(selection).key).toBe(
      resolveAvatarScene(EVA, {}).key,
    );
  });
});

// © 2026 aiaiaiai · aiaiaiai.org
// SPDX-License-Identifier: MPL-2.0

import { describe, expect, it } from "vitest";

import {
  AVATAR_CATALOG,
  AVATAR_CATALOG_MATCHES_IDENTITY,
  WARDROBE_ITEMS,
  avatarModelDefinition,
  clearAvatarSlot,
  editableSlots,
  equipWardrobeItem,
  equippedWardrobe,
  hiddenBodyRegions,
  isAvatarModelEditable,
  isPublishedAvatarModel,
  parseAvatarAppearance,
  resolveAvatarAppearance,
  resolveAvatarSelection,
  serializeAvatarAppearance,
  validateAvatarAppearance,
  wardrobeItemsFor,
  type AvatarAppearance,
  type AvatarSlot,
} from "./avatar-appearance";

const EVA = "eva-study" as const;
const STUDIES = ["eva-study", "adam-study", "kai-study"] as const;

function equip(appearance: AvatarAppearance, itemId: string): AvatarAppearance {
  const change = equipWardrobeItem(EVA, appearance, itemId);
  if (change.kind !== "changed") {
    throw new Error(`expected ${itemId} to be equipable`);
  }
  return change.appearance;
}

describe("the published catalog", () => {
  it("registers exactly three selectable studies", () => {
    expect(AVATAR_CATALOG.map((model) => model.id)).toEqual([
      "eva-study",
      "adam-study",
      "kai-study",
    ]);
  });

  it("registers every model the identity contract publishes", () => {
    expect(AVATAR_CATALOG_MATCHES_IDENTITY).toBe(true);
  });

  it("makes every study editable", () => {
    for (const id of STUDIES) {
      expect(isAvatarModelEditable(id)).toBe(true);
    }
  });

  it("gives an editable capability exactly to the editable studies", () => {
    for (const model of AVATAR_CATALOG) {
      expect(model.editable).toBe(model.capability === "modular-appearance");
      expect(model.editable).toBe(model.schema.slots.length > 0);
    }
  });

  it("rejects a model id this client does not publish", () => {
    for (const retired of ["dasha-study", "sky-study", "dasha-v2-study"]) {
      expect(isPublishedAvatarModel(retired)).toBe(false);
    }
    expect(() => avatarModelDefinition("dasha-v3-study" as never)).toThrowError(
      /unregistered avatar model/,
    );
  });

  it("ships more than one outfit's worth of wardrobe to every study", () => {
    for (const id of STUDIES) {
      const count = (slot: AvatarSlot) => wardrobeItemsFor(id, slot).length;
      expect(count("hair")).toBeGreaterThanOrEqual(2);
      expect(count("top")).toBeGreaterThanOrEqual(2);
      expect(count("bottom")).toBeGreaterThanOrEqual(2);
      expect(count("dress")).toBeGreaterThanOrEqual(1);
      expect(count("shoes")).toBeGreaterThanOrEqual(2);
      expect(count("accessories")).toBeGreaterThanOrEqual(1);
    }
  });

  it("fits every wardrobe item to every study on one rig", () => {
    for (const item of WARDROBE_ITEMS) {
      expect(item.supportedModels).toEqual(STUDIES);
      for (const id of STUDIES) {
        expect(item.rigVersion).toBe(
          avatarModelDefinition(id).schema.rigVersion,
        );
      }
    }
  });

  it("dresses each study in a valid default outfit", () => {
    for (const model of AVATAR_CATALOG) {
      expect(
        validateAvatarAppearance(model.id, model.defaultAppearance),
      ).toEqual({ kind: "valid" });
    }
  });
});

describe("one wardrobe shared by every body", () => {
  it("offers the same items to every study", () => {
    const ids = (id: (typeof STUDIES)[number]) =>
      editableSlots(id).flatMap((schema) =>
        wardrobeItemsFor(id, schema.slot).map((item) => item.id),
      );
    expect(ids("adam-study")).toEqual(ids("eva-study"));
    expect(ids("kai-study")).toEqual(ids("eva-study"));
  });

  it("dresses Adam in a skirt as readily as Eva", () => {
    const change = equipWardrobeItem(
      "adam-study",
      resolveAvatarAppearance("adam-study", undefined),
      "bottom/skirt-midi",
    );
    expect(change.kind).toBe("changed");
  });

  it("keeps each study's own default", () => {
    expect(resolveAvatarAppearance("adam-study", undefined).hair).toBe(
      "hair/side-part",
    );
    expect(resolveAvatarAppearance("kai-study", undefined).hair).toBe(
      "hair/bob",
    );
  });
});

describe("deterministic defaults", () => {
  it("resolves nothing stored to the model's own default", () => {
    const model = avatarModelDefinition(EVA);
    expect(resolveAvatarAppearance(EVA, undefined)).toEqual(
      model.defaultAppearance,
    );
  });

  it("resolves the same stored value to the same appearance every time", () => {
    const stored = { top: "top/tee-white", hair: "hair/ponytail" };
    const once = resolveAvatarAppearance(EVA, stored);
    const twice = resolveAvatarAppearance(EVA, stored);
    expect(once).toEqual(twice);
    expect(serializeAvatarAppearance(once)).toBe(
      serializeAvatarAppearance(twice),
    );
  });

  it("fills a required slot that stored nothing", () => {
    const resolved = resolveAvatarAppearance(EVA, {
      top: "top/tee-white",
    });
    expect(resolved.hair).toBe("hair/long");
    expect(resolved.top).toBe("top/tee-white");
  });

  it("keeps a required slot filled even when it stored something unknown", () => {
    const resolved = resolveAvatarAppearance(EVA, {
      hair: "hair/never-published",
    });
    expect(resolved.hair).toBe("hair/long");
  });
});

describe("appearance is checked against the wearer", () => {
  it("fills another study's missing slots from its own default", () => {
    const stored = { top: "top/tee-black" } satisfies AvatarAppearance;
    expect(resolveAvatarAppearance("adam-study", stored)).toEqual({
      hair: "hair/side-part",
      top: "top/tee-black",
    });
  });

  it("drops an item stored into the wrong slot", () => {
    const resolved = resolveAvatarAppearance(EVA, {
      top: "shoes/boots-brown",
    });
    expect(resolved.top).toBeUndefined();
  });

  it("drops an unknown accessory without dropping a known one", () => {
    const resolved = resolveAvatarAppearance(EVA, {
      accessories: ["accessory/never-published", "accessory/earrings-silver"],
    });
    expect(resolved.accessories).toEqual(["accessory/earrings-silver"]);
  });
});

describe("slot compatibility", () => {
  it("takes a top and a bottom off when a dress goes on", () => {
    const dressed = equip(
      resolveAvatarAppearance(EVA, undefined),
      "dress/slip-sage",
    );
    expect(dressed.dress).toBe("dress/slip-sage");
    expect(dressed.top).toBeUndefined();
    expect(dressed.bottom).toBeUndefined();
    expect(validateAvatarAppearance(EVA, dressed)).toEqual({
      kind: "valid",
    });
  });

  it("takes the dress off when a top goes back on", () => {
    const dressed = equip(
      resolveAvatarAppearance(EVA, undefined),
      "dress/slip-sage",
    );
    const inATop = equip(dressed, "top/tee-white");
    expect(inATop.dress).toBeUndefined();
    expect(inATop.top).toBe("top/tee-white");
  });

  it("refuses a stored combination that wears a dress over a top", () => {
    const validation = validateAvatarAppearance(EVA, {
      hair: "hair/long",
      top: "top/tee-black",
      dress: "dress/slip-sage",
    });
    expect(validation.kind).toBe("invalid");
    expect(
      validation.kind === "invalid" ? validation.rejections : [],
    ).toContainEqual({
      kind: "slot-conflict",
      slot: "dress",
      conflictsWith: "top",
    });
  });

  it("repairs such a combination in favour of the separates", () => {
    const resolved = resolveAvatarAppearance(EVA, {
      hair: "hair/long",
      top: "top/tee-black",
      dress: "dress/slip-sage",
    });
    expect(resolved.top).toBe("top/tee-black");
    expect(resolved.dress).toBeUndefined();
  });

  it("replaces the item in a slot that holds one", () => {
    const swapped = equip(
      resolveAvatarAppearance(EVA, undefined),
      "shoes/boots-brown",
    );
    expect(swapped.shoes).toBe("shoes/boots-brown");
  });

  it("toggles a slot that holds many", () => {
    const base = resolveAvatarAppearance(EVA, { hair: "hair/long" });
    const on = equip(base, "accessory/earrings-silver");
    expect(on.accessories).toEqual(["accessory/earrings-silver"]);
    const off = equip(on, "accessory/earrings-silver");
    expect(off.accessories ?? []).toEqual([]);
  });

  it("refuses to empty a slot the model requires", () => {
    expect(
      clearAvatarSlot(EVA, resolveAvatarAppearance(EVA, undefined), "hair"),
    ).toEqual({
      kind: "rejected",
      reason: { kind: "missing-required-slot", slot: "hair" },
    });
  });

  it("empties a slot the model does not require", () => {
    const bare = clearAvatarSlot(
      EVA,
      resolveAvatarAppearance(EVA, undefined),
      "shoes",
    );
    expect(bare.kind).toBe("changed");
    expect(
      bare.kind === "changed" ? bare.appearance.shoes : "",
    ).toBeUndefined();
  });

  it("refuses an item no study published", () => {
    expect(equipWardrobeItem(EVA, {}, "top/never-published")).toEqual({
      kind: "rejected",
      reason: {
        kind: "unknown-item",
        slot: "accessories",
        itemId: "top/never-published",
      },
    });
  });
});

describe("body region visibility", () => {
  it("derives hidden regions from what is worn", () => {
    const dressed = resolveAvatarAppearance(EVA, undefined);
    expect(hiddenBodyRegions(EVA, dressed)).toEqual([
      "torso",
      "hips",
      "upper_legs",
      "feet",
    ]);
  });

  it("restores a region when the garment covering it comes off", () => {
    const dressed = resolveAvatarAppearance(EVA, undefined);
    const barefoot = clearAvatarSlot(EVA, dressed, "shoes");
    const appearance =
      barefoot.kind === "changed" ? barefoot.appearance : dressed;
    expect(hiddenBodyRegions(EVA, appearance)).not.toContain("feet");
  });

  it("covers the shin a skirt left bare when trousers replace it", () => {
    const inJeans = equip(
      resolveAvatarAppearance(EVA, undefined),
      "bottom/jeans-indigo",
    );
    expect(hiddenBodyRegions(EVA, inJeans)).toContain("lower_legs");
    const inASkirt = equip(inJeans, "bottom/skirt-midi");
    expect(hiddenBodyRegions(EVA, inASkirt)).not.toContain("lower_legs");
    expect(hiddenBodyRegions(EVA, inASkirt)).toContain("upper_legs");
  });

  it("leaves the arms bare under a short sleeve; only sleeves enclose them", () => {
    const sleeved = WARDROBE_ITEMS.filter(
      (item) =>
        item.hides.includes("upper_arms") || item.hides.includes("lower_arms"),
    ).map((item) => item.id);
    expect(sleeved).toEqual([
      "top/longsleeve-stripe",
      "top/shirt-oxford",
      "outerwear/hoodie-zip",
      "outerwear/chore-jacket",
    ]);
    const inAHoodie = equip(
      resolveAvatarAppearance(EVA, undefined),
      "outerwear/hoodie-zip",
    );
    expect(hiddenBodyRegions(EVA, inAHoodie)).toEqual(
      expect.arrayContaining(["torso", "upper_arms", "lower_arms"]),
    );
    expect(inAHoodie.top).toBe("top/tee-black");
  });

  it("hides nothing on a body that wears nothing", () => {
    expect(hiddenBodyRegions("adam-study", {})).toEqual([]);
  });
});

describe("serialization", () => {
  it("round-trips an appearance", () => {
    const appearance = equip(
      resolveAvatarAppearance(EVA, undefined),
      "hair/ponytail",
    );
    const text = serializeAvatarAppearance(appearance);
    expect(parseAvatarAppearance(EVA, text)).toEqual(appearance);
  });

  it("writes slots in contract order whatever order they were built in", () => {
    const built = equip(
      equip(resolveAvatarAppearance(EVA, undefined), "shoes/sneakers-white"),
      "hair/ponytail",
    );
    expect(Object.keys(JSON.parse(serializeAvatarAppearance(built)))).toEqual([
      "hair",
      "top",
      "bottom",
      "shoes",
      "accessories",
    ]);
  });

  it("falls back to the default for text that is not an appearance", () => {
    const fallback = resolveAvatarAppearance(EVA, undefined);
    expect(parseAvatarAppearance(EVA, "not json")).toEqual(fallback);
    expect(parseAvatarAppearance(EVA, "[]")).toEqual(fallback);
    expect(parseAvatarAppearance(EVA, undefined)).toEqual(fallback);
  });

  it("ignores stored entries of the wrong shape", () => {
    const parsed = parseAvatarAppearance(
      EVA,
      JSON.stringify({ hair: 4, accessories: "earrings" }),
    );
    expect(parsed.hair).toBe("hair/long");
    expect(parsed.accessories).toBeUndefined();
  });
});

describe("resolving a whole selection", () => {
  it("has no selection for a model this client cannot render", () => {
    expect(resolveAvatarSelection("dasha-v3-study", undefined)).toBeUndefined();
    expect(resolveAvatarSelection(undefined, undefined)).toBeUndefined();
  });

  it("pairs a published model with an appearance it may wear", () => {
    const selection = resolveAvatarSelection(EVA, {
      dress: "dress/slip-sage",
    });
    expect(selection?.modelId).toBe(EVA);
    expect(selection?.appearance.dress).toBe("dress/slip-sage");
    expect(validateAvatarAppearance(EVA, selection?.appearance ?? {})).toEqual({
      kind: "valid",
    });
  });

  it("lists what is worn in contract slot order", () => {
    const selection = resolveAvatarSelection(EVA, undefined);
    expect(
      equippedWardrobe(EVA, selection?.appearance ?? {}).map(
        (item) => item.slot,
      ),
    ).toEqual(["hair", "top", "bottom", "shoes", "accessories"]);
  });
});

describe("nothing stored is not the same as wearing nothing", () => {
  it("dresses an identity that has never chosen an appearance", () => {
    expect(resolveAvatarAppearance(EVA, undefined).shoes).toBe(
      "shoes/sneakers-white",
    );
  });

  it("leaves an identity that took its shoes off barefoot", () => {
    const barefoot = clearAvatarSlot(
      EVA,
      resolveAvatarAppearance(EVA, undefined),
      "shoes",
    );
    const appearance = barefoot.kind === "changed" ? barefoot.appearance : {};
    expect(resolveAvatarAppearance(EVA, appearance).shoes).toBeUndefined();
  });
});

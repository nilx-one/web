// © 2026 aiaiaiai · aiaiaiai.org
// SPDX-License-Identifier: MPL-2.0

import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

import { describe, expect, it } from "vitest";

import {
  AVATAR_BODY_REGIONS,
  AVATAR_CATALOG,
  AVATAR_SLOTS,
  WARDROBE_ITEMS,
  avatarModelDefinition,
  resolveAvatarAppearance,
} from "./avatar-appearance";
import { AVATAR_IDENTITY_REGIONS } from "./avatar-scene";

/**
 * The clothes a person can choose and the clothes that exist are one table.
 *
 * Web publishes a wardrobe; the asset build cuts the geometry. Nothing stops
 * those two from drifting except reading the same file, so this is that
 * reading: an item offered here with no geometry would be a choice that
 * changes nothing, and geometry with no item would be cloth nobody can reach.
 */
interface WardrobeTable {
  readonly rig_version: string;
  readonly body_regions: readonly string[];
  readonly always_visible: readonly string[];
  readonly slots: readonly {
    readonly slot: string;
    readonly cardinality: string;
    readonly conflicts: readonly string[];
  }[];
  readonly items: readonly {
    readonly id: string;
    readonly slot: string;
    readonly name: string;
    readonly hides: readonly string[];
  }[];
}

/** Who the build sculpts, and what each is first seen wearing. */
interface PeopleTable {
  readonly people: Readonly<
    Record<
      string,
      {
        readonly default_outfit: Readonly<
          Record<string, string | readonly string[]>
        >;
      }
    >
  >;
}

function findStudioTable(name: string): string {
  const path = `tools/avatars/studio/${name}`;
  let directory = process.cwd();
  for (;;) {
    const candidate = resolve(directory, path);
    if (existsSync(candidate)) return candidate;
    const parent = dirname(directory);
    if (parent === directory) {
      throw new Error(`cannot find ${path}`);
    }
    directory = parent;
  }
}

const table = JSON.parse(
  readFileSync(findStudioTable("wardrobe.json"), "utf8"),
) as WardrobeTable;
const people = JSON.parse(
  readFileSync(findStudioTable("people.json"), "utf8"),
) as PeopleTable;

const eva = avatarModelDefinition("eva-study");

describe("the published wardrobe and the built asset", () => {
  it("agree on the rig", () => {
    for (const model of AVATAR_CATALOG) {
      expect(model.schema.rigVersion).toBe(table.rig_version);
    }
  });

  it("sculpt exactly the published studies", () => {
    expect(
      Object.keys(people.people).map((person) => `${person}-study`),
    ).toEqual(AVATAR_CATALOG.map((model) => model.id));
  });

  it("offer the same items, in the same slots, with the same names", () => {
    expect(
      WARDROBE_ITEMS.map((item) => ({
        id: item.id,
        slot: item.slot,
        name: item.name,
        hides: [...item.hides],
      })),
    ).toEqual(
      table.items.map((item) => ({
        id: item.id,
        slot: item.slot,
        name: item.name,
        hides: [...item.hides],
      })),
    );
  });

  it("publish the same slots, cardinalities and conflicts", () => {
    expect(
      eva.schema.slots.map((slot) => ({
        slot: slot.slot,
        cardinality: slot.cardinality,
        conflicts: [...slot.conflicts],
      })),
    ).toEqual(
      table.slots.map((slot) => ({
        slot: slot.slot,
        cardinality: slot.cardinality,
        conflicts: [...slot.conflicts],
      })),
    );
    expect(eva.schema.slots.map((slot) => slot.slot)).toEqual([
      ...AVATAR_SLOTS,
    ]);
  });

  it("dress each body the same way when nothing has been chosen", () => {
    for (const model of AVATAR_CATALOG) {
      const person = model.id.replace(/-study$/, "");
      const worn = resolveAvatarAppearance(model.id, undefined);
      expect(JSON.parse(JSON.stringify(worn))).toEqual(
        people.people[person]?.default_outfit,
      );
    }
  });

  it("cut the body into the same regions", () => {
    expect([...AVATAR_BODY_REGIONS]).toEqual([...table.body_regions]);
    expect([...AVATAR_IDENTITY_REGIONS]).toEqual([...table.always_visible]);
  });

  it("never let a garment hide a region the body always shows", () => {
    for (const item of WARDROBE_ITEMS) {
      for (const region of item.hides) {
        expect(table.body_regions).toContain(region);
        expect(table.always_visible).not.toContain(region);
      }
    }
  });
});

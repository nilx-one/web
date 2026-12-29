// © 2026 aiaiaiai · aiaiaiai.org
// SPDX-License-Identifier: MPL-2.0

import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";

import { chooseLocale } from "../../shell/localization";
import { AvaiaAtlas, type AvaiaAtlasProps } from "./avaia-atlas";

const monument = {
  id: "way/1",
  kind: "historic: memorial",
  name: "Volodymyr the Great",
  longitude: 30.52,
  latitude: 50.45,
  facts: { "name:uk": "Володимир Великий", start_date: "1853" },
};

function atlas(overrides: Partial<AvaiaAtlasProps> = {}) {
  return (
    <AvaiaAtlas
      favourites={[]}
      studied={[]}
      seen={[]}
      descriptions={[]}
      leads={[]}
      {...overrides}
    />
  );
}

beforeEach(() => chooseLocale("en"));

describe("what an Avaia knows of the world", () => {
  it("says it has studied and found nothing yet, and shows no empty shelf", () => {
    render(atlas());
    expect(
      screen.getAllByRole("region").map((region) => {
        const id = region.getAttribute("aria-labelledby") ?? "";
        return document.getElementById(id)?.textContent;
      }),
    ).toEqual(["Landmarks studied", "Rare finds"]);
  });

  it("keeps a studied landmark with its facts and what it said about it", () => {
    render(
      atlas({
        studied: [{ landmark: monument }],
        descriptions: [
          {
            landmarkId: "way/1",
            text: "He looks at the river, like me.",
            producedBy: "lines",
            templateVersion: 1,
            describedAt: 1,
          },
        ],
      }),
    );
    const notes = screen.getByRole("region", { name: "Landmarks studied" });
    expect(notes).toHaveTextContent("“Volodymyr the Great”");
    // Its names are already said; the rest of its facts are repeated as is.
    expect(notes.querySelector("small")).toHaveTextContent(
      /^historic: memorial · start_date: 1853$/,
    );
    expect(notes).toHaveTextContent("He looks at the river, like me.");
  });

  it("puts the places it loves apart, with how often it came back", () => {
    render(
      atlas({
        favourites: [
          {
            ...monument,
            fondness: 0.9,
            visits: 7,
            firstAt: 1,
            lastAt: 2,
            lovedAt: 2,
          },
        ],
        leads: [{ artifactId: "a1", tier: 5 }],
      }),
    );
    const places = screen.getByRole("region", { name: "Favourite places" });
    expect(places).toHaveTextContent("♥ “Volodymyr the Great”");
    expect(places).toHaveTextContent("7");
    expect(
      screen.getByRole("region", { name: "Rare finds" }),
    ).toHaveTextContent("5");
  });
});

# 0x1 Map Visual Language

The geographic map uses a light mineral presentation language: near-white surfaces, cool grey relief and hierarchy, graphite geography, cyan primary light, and orange counterpart light.

This is presentation state only. Cyan and orange do not encode `Bond_0`, `Bond_1`, consent, reciprocity, Relationship state, or any other protocol fact. A concrete view may assign the two accent roles to visible counterparts for contrast, but that assignment is local to presentation and may change between views or interactions.

## Palette

- surface background: `#f7f8f6` — land/background material;
- raised surface: `#eef0ef` — glass and elevated map UI;
- surface shadow: `#c8cdcc` — relief, depth, soft occlusion;
- geography graphite: `#545b5c` — roads, boundaries, labels, neutral geography;
- primary accent: `#00d8f2` — selected/active presentation light;
- counterpart accent: `#ff7a1a` — contrasting counterpart presentation light.

The accents should behave as light rather than broad flat fills: a saturated core may be accompanied by a softer translucent halo or reflected light. Neutral geography should remain visually subordinate to Bonds and Interactions projected from authoritative application state.

## Authenticated shell

The versioned `/map/0.1.0/style.json` contract is the geographic substrate and the authenticated shell is designed as chrome over that same world, not as a separate application panel around it.

Light appearance is the primary visual reference: the map stays near-white, and the Dock, its navigation, status and transient feedback are quiet smoked glass over it, light enough for the day to show through, with restrained cyan focus and gold for the one thing worth pressing. The map remains visually dominant. The shell must not apply brightness, saturation, contrast or darkening filters to compensate for the published map style.

Dark appearance is a deliberate mapped variant. It keeps the same layer structure, hierarchy and interaction semantics rather than inverting arbitrary shell colours or creating a second product language.

The authenticated shell must not turn presentation into protocol truth:

- authentication does not assert spatial Presence;
- browser device geolocation may move the local camera but is not authoritative Bond position;
- an unavailable AI Bond may be shown as an unavailable counterpart candidate, but a separator between two displayed identities must not imply reciprocity, a completed Interaction, BondChain, or Relationship;
- shell colors, glow, proximity on screen, and camera focus remain presentation unless backed by an authoritative projection.

Persistent world ownership also remains explicit: `/`, `/identity`, and `/settings` are foreground presentation states over one authenticated world. Route changes must not redefine or replace geographic truth.

## Scale behavior

At distant zoom levels, the map should remain predominantly monochrome. Cyan and orange should become more visible as the view approaches interaction-relevant human scale. This is visual hierarchy only and must not fabricate density, presence, proximity, or interaction state.

City-scale fabric should already read at the bootstrap camera where the published archive supports it. Building footprints and secondary roads may appear before close zoom; volumetric building depth belongs to the later building-scale transition.

## Apparent size of a body

A published avatar study stands 1.80 m to 1.89 m tall, which is nothing on a map. At building scale — where focusing an identity lands — one metre is about half a pixel, so an unscaled person is roughly three pixels: present in the scene, invisible to the eye.

So a body carries a presentation size of its own, and it is **one size at every scale it appears on**. It does not grow into true scale as the camera comes in: a body is who is standing there, and how close the camera happens to be must not change what it is.

Two rules bound it:

- **Apparent size only.** The multiplier changes how tall a body is drawn and nothing else. It never moves the body, never widens the accuracy it stands in, and never survives into shared state.
- **A body withdraws before it can lie.** Further out than street scale no body is drawn at all — it would be too small to read. What is left is the marker and the card, and the card carries the same study, live, so the identity survives the distance.

One body is drawn — the identity at the wheel — and only while this device holds an observation of itself. A body on the map is never evidence of presence, proximity, or that anyone else is nearby.

## Marker and card

The marker is always drawn. It is three restrained circles — the accuracy the host reported, a pale edge, and the exact coordinate — and **all three lie flat on the ground**. A body stands on the marker rather than in front of it: pitched into the viewport the circles would tilt up into the figure and read as a disc pasted across its middle.

The accuracy halo is what the observation actually knows. A body stands inside it, not instead of it.

The **card** and the body take turns. Closer than street scale the body is on the world and speaks for itself, and a card over its head would only repeat it. Further out the body is gone, and the card is what is left — the identity, what the body is doing (walking, standing, looking around), how far it is from this device or "this device", and the body itself beside the text, so who is standing there is still legible when it is too far to draw.

The card's body is the world's body, not a second one. The label names the avatar handle it speaks for (`bodyId`), and the card draws that handle's study, outfit and clip in a small off-map preview — but only while the world hides that handle. While the world draws it, the card shows none. Both bodies are drawn once: the world's is loaded and cloned on its first upsert, the card's preview is made with the card, and after that each is only shown and hidden (`visible` on the world, `setHidden` on the preview). A style swap re-adds the avatar layer without re-cloning the bodies already standing in it, and a card withdrawn and shown again is the same card with the same body. The study's published still stands in only while the live body cannot draw — still loading, or a host with no usable graphics.

One number decides which of the two is on the world, and the map contract publishes it. The renderer hides the card by it and the application draws the body by it, so the turn is a single fact rather than two that could drift into a width showing both or neither.

## Non-occluding nameplate when the body is visible

At near zoom the **full observed-position card** still hands over to the
visible world body; it must never obscure that body's model or subscription
aura. A separate compact nameplate may identify the visible body, but it
lives **outside its projected silhouette** and gives way to the body,
usable viewport, shell chrome and callout priority. Speech and long
details do not permanently enlarge the nameplate.

The exact near/remote/focused states, placement, fallback and
device-level acceptance contract live in
[non-occluding character labels](character-label-occlusion.md).
That design complements the shared world callout collisions in
[web#498](https://github.com/nilx-one/web/issues/498).

## Ground-tap acknowledgement

A tap on the world, where neither an editor nor a body owns the gesture, adds
one small **luminous bead** at the tapped geographic coordinate — never a
destination pin or hollow target ring. It borrows the collectible orb's palette:
a pale `#f2fdff` pearl core, a brighter coloured rim, and a diffused halo.
The hue follows the current driver's Dock identity: Bond cyan (`#37d7e5`) or
Avaia violet (`#9b6cfa`). Like the collectible orbs it is aligned to the
map plane, stays anchored to the geographic point as the camera moves, and
does not capture pointer input.

The most recent bead lasts **at most three seconds**. It begins fading after
2 seconds and is removed at three seconds. A second tap immediately fades
the previous bead over one second and draws a fresh one. Only the active bead and
one outgoing bead may coexist; repeated rapid taps cannot accumulate markers
or timers. Changing the wheel does not recolor a previous tap.

This is a local acknowledgement, not a route destination, selected location,
Bond position, verified presence, counterpart acceptance, Interaction,
BondChain event or Relationship state. Ground-tap listeners retain their
existing navigation and fog behavior.

## Pinned landmarks

A short, hand-seeded list of Kyiv's anchors is pinned on the world the way this device's own position is: a point lying flat on the ground, a soft halo around it, and a card over it (`setPinnedLandmarks`, drawn by `pinned-landmarks.ts` in `map-maplibre`). The seed lives in the product (`KYIV_PINNED_LANDMARKS`), at each landmark's real coordinates, with its name in the locale catalog. These are real places at the points they stand on, not geometry invented to imitate a reference image, and like the observed position they are presentation only.

Colour says what kind of place it is: built things (`monument`, `civic`) share the spatial accent, `sacred` places are gold, and `nature` is green. Each one carries a `weight` from 0 to 1. A heavier landmark glows wider and keeps its card further out: a weight-1 landmark is named from zoom 11, a weight-0 one from zoom 15. Where two cards would overlap, the heavier one keeps its place and the lighter one steps back until the map zooms in far enough to part them, so the city view names only the few that anchor it. The card is a smaller sibling of the Bond's own, with no study and no speech, so the Bond's card stays the one the eye finds first. The points sit beneath the observed position's layers and above the fog marks.

In volumetric presentation the Motherland pin shares its point with the procedural monument model, which stands over it: at the statue's own OpenStreetMap node, upright, facing the Dnipro to the north-east with the sword in her right hand. The basemap draws the statue too, as a stack of building parts; once the model has loaded, the renderer cuts those parts (taller than 20 m and within 18 m of the statue's point) out of the building extrusion, so only one Motherland is ever drawn. The terraces of the museum around her stay as the basemap draws them, and the model's plinth stands in for the cut-out drum as an obstacle a walk goes round.

## Routes

`MapRenderer.setRoute` draws one route as a dash-dot line (dash, gap, dot,
gap) in the spatial accent `#37d7e5` over a soft dark casing, so it reads on
light ground, dark ground and the roofs it crosses. It lies over the ground,
beneath orbs, pins and the Bond's own marker. `null` clears it. Drawing a
route is presentation only: it moves no body and records nothing.

xPing can fly as well as hover: `SystemDroneHandle.heightMeters` raises it
over the drawn ground, `pitchDeg` lowers its nose into speed, `rollDeg` banks
its right side down into a right turn, and `scale` sizes it against its
1.2 m self.

## Reaching for a body

A body is the most direct thing on the screen, so activating it means what a person means by pointing at it: bring the world to that identity. The camera goes to the closest scale the policy allows, and the Dock returns to the pair — a body belongs to that screen, not to whatever surface happened to be open.

What answers the reach is a target around the body rather than the pixels it covers: a body is drawn about as tall as a fingertip is wide, and a person aiming at one is not aiming at 24 pixels. Where two bodies overlap — which is what a handover looks like while it runs — the nearer one answers.

Pointing is not the only way there. The Dock offers the same two outcomes from controls a keyboard can reach, so nothing that can only be done by pointing at a canvas is the only way to do it.

## Who is drawn

One body: the identity at the wheel. The Dock already names it — one identity drives, the other spectates — and the world is that same statement drawn on the ground. Two bodies standing as peers would say something the Dock does not.

The world opens on the **Avaia**, in a study the Bond is not wearing. The Bond spectates until it takes the wheel.

Where a body stands is the one thing this client actually observed: its own device position. An Avaia is not there in any sense the protocol asserts — an Avaia may be anywhere, on an errand or a walk or at home, and where it is will come from an integration that knows. Until one does, the world can only draw it at the client's own anchor, and that is a limit of what is known rather than a claim about where it is.

An Avaia's runtime has nothing to do with whether it has a body. A body is the identity; the Dock's status dot is the machinery behind it, and the two are reported separately.

## Handing the wheel over

Taking the wheel is not one model replacing another at the same instant. The body that is leaving plays `quiesce` and goes; the body arriving plays `wake` and comes out onto the world. These are the two non-looping clips every published study carries, and the ambient sampler deliberately never reaches for them — they exist for this.

The two halves run in sequence, not overlapped, so the two identities are never both standing on the same spot. Each holds its own handle for as long as the handover runs, which is what lets the arriving study load while the other one is still settling.

Taking the wheel also brings the camera in far enough to see the body that arrived, and no further: a camera already closer than the scale a body is drawn from is where a person put it, and is left there.

An Avaia takes the wheel whatever this device can run. The runtime is a fact about the device, stated by the Dock's status dot; it is not a gate on which body the world draws, and an Avaia with no runtime is still an identity its Bond owns and can watch the world as. Where a runtime could be fetched and the host can fetch one, taking the wheel is also what asks for it — one gesture, not two.

Who is at the wheel is presentation. It moves nobody, asserts nothing about where anyone is, and is never written back.

No other identity is drawn. Nothing in the client carries a position for another Bond, and a body invented for one would be a presence claim the protocol never made.

## Fog

Ground this device has not revealed lies under fog, drawn by the shade layer in `map-shade` as mist rather than a flat veil: the pale azure haze around the Motherland on a bright morning, cool steel valleys and near-white sunlit tops, with cyan light caught inside it.

- **It lives on the ground.** The mist is built from octaves at fixed world wavelengths, so a wisp stays over its street while the camera moves. Which octaves are drawn follows the zoom, so it has the same grain from city to street, and the finest and coarsest cross-fade so zooming never pops.
- **It hides.** Deep fog is 0.97 opaque: a pale mist over dark building faces gives the map away sooner than a dark veil did, and the basemap must not stay readable through it.
- **The frontier is a seam of light.** The border of revealed ground is blurred, frayed into wisps by the same mist, and lit: open ground throws a soft cyan glow into the mist beside it, the one place the accent appears in the fog.
- **It holds still.** The mist does not drift: a drifting frame re-uploads the whole atlas and redrapes the terrain, every second the map is open, for motion the eye barely sees. Under a pitched camera the far mist still pales toward the sky with faint shafts of light. The fog draws a frame only when something it shows changed — revealed ground, the palette, the zones or a whole zoom level of detail — and asks for none while the page is hidden; a host whose lifecycle the document does not report passes its own `pageVisibility`.

The appearance picks the palette from the style's own `nilx-one:appearance` metadata, so a style swap relights the fog. Dark mist is a moonlit deep teal whose glow may **bloom** — spill past the mist as added light — because there is dark to spill into; on the light map added light washes out, so there the glow tints the mist instead.

### Zones

A stretch of fog can wear its own palette: a **fog zone** is a circle on the ground (`center`, `radiusM`) that dissolves into the surrounding fog over `featherM`, its edge broken up by the mist itself so no zone ends on a drawn line. A layer blends up to eight, later ones over earlier ones; a host passes them as `fogZones` to `createShadeMapFactory`, and `ShadeLayer.setZones` replaces them live.

No zone is drawn today. Like every colour on the map, a zone is presentation only: it says what the mist looks like there, never who has been there, what happened, or that anything is nearby.

## Terrain

Volumetric presentation raises the ground from the published same-origin
Terrarium DEM at measured `1×` elevation. Relief is geography rendered by
MapLibre, not a shader pretending that a flat map has depth. Buildings rise
from that ground, and custom 3D bodies query the same loaded terrain surface
before they are placed.

Flat presentation deliberately removes both terrain and building extrusion.
The switch therefore changes how one geographic world is shown; it never
creates Presence, movement, Interaction, BondChain, or Relationship facts.

## Known data-bound limits

The visual reference is intent, not evidence. Features are rendered only when the published same-origin map data supports them.

- text labels require a same-origin glyph payload before MapLibre text layers can be enabled;
- terrain exists only inside the published regional DEM envelope; global relief waits on global map-data publication;
- hillshade remains optional presentation and is not used as a substitute for geometric terrain;
- individual vegetation, landmarks or other geometry must not be invented solely to imitate a reference image.

These limits are data/rendering concerns. The shell must stay usable and spatially coherent without fabricating missing geography.

## Basemap activation

The current `0.1.0` style contract maps the self-hosted regional Protomaps archive onto the 0x1 spatial language. Roads, coarse built fabric, buildings, water, land cover, boundaries and supported point detail are presentation over that archive; Core-facing projections remain authoritative for shared world and interaction truth.

---

© 2026 aiaiaiai · aiaiaiai.org

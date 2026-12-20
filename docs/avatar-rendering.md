# Shared study avatars

Web owns the procedural asset pipeline; Core remains free of scene libraries,
animation data and authoring geometry. The studies are artistic
interpretations, not biometric measurements or evidence of presence.

Three studies are published: **Eva** (feminine), **Adam** (masculine) and
**Kai** (non-binary). They are one construction: the same skeleton, the same
clips and the same wardrobe, each body sculpted from its own proportions —
Kai's shoulder-to-hip ratio sits between the other two, with a straight torso
and no feature exaggerated toward either. All three are artistic studies: none
of them is a claim about any person's body, gender or presentation, and a
person chooses which represents them rather than being assigned one
(`docs/profile-editing.md`).

## Avaia chassis

Avaia uses the articulated ceramic chassis in `tools/avatars/avaia/build_model.py`.
The bare body and cleaner share one set of rigid joints and five animation clips.
The cleaner adds a cap, bib overalls, apron pocket and mop. The two baked outfits
are served from `/avatars/0.6.0/`. The chosen chassis is identity state: the
owner posts it to `POST /api/v1/identity/avaia/avatar`, the owned Avaia profile
and the public Bond read it back, and Core's schema admits only `avaia` and
`avaia-cleaner` for an Avaia (and only human studies for a Bond). The picker
also notes the choice on this device, which stands in until the service has
answered or where it keeps none. Legacy human model choices resolve to the
bare chassis on the map, in the card, in shared cutscenes and on the public
profile. Stations use the bare chassis. Bond's picker and the voice library
retain their human study IDs.

## Study contract 0.7.0

`tools/avatars/studio/` builds every study from one parametric construction.
`people.json` holds what differs between people — height, proportions, skin,
iris, hair colour, lip tint and the outfit each is first seen in — and
nothing else does. A body is a signed-distance sculpture (ellipsoids, round
cones and lofted torso sections, blended with a smooth minimum), meshed by
marching cubes, smoothed, decimated and projected back onto its own surface.
The face and hands are meshed finer than the body, so a study can be looked
at up close.

The rig, `study-rig-2`, has **55 nodes**: a ground root, hips, spine, chest,
neck and head, a jaw and both eyes, clavicles, arms and hands with three
bones in every finger and thumb, and legs with feet and toes. Skin weights are
derived from the primitives each vertex was sculpted from and diffused across
the surface, with at most four influences per vertex. Clothes are solid
volumes grown from the body they are worn on and weighted from its skin, so
every item fits every published body by construction.

Five clips — `idle`, `walk`, `turn_in_place`, `wake`, `quiesce` — are shared
by all three studies: the same channels keyed at the same times, the same
spine, head and hips motion, and limbs turned against each body's own bind
pose so an arm hangs and swings the same way from a wider or narrower A-pose. The walk is a full gait cycle (heel strike, knee and
ankle, toe-off, pelvis drop and yaw, counter-rotating chest and swinging arms,
a vertical bob), and it stays **in place**: no geographic displacement is
baked into the asset, and the client paces the loop from each study's measured
legs (`docs/avaia-walk.md`). Turn is an anticipatory gesture; the caller
supplies actual bearing. Mode names select presentation clips only; they do
not activate AI authority or create interactions.

Every study is a character rather than one sculpted outfit. The asset carries
a bare body cut into the regions a garment may cover — `torso`, `upper_arms`,
`lower_arms`, `hips`, `upper_legs`, `lower_legs`, `feet` — plus `head` and
`hands`, which nothing may hide: a body that could lose its own face to a
change of clothes is not the same body afterwards. Every body region and every
wearable is its own glTF mesh node bound to the same skin, so **changing an
outfit is a visibility change on a skeleton that is already standing there**,
never a second character fetched and swapped in. Geometry two items share
(the same cut in different cloth) is stored once.

Twenty-one items ship across eight slots: five hairstyles, four tops, three
bottoms, a dress, two jackets, two pairs of shoes, a beanie and three
accessories. Covering is visibility and never geometry — a garment hides the
region it encloses and unequipping it restores exactly what was there, so no
sequence of changes is destructive. A short sleeve does not enclose the arm
below its hem; a long sleeve, a shirt and both jackets do.

`tools/avatars/studio/wardrobe.json` is the one table both sides read: the
asset build proves every item in it has geometry, `test_studio.py` proves
every study publishes exactly its nodes, and `packages/application` is checked
against the same file (and `people.json`'s default outfits) in
`avatar-asset-contract.test.ts`. Slot compatibility lives there too — a dress
is the whole garment, so it is the same cloth as a top and a bottom rather
than a layer over them.

Positions, normals, joints and inverse bind matrices are converted together
from Z-up authoring to Y-up glTF. Material colours are written linear, as glTF
requires; lips and printed stripes are vertex colours. Exported floating-point
buffers use seven decimal places and canonical positive zero to remove
CPU/libm rounding noise. Neither hair nor cloth simulation is implemented:
hair follows the head and a skirt follows the thighs.

Identity contract migration 0049 (Core) replaces the persisted catalog with
`eva-study`, `adam-study` and `kai-study`, carrying every stored choice
across: Sky becomes Adam, both Dashas become Eva, Kai stays Kai.

## Build and verification

Use Python 3.12 and the pinned requirements:

```sh
python -m pip install -r tools/avatars/requirements.txt
sh tools/avatars/build.sh
python tools/avatars/studio/test_studio.py
```

`build.sh` builds each person with `tools/avatars/studio/build.py`, then
`preview.py --thumbnails … --wardrobe` writes the still each study shows in the
picker and one still per wardrobe item, each posed in the first frame of
`idle` and resolved under the same compatibility rule the runtime enforces —
so a still of a dress is never a dress drawn over the separates it replaces.
`python tools/avatars/preview.py sheet.png` rasterises the studies to a single
PNG for a look without a device or a scene editor; it is a check on geometry,
not the runtime renderer.

Outputs live in `deploy/web/avatars/0.7.0/`. Generated GLBs and manifests are
excluded from Git; reproducible sources and SHA-256 expectations are
versioned. CI generates and validates them once, then passes the verified
assets to deploy validation. A geometry, rig, material or clip change after
publication requires a new asset version/path.

The runtime serves `/avatars/0.7.0/{modelId}.glb` from its own static origin,
independently of the selected Web host, with immutable caching and real 404s.
No decoder, texture, animation, photograph or reference image is downloaded
from an external origin.

`test_studio.py` reads the GLBs back as a client does: it reconstructs the
bind matrices and proves inverse-bind cancellation, normalized weights, valid
indices and geometry counts; checks that every study has the full skeleton
with fingers, jaw and eyes, publishes every wardrobe node and shares every
clip; measures each walk again against `avatar-gait.json`; and holds the
three studies to one level of detail. These checks do not substitute for
inspection in Blender or measurements on a physical phone.

## Performance evidence

| Study        | Vertices | Triangles | GLB size |
| ------------ | -------: | --------: | -------: |
| `eva-study`  |  175,323 |   347,581 | 12.77 MB |
| `adam-study` |  174,729 |   346,469 | 12.73 MB |
| `kai-study`  |  175,555 |   348,229 | 12.79 MB |

Each file carries the bare body regions and every wardrobe item as separate
nodes, so the figure on screen draws a fraction of them. Counts are from the
published 0.7.0 builds; a build takes about 5.5 minutes and peaks near 6 GB.

The draft's 8 avatars / 30 fps mobile and 32 / 60 fps desktop remain unmeasured
targets. Do not enable a crowd by default or describe these studies as production
LODs. Device benchmarks, deformation review, LOD and compression decisions remain
tracked in [#95](https://github.com/nilx-one/web/issues/95).

## Preparing bodies before revealing the world

The Web host preloads Avaia's chassis and the Bond's selected study versioned GLBs while the world is being prepared. The MapLibre avatar layer
shares in-flight fetch/decode promises with later body hydration. The GPU
context and the first map custom-layer paint remain renderer-owned; the
scene's startup barrier waits for active hydrated bodies and stable painted
frames before removing the startup cover. A Telegram WebView that stops
painting during startup receives explicit repaint requests while visible,
without pretending that a camera gesture or Core readiness means the world
was drawn.

Prefetch does not create an avatar handle, a position observation, or a
BondChain event. Only the wheel and available position decide which body is
shown. GLB failures may leave the map usable, but are logged for diagnosis
rather than silently interpreted as valid scene geometry.

## Drawing one avatar

After a Bond chooses a study this client can render, the client draws at most one
avatar: the signed-in Bond's own, standing where this device observed itself, and
only while that observation exists. With no recorded choice, no body is drawn. A
newer explicit model id remains an explicit unsupported choice instead of being
replaced by another study. The avatar is presentation — never evidence of
presence, never a claim about who is nearby, and never a second identity. The
application chooses the body and the moment (`createSelfAvatarHandle`), the
renderer owns playback, and the ambient clip is resampled once per slot rather
than per frame. A person who asked for reduced motion is left standing still.

## Footprints

A seat's own body leaves steps on the ground behind it while it walks:
sky blue for the Bond, violet for Avaia. The application opts a body in with
`AvatarHandle.footprints`, which names the seat whose colour the prints take
and the walk clip's measured footfalls (`avatar-gait.json`, right foot first).
A print is laid when the clip passes a foot's mid-stance, on the side of that
foot, at the point the hips had reached then: it lies under the foot the
person sees planted, not on a clock or a distance of its own. A body that
stands (even while its ambient rhythm walks on the spot), turns on the spot,
jumps, stalls or skipped frames lays nothing, and a camera move never does.

Each print is a sole drawn from distance fields: deepest where the weight
falls on the ball and the heel, thinning to transparency at the arch and its
edge, with tread grooves once it is large enough to hold them. Prints fade
with their age and with their distance from the body that made them, and
are drawn a little larger than life and never smaller than a few pixels, so
a step still reads at street scale. All of them are one instanced draw over
the depth the buildings left; only the prints laid since the last frame are
sent to the GPU, and age and distance are worked out in the vertex stage.

The prints are presentation. They keep nothing past their few seconds, are
never sent or stored, and are cleared at once when the body is hidden or
removed, when it stops opting in, when the host is hidden and when the map
goes away. Reduced motion draws no stride, so it prints no step.
`scripts/check-footprints-browser.mjs` holds the reference scene to this.

© 2026 aiaiaiai · aiaiaiai.org

# Shared study avatars

Web owns the procedural asset pipeline; Core remains free of scene libraries,
animation data and authoring geometry. The supplied Sky and Dasha studies are
artistic interpretations, not biometric measurements or evidence of presence.

Four studies are published: **Sky** (masculine), **Dasha** (feminine) and
**Kai** (non-binary), plus **Dasha 2.0** (feminine), the only one whose
clothes can be changed. Kai is built from the same helper library and the same
skeleton as the other two, with a shoulder-to-hip ratio between them, a
straight torso and no feature exaggerated toward either. All four are
artistic studies: none of them is a claim about any person's body, gender or
presentation, and a person chooses which represents them rather than being
assigned one (`docs/profile-editing.md`).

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
profile. Stations use the
bare chassis. Bond's picker and the voice library retain their human study IDs.

## Asset contract 0.1.0

`tools/avatars/{sky,dasha}/build_model.py` preserves the supplied geometry and
palette; `tools/avatars/kai/build_model.py` composes a third study from the same
vocabulary. The shared rig reads its landmarks by garment family, so the third
study registers `{side}_leg`, `{side}_boot_upper`, `{side}_sleeve`,
`overshirt_shell` and `neck`, and derives the same 22-node skeleton. The shared `rig.py` captures loft sections and sleeve paths while that
geometry is built, then derives each bind pose. The topology contains **21
deforming bones plus a ground root: 22 nodes**, resolving the supplied draft's
ambiguous “21 bones” count without removing a named joint.

Positions, normals, joints and inverse bind matrices are converted together
from Z-up authoring to Y-up glTF. A single mesh has one primitive per material;
part names, groups and vertex ranges remain in each generated manifest.
Exported floating-point buffers use seven decimal places and canonical positive
zero to remove CPU/libm rounding noise (position precision: 0.1 micrometre).
Weights come from final vertex positions and semantic part families. Hard
parts use one bone per part. Dasha's boot shafts/rims/back seams use the shin;
boot feet and shoes use the foot. Neither foot planting nor boot/cloth physics
is implemented. Material boundaries still require visual inspection.

All five clips (`idle`, `walk`, `turn_in_place`, `wake`, `quiesce`) contain shared
local rotations and return to rest at their endpoints. They are **in-place**:
neither hips translation nor geographic displacement is baked into the asset.
This resolves the cross-model translation mismatch without promising foot
planting or locomotion-speed synchronization. Turn is an anticipatory gesture;
the caller supplies actual bearing. Mode names select presentation clips only;
they do not activate AI authority or create interactions.

## Dasha 2.0 — modular asset contract 0.5.0

`tools/avatars/dasha2/build_model.py` authors a separate fourth study,
`dasha-v2-study`: grey-green eyes, silver earrings, and clothes that come off.
It uses the same 22-node rig and the same five in-place clips as the other
three. The mesh is a procedural interpretation of the supplied references; it
does not reproduce their cinematic render quality. No reference photograph is
packaged or fetched by the runtime.

She is a character rather than one sculpted outfit. The asset carries a bare
body cut into the regions a garment may cover — `torso`, `upper_arms`,
`lower_arms`, `hips`, `upper_legs`, `lower_legs`, `feet` — plus `head` and
`hands`, which nothing may hide: a body that could lose its own face to a
change of clothes is not the same body afterwards. Every body region and every
wearable is its own glTF mesh node bound to the same skin, so **changing an
outfit is a visibility change on a skeleton that is already standing there**,
never a second character fetched and swapped in. Identity and wardrobe cannot
come apart, because there is one skeleton, one bind pose and one set of clips
for all of them.

Twelve items ship across seven slots: two hairstyles, two tops, two bottoms,
one dress, two hoodies, two pairs of shoes and one accessory. Covering is
visibility and never geometry — a garment hides the region it encloses and
unequipping it restores exactly what was there, so no sequence of changes is
destructive. A short sleeve does not enclose the arm below its hem, so the arm
regions stay published for a long-sleeved item; the hoodies are the first to
hide them. A hoodie is worn over any top and encloses it, because covering
hides body regions and never another garment.

`tools/avatars/dasha2/wardrobe.json` is the one table both sides read: the
asset build proves every item in it has geometry and that every routed node is
listed, and `packages/application` is checked against the same file in
`avatar-asset-contract.test.ts`. What a person can choose and what actually
exists therefore cannot drift apart. Slot compatibility lives there too — a
dress is the whole garment, so it is the same cloth as a top and a bottom
rather than a layer over them.

This model is served from `/avatars/0.5.0/`. Every earlier version it was
published under, 0.3.0 and 0.4.0, is rebuilt byte for byte from the items that
version carried (an item names the version it entered in `since`), so a client
still holding an earlier path never meets a 404 or different bytes. The original three retain
their immutable 0.1.0 URLs and bytes; the pinned hashes prove all of it. The picker
thumbnail is rasterized from the actual GLB, and so is a still per wardrobe
item — cropped to the item, on a body dressed the way this study is published,
so a picker never stands a swatch in for cloth nobody rendered. The asset has
170,097 vertices, 329,126 triangles and 12,305,544 bytes for the whole
wardrobe (0.3.0: 147,374, 286,310 and 10,567,624), which is less than Sky or
Dasha and still exceeds the draft's 6 MB target. Runtime WebGL deformation and physical phone performance have not been
visually measured for this model. Neither hair nor cloth simulation is
implemented: loose hair follows the head bone like the bun does.

How the aiaiaiai hoodies join this wardrobe — slot, regions, binding and what
is still undecided — is recorded in
[the hoodie compatibility gate](avatar-apparel-compatibility.md).

Identity contract 9 expands the persisted avatar catalog through migration 0008. It preserves existing choices, owned identities and provider links, and
is idempotent on reopen. Deploy identity contract 9 before a Web package
requiring it. This migration does not reset the identity database.

## Build and verification

Use Python 3.12 and the pinned requirements:

```sh
python -m pip install -r tools/avatars/requirements.txt
sh tools/avatars/build.sh
python tools/avatars/test_rig.py
```

`python tools/avatars/preview.py --thumbnails deploy/web/avatars/0.1.0` writes
the still each study shows in the picker; the build does this after exporting
the GLBs, and the hashes are pinned like every other output. Adding
`--wardrobe` also writes one still per wardrobe item of a modular study, each
resolved under the same compatibility rule the runtime enforces — so a still
of a dress is never a dress drawn over the separates it replaces.

`python tools/avatars/preview.py sheet.png` rasterises the exported studies to a
single PNG — front and three-quarter views, flat-shaded from the material
palette — so a change can be looked at without a device or a scene editor. It is
a check on geometry, not the runtime renderer, and not a substitute for Blender.

Outputs live in `deploy/web/avatars/0.1.0/`. Generated GLBs and manifests are
excluded from Git; reproducible sources and SHA-256 expectations are versioned.
CI generates and validates them once, then passes the verified assets to deploy
validation. Release packaging reproduces the same hashes. A geometry, rig,
material or clip change after publication requires a new asset version/path.

The runtime serves `/avatars/0.1.0/{modelId}.glb` — `sky-study`, `dasha-study`
and `kai-study` — and `/avatars/0.5.0/dasha-v2-study.glb` (0.3.0 and 0.4.0 still served), from its own static
origin,
independently of the selected Web host, with immutable caching and real 404s.
No decoder, texture, animation, photograph or reference image is downloaded from
an external origin. Source archives were provided by the user; their existing
artistic-study descriptions are retained in the generators.

Tests reconstruct global bind matrices and prove inverse-bind cancellation,
normalized weights, valid indices, rigid-part binding, unchanged geometry counts,
identical cross-model rotation tracks and clip endpoints — the last across all
four studies, so choosing a body never changes how it moves. These checks do not
substitute for Blender inspection or measurements on a physical phone.

## Performance evidence

| Model | Vertices | Triangles | Material primitives |
| ----- | -------: | --------: | ------------------: |
| Sky   |  160,341 |   314,792 |                  23 |
| Dasha |  175,410 |   345,530 |                  21 |

Uncompressed rigged assets are approximately **11.5 MB and 12.6 MB**, exceeding
the draft's 6 MB transfer target. Skin attributes and normals add bytes; retaining
geometry does not make the original static transfer estimate valid. Manifests
record exact bytes and hashes. Double-sided materials are unchanged.

The draft's 8 avatars / 30 fps mobile and 32 / 60 fps desktop remain unmeasured
targets. Do not enable a crowd by default or describe these studies as production
LODs. Device benchmarks, deformation review, LOD and compression decisions remain
tracked in [#95](https://github.com/nilx-one/web/issues/95).

Delivery: [asset pipeline #93](https://github.com/nilx-one/web/issues/93),
[local render integration #94](https://github.com/nilx-one/web/issues/94).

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

© 2026 aiaiaiai · aiaiaiai.org

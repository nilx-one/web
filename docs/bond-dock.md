# Bond Dock

The Dock shows two identities and which of them is at the wheel: the Bond, and
the Avaia that Bond owns. The Bond is always the first card and the Avaia the
second, whoever drives, so a person never has to look for either. The driver's
card is lit, and the arrow on the seam between the two points from the driver to
whoever watches. Nothing here writes shared-world state — the wheel is
presentation, and the arrow shows a camera, never a Relationship.

## What each card does

**The identity at the wheel.** Activating it brings the world to that identity:
the camera moves to the closest scale the map policy allows, over where that
identity's body stands. For the Bond that is the observation the host already
provides; for an Avaia that walked off it is where the Avaia is now, never its
Bond's position. A camera centred on a coordinate is presentation, never
evidence of presence, and with no observation there is nothing to focus, so the
control is inert rather than misleading.

**The identity spectating.** Activating it hands the wheel over. The light and
the arrow change sides, the body leaving settles and the body arriving comes out
onto the world, and the camera comes in far enough to see that happen — the
scale a body is drawn from, or wherever the person already was if that is
closer.

The wheel changes hands whatever this device can run. Taking it decides which
body the world draws, and a device that can load no model is still a device its
owner watches the world from. Where a runtime could be fetched and this host can
fetch one, taking the wheel is also what asks for it: one gesture, and what a
device fetches to serve it is not a second decision.

The Bond reads "driving" while it drives and "spectate" while its Avaia does.
That is what spectating means here: watching a world someone else is moving
through. While the Avaia walks at the wheel, its card says so in place of its
role.

Each card carries its identity's level and how far it is to the next one, on
that identity's own curve — see [progression](progression.md). An Avaia nobody
has configured has earned nothing yet, so its card shows no level.

The world opens with the Avaia at the wheel and the Bond spectating — unless
the Avaia has never been configured. An unconfigured Avaia is nobody to
spectate, so a fresh Bond opens driving itself, and the Avaia's card opens
[Avaia setup](avaia-setup.md) rather than taking the wheel; it asks this device
for no runtime either. The opening seat is decided once, when the
configuration is first read, and configuring the Avaia afterwards does not
move the wheel. Opening anywhere is presentation only: nothing is fetched
until a person hands the Avaia the wheel with a gesture of their own. An Avaia at the wheel walks where its
owner taps and goes to see what its owner walked past — see
[Avaia walks the world](avaia-walk.md).

## Avaia availability

An Avaia that is not driving states what this device can do about its runtime:

```text
ready        the runtime is loaded and can take the wheel
preparing    the runtime is being fetched or warmed up
download     this device can fetch it, and activating the Dock starts that
unavailable  there is nothing to download, or this device cannot run it
```

No Avaia runtime is published yet, so every host answers `unavailable` — which
is the truth rather than a placeholder: there is nothing to fetch. The other
states exist so the Dock already knows how to say what it will be able to say,
and a host that cannot fetch a runtime never offers a download it could not
perform. WebLLM support is a device capability, not a preference: a device
without accelerated graphics reports `unavailable` even once a runtime exists.

## Configuration on the card

Configuration and runtime are read apart. The role beside the Avaia's address
says `unconfigured` when that is what the identity service stored, whatever this
device could run, and an Avaia that was configured stays configured on a device
that can run nothing; the status dot keeps stating the runtime, because that is
what a dot about a runtime is for.

A client whose identity service has not reached contract 8 reads no profile at
all, states no configuration, and keeps exactly the Dock described above.

## The Dock's own screen

Under the pair, in this order:

- **Avaia's state** — its hunger and energy as Core last counted them, what they
  make it do now, and the map cell it stands in. Core counts them while the
  Avaia is at the wheel, so before that the gauges are empty and the card says
  why. A number nobody counted is a dash, never a guess;
- **Sessions and devices** — this session, then the services attached to the
  Bond, then the ones that could be, three at most. This client is told nothing
  about the Bond's other sessions, so it lists none;
- **Quick actions** — the World tab, the inventory, xPing and 0xda-market. What
  this host cannot do is left out, not shown dead.

A shelf's title opens the screen that holds all of it. The pictures on the
screen — the Bond's ring, the Avaia's portrait, the piece of the world beside
the gauges — are decoration: none of them claims to show a live view.

## Navigation

Each card's chevron opens who that identity is, whoever is at the wheel: the
Bond's is a real link to `/identity`, the Avaia's opens
[Avaia setup](avaia-setup.md). Its accessible name says what it would open —
**Edit** and the address — rather than exposing a bare "edit" to assistive
technology. An Avaia nobody has configured has one thing to offer, so its whole
card is one **Set up** control and the chevron on it only points the way.

Configuring is not driving: opening it changes no seat and moves no camera.

The navigation under the Dock, the Dock's header and the folded Dock belong to
the shell — see [Web UI Shell](web-ui-shell.md).

## One window, two screens

A screen change inside the Dock is a from-to pair rather than a replacement. The
screen being left and the screen being entered are both on the surface for the
length of the move: forward arrives from the trailing edge while the previous
screen recedes, back reverses exactly that, and the window travels between the
two heights, so the Dock grows or shrinks into its next screen instead of
jumping to it. It is the platform idiom iOS made familiar, which is the point —
a person reads the direction before they read the screen.

Direction is told, never guessed from a screen's name. The window is given the
screen it presents and how deep that screen sits; deeper is forward, shallower
is back. The Dock's home is the ground, and the navigation's screens are its
peers, each a little to the right of the last. A route is one step in, and a
screen opened from it is another.

The screen being left is `aria-hidden` and `inert` while it leaves, so it is out
of reach of both a pointer and assistive technology. Two cases arrive settled
with no move at all: a window with no measurable layout — a test environment, or
a Dock that is not being painted — and a person who asked for reduced motion.
Nothing in the move touches the persistent world; the map is never animated or
remounted by a Dock navigation, and no view transition is taken over the
document to achieve it.

## A screen's header

A screen the Dock opens has a header of its own, and the Dock's folds away for
as long as that screen shows. It stays fixed while only the body under it
scrolls. The small eyebrow says what the screen belongs to — `Owned Avaia`,
`Settings` — and the line under it names the screen: the Avaia's address,
`Graphics`, the Bond's pub_dress. The navigation's own screens stand alone, with
no eyebrow. Once a section's title has scrolled up past the header, that
section's name takes over the same line, and back at the top the screen's name
returns. The name is said once, in the header, never again as a large title in
the body.

The way back is the control a phone reaches for most, so it keeps a full touch
target even where its drawn circle shrinks.

Leaving the 3D model editor is the same as cancelling it: nothing in it is kept
until Save. Cancel says so on its face. The way back is navigation, so when a
person has actually changed the model since the editor opened, it asks once —
keep editing, or discard — and focuses on keeping. Asked again, back leaves. A
draft only looked at leaves at once.

© 2026 aiaiaiai · aiaiaiai.org

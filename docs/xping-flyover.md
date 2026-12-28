# xPing flyover

The contract is core's [xPing flyover](https://github.com/nilx-one/core/blob/master/docs/xping-flyover.md):
what starts it, where it goes and what it may never do. This page is how
Web carries it out (`features/flyover`).

## Starting

`useFlyover(renderer, ready).start({ from, to })` starts a flight: `from` is
where the Bond and its Avaia stand, `to` the business station the
subscription concerns. Only Agreed in the Exclusive or Special subscription
cutscene may call it. The courier offer in Settings calls this same hook
after Core's `courier_destination` has chosen a BusinessPoint. On a runtime
without that export, the built-in Kyiv catalog's explicit preview chooses
instead; malformed Core output and other failures stay failures. External
directories without a preview report route unavailability.

## Courier integration

The offer, activity stack and nearest-destination selection are separate
from this flight engine. They reuse #452's camera controls, #453's drone
and route renderer, and #454's route and motion. There is no second drone
flight or straight-line animation in the courier feature.

`progress` reports the actual route's remaining duration and current point.
Only `arrivedAt`, emitted by the flight reaching its end, enables the
activity's completion mark. Choosing the destination yields no estimate:
nothing but the flight drives the visible progress or completion. Leaving clears progress
without reporting success. During route loading (and the static reduced
motion preview), no arrival is inferred from elapsed wall-clock time.

The activity row tells progress as xPing's ground distance to the
destination, named by the BusinessPoint's localized display name ("150 m to
0xda-market Golden Gate"), rounded up to whole 50 m steps beyond 200 m, 10 m steps between
50 and 200 m, and whole metres within 50 m. It stays legible on short routes
without showing raw frame-to-frame fractional noise.

While expanded the Dock and its navigation stand down. The bottom of the screen
is the activity row (distance and **↗ xPing**), with the steering right above
it; the location and camera controls return when collapsed or finished.

**Collapse** releases the camera, Dock and controls while xPing keeps
flying (including the homeward leg). **↗ xPing** on the activity row, or
tapping the drone, expands it again from its current position. **Cancel**
asks "Cancel the flight?" with Yes/No; No (or Escape) dismisses that dialog
without stopping the flight. The action row sits in the top corner and
toasts below the action row. A collapsed flight never restores a stale
camera upon finishing, and expanding captures the latest world camera as
its new restoration target.

Only the flying xPing takes taps, and only while it flies: the renderer
hit-tests a drone just when something has subscribed to that drone's id.
The offer drone parked on the Bond and the hint drones beside it leave
Bond and Avaia their taps. The offer is a viewport-safe native dialog
over the current world shot: neither opening nor declining it stages or
restores the camera. Only explicit Send xPing starts the actual flight,
whose hook owns the camera and its eventual restoration.

Activity overview temporarily releases the chase camera with
`setFollowing(false)` but does not stop the flight or compute another route.
Selecting xPing restores the chase. The courier and cell-opening activities
remain peers even while Avaia's travel prompt is shown.

Commerce is deferred: neither arrival nor agreement grants a subscription.
The default Kyiv map can dispatch to its author-seeded pins without commerce.
A verified business directory remains separate from these game destinations;
see [the catalog and its sources](market-points.md).

## Flight loot rendering and feedback (not entitlement issuance)

The proposed [flight-loot contract](https://github.com/nilx-one/0x1/blob/master/documents/product-direction/xping-flight-loot.md) owns the future game rules. Web now accepts **optional externally supplied** `FlyoverRequest.loot` placements and `onLootCollected` for local collision reports. **No producer is enabled by default**: the existing courier does not invent loot, award XP/Seeds or issue Exclusive vouchers. A caller must provide real drop authorization and its own validated receipt flow before shipping a reward-bearing experience.

When supplied, loot is rendered as world-anchored 3D models in the existing avatar/drone custom layer, in the same terrain-aware coordinate system as xPing. Each shape is visible at least 150 m ahead (5 seconds at 30 m/s, expanded with forcing speed); full rarity emission starts in the last 30 m at normal path speed. The collection test sweeps xPing's actual 3D path through the item volume, not through its screen projection. The flight reports each local collision once. Such a report is **not** a service-issued reward: a future adapter must validate and issue it separately. The callback must never be used to grant a subscription locally.

The 3D layer now draws up to **two active laser beams** from xPing to the
nearest eligible pickups within 45 m. Beams track the objects and drone in the
same local metre frame as the flight; acquiring a new target plays the
`loot-lock` sound cue through the host. At a real swept contact, its shape
moves toward the drone over 250 ms (cosmetic tractor intake), without changing
the location or reward state. The separate `loot-pickup` cue plays once per
collection frame. No object is awarded by a laser lock or animation.
An on-screen xPing caption for Rare, Special and Exclusive discoveries is
localized (English, Ukrainian and Russian), rate-limited and does not take over
the steering surface. Drop frequencies remain Core/service-owned as described
in the protocol contract: target 3–4 Common/Uncommon/Rare spawns per kilometre
in total, Exclusive about one per 100 km on average, with the gift balloon's
0.33% per-kilometre chance a subset of Exclusive opportunities.

After local contact, capable clients produce a single light haptic per simulation tick (Telegram Mini App `HapticFeedback`, then optional Web Vibration API); iOS Safari may have no usable API. xPing's halo keeps the highest rarity locally collected **for the current flight**, surviving the return leg but never upgrading account entitlement. A reduced-motion flight keeps its existing static preview and issues no synthetic pick-up. Aborted flights and detached renderers clear remaining props.

## Route

Before the flight, the roads in a box around both ends (400 m of margin) are
read with `preloadRoads` and joined into the light road graph Avaia walks.
`planFlyoverRoute` routes on it from end to end, joining each end within
250 m; without a path it is the straight line. The route is drawn with
`setRoute`, a dash-dot line, and cleared when the flight ends.

## Flight

`flyover-flight.ts` is pure and deterministic. xPing flies the route at
30 m/s on a local metric plane, its corners rounded so it banks through
turns. Five lanes, 14 m apart, lie across the route, its own in the middle.
Every frame it reads the roofs 110 m ahead in each lane (`obstaclesWithin`,
refreshed every 250 ms):

- Its height follows how built up the ground ahead is, from 14 m over open
  ground to 34 m over dense blocks, and clears any roof in its lane by 7 m.
- A roof it would need more than 60 m to clear sends it to the nearest free
  lane, nearer the route on a tie. Once the building is behind it, the
  route pulls it back.
- A lane change is a stiff spring, a climb a brisk one, a descent a glide.
  It banks by its real turn rate (up to 38°) and leans its nose into speed.

At the wheel, a sideways swipe, ←/→, `A`/`D` or the ◀ ▶ buttons step it
one lane aside, at most two either way. The step holds for 1.4 s, then the
route pulls it back. Steering into a building it cannot clear still goes
around it. Escape collapses the expanded flight (or dismisses the cancellation
confirmation), and steering is disabled while collapsed. Confirmed Cancel
ends the flight on either leg.

## Camera and ending

While it flies, the world's own camera stands down (Follow, Isometric and
Free, and the mode panel). It takes off beside the Bond for 1.4 s, then the
chase camera follows from behind at pitch 60°, a little ahead of xPing and
swinging round to its heading, wider the higher it flies. At the station
it hovers for 2 s; then the drone and the route are removed and the camera
eases back to where it was. With reduced motion the route and both ends
are one still view, xPing at the station, until the person leaves.

Presentation only: no body moves and nothing is recorded.

## Forcing and the way back

The steering row holds **push to force** between ◀ and ▶, with a **solid**
button labelled **Energy** (not flight progress), whose background changes continuously from yellow at full energy
through orange to red at empty energy. The numeric percentage stays visible;
no lightning pictogram or partially filled gauge is drawn. "Collapse" releases
the chase camera while flight continues; "Cancel" is a separate, visually
distinct action requiring confirmation. While force is held, and the engine
allows it, xPing
builds up over three seconds (`FLYOVER_FORCE_RAMP_MS`) to 3× its speed,
xPing's top of 90 m/s, and twice its height, and flies straight at the
destination: the drawn route becomes that straight line. Let go, it slows back down over the same three
seconds and joins the road route where it is nearest, the offset pulled back
in like a lane step. The drone smokes and sparks more as the engine empties.

Above its 30 m/s cruise the air gathers ahead of xPing into clots, rings
shed from its nose back past its body. They grow with its speed (the
renderer's `speedMps`): one thin clot just past cruise, up to four, wider,
denser and trailing further, at its 90 m/s top. They fade as it slows back
down, and reduced motion draws none.

At speeds above cruise the existing forcing engine also lights twin blue-white
exhaust jets and world-space speed streaks. Both length and trail density grow
with the measured speed, then fade as xPing slows back to cruise. The expanded
chase camera looks farther ahead and widens with `FlightState.boost`; this
visual framing does not affect travel, engine state or the route. Collapsing
the flight or entering activity overview continues to release the camera to
the world. Reduced-motion mode suppresses these moving effects.

The intended effect combines street-racing nitrous acceleration with a
strained spacecraft engine. Behind the cold blue-white speed jets, xPing's
rear vents glow warm amber-to-red as forcing speed and spent engine energy
increase. A worn engine visibly shudders, puffs and sputters more under load.
These are deterministic visual effects derived from `speedMps` and Core's
missing-energy fraction (`wear`), not a temperature meter, a second energy
pool, or an additional failure trigger. At cruise or with reduced motion they
switch off; the existing wear-based smoke remains separate from the boost.

Forcing is counted as it happens and told to the identity service a second at
a time (`features/xping/xping-forcing.ts`); the service runs Core's rules. On
empty, two more seconds of forcing break the engine: the report that crosses
it is sent at once, the service records the breakdown at its own clock, and
the flight is called off ("xPing broke down · flight called off"). A broken
engine keeps xPing in its dock: the offer says so until it mends or is
repaired.

After hovering at the station xPing always flies back to where it set off,
along the same roads and never forced; only then does the world get its
camera back if the flight is still expanded. If collapsed, the world
retains the camera already in use. The activity row tells the way back as the distance to the start.

## Engine, smoke and repair

xPing's engine is Core's rules (`docs/xping-engine.md` in core), stored by the
identity service at its own clock (`/api/v1/identity/xping/engine`). The
Dock has an **xPing** screen, behind its quick action: the engine's energy and
smoke, when it is full again or, broken, when it mends itself, and a repair
priced by Core (50 Seed ₴€£ for an empty or broken engine, 25 for half).

A repair runs inside the owner's inventory queue (`features/xping`): read the
engine and the service's clock, let Core's `xping_repair` price it against the
inventory, have the service record it on exactly that engine state, and only
then store the inventory. A refusal (`stale`, `underpaid`, not enough Seeds)
stores nothing. Every Bond is given 10,000 starter Seed ₴€£ once, by Identity's
wallet; the browser no longer asks Core's local `grant_starter_seeds`.

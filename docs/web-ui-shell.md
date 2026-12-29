# 0x1 Web UI Shell

The Web client is a persistent world with minimal application chrome floating
over it. The world is the environment, not a screen the client navigates to.

This document is the layout contract. It is presentation architecture only: it
never defines Bond, Relationship, BondChain, or any other protocol truth.

## Layers

```text
  compact, regular                       wide
┌─────────────────────┐   ┌─────────────────────────────────────┐
│         ┌─────────┐ │   │ ┌───────────────┐       ┌─────────┐ │
│         │ toast 1 │ │   │ │     DOCK      │       │ toast 1 │ │
│         ├─────────┤ │   │ │  grows ↑ if   │       ├─────────┤ │
│         │ toast 2 │ │   │ │    needed     │       │ toast 2 │ │
│         └─────────┘ │   │ │               │       └─────────┘ │
│        WORLD        │   │ │               │                   │
│ map / spatial field │   │ │               │       WORLD       │
│ ┌─────────────────┐ │   │ │               │ map / spatial     │
│ │      DOCK       │ │   │ │               │ field             │
│ │ grows ↑ if need │ │   │ │               │                   │
│ └─────────────────┘ │   │ └───────────────┘                   │
│ ┌─────────────────┐ │   │ ┌───────────────┐                   │
│ │   NAVIGATION    │ │   │ │  NAVIGATION   │                   │
│ └─────────────────┘ │   │ └───────────────┘                   │
└─────────────────────┘   └─────────────────────────────────────┘
                     ↑ bottom safe area
```

There is no bar across the top. `AppShell` composes four viewport-anchored
layers, back to front:

| Layer       | Anchor             | Owns                                                |
| ----------- | ------------------ | --------------------------------------------------- |
| world       | fills the viewport | the map surface and its presentation shade          |
| bottom      | bottom safe area   | the navigation, and above it the Dock with its name |
| toast stack | top right          | transient feedback                                  |
| overlay     | fills the viewport | announcements, popovers                             |

A decorative frame may be traced along the viewport's edge above all of them.
It takes no input.

Invariants the shell guarantees at every supported size:

- the navigation's lower edge stays attached to the bottom safe area, the Dock
  stands on it, and content growth moves the Dock's upper edge only;
- the toast stack is anchored top right, clear of the safe area, and never
  repositions the Dock or lives inside it;
- the Dock leaves a strip of world above it, tall enough for one notice; on a
  wide viewport it stands in the left corner instead and leaves the right side
  of the world free all the way down;
- the world persists behind every overlay and is never displaced by chrome;
- the map's credits stay in view beside the Dock, never under it.

`tests/architecture/shell-layout-contract.test.ts` asserts these against the
stylesheet, so a later change cannot quietly drop one.

## Short viewports

The bottom layer publishes its measured height as `--shell-bottom-height`, so
the toast stack's ceiling is exact rather than a guess. When room runs out, the
order of concession is: reduce toast density (a notice keeps its title and drops
its detail), then constrain and scroll the stack, then let the Dock scroll
internally. The navigation never leaves its anchor, and a toast is never moved
into the Dock.

A person who wants the whole world folds the Dock away: by its handle, by
pulling it down, or with **Map** in the navigation. Only the navigation stays,
and **Dock** in it brings the Dock back. Folding leaves whatever screen was
open, so like every other way out it asks once before it throws away something
a person actually changed.

## Navigation

Routes stay canonical at every width; only their presentation changes.

| Route       | Surface                                             |
| ----------- | --------------------------------------------------- |
| `/`         | the world with the pair in the Dock                 |
| `/identity` | the Bond profile, its edit state, and host bindings |
| `/settings` | application settings, such as interface appearance  |

`/map` remains a renderer diagnostic surface. The map is the world, so **Map**
in the navigation is no route: it folds the Dock and leaves the world alone on
the screen.

The navigation is the same at every width. It stands under the Dock whatever
the Dock is showing, so one press leads home from anywhere:

| Tab      | Leads to                                                       |
| -------- | -------------------------------------------------------------- |
| Dock     | the Dock's own screen: the pair, the Avaia's state, shortcuts  |
| Map      | the world alone, with the Dock folded                          |
| World    | what the Avaia knows of the world: places, landmarks, finds    |
| Actions  | everything a person can do from here, each said in full        |
| Business | the Bond's organizations, only on a host that can tell of them |

World, Actions and Business are screens of the Dock, not routes: the address
stays `/`. A screen opened from a tab keeps that tab lit and returns to it.

Settings and the notices are in the Dock's own header, and `/identity` opens
from the Bond's card. The gear and the card's chevron are real links, so the
address bar, a middle click and the context menu stay honest.

| Presentation | Width      | The Dock                                         |
| ------------ | ---------- | ------------------------------------------------ |
| wide         | ≥ 1024px   | 30rem in the left corner, the world on its right |
| regular      | 600–1023px | 30rem in the middle of the lower edge            |
| compact      | ≤ 599px    | the full width, between the shell's gutters      |

## Appearance

Light, dark, and auto are one presentation state for the whole interface, not a
map setting. `auto` follows the host's own colour scheme, which is the device's
answer in a browser and the client's answer inside Telegram or Discord; `light`
and `dark` are a standing choice that outlives whatever the device says. It is
local interface state, stored on the device, and it never becomes Bond,
Relationship, or shared Core state.

Two rules keep it from flickering or changing under a person mid-session:

- **Dark is only ever entered on evidence** — a stored choice, or a device that
  asks for it. A question that cannot be answered resolves light, so a client
  that has read neither never opens black.
- **The appearance is resolved once and stamped once**, as `data-appearance` on
  the document root. Every surface reads that attribute instead of resolving the
  question again, so the sign-in surface and the world are always the same
  colour and passing the login cannot change it by itself.

The resolution runs in an inline script in each host document, before the first
paint, and the application re-applies the same resolution once React owns the
document. The map renderer is told the appearance before it is mounted, so its
first style request is already the right variant rather than a light map that
swaps to dark.

The Dock, its navigation and the notices are smoked glass in both appearances:
the light one lets more of the day through, the dark one less. Their tokens live
in `features/dock/dock-glass.css`, so every screen on the Dock reads the same
material, and the signed-in world, a business's own page and the signed-out page
read the same one.

## The signed-out page

A person without a session meets one pane of that glass over an evening river
city: `features/identity/sign-in-stage.tsx` is the page, `sign-in.css` what is
written on the pane. Everything before the world is said there: the ways in, the
forms, the choice of a body, and moving a Bond to aiaiaiai.

- **Gold is the way in**, never two at once; every other action is cyan. While
  the password form is unfolded the gold is its own, and "Sign in with aiaiaiai"
  waits in cyan. Where aiaiaiai signs people in, the title stays "Sign in to 0x1" whatever the
  unfolded password form under it is asking for.
- **The city follows the language**, as on the aiaiaiai sign-in page that comes
  next: Kyiv for Ukrainian and English, Saint Petersburg for Russian. The light
  appearance is the end of the sunset, the dark one the same river an hour
  later; both are the same pictures.
- **Nobody waits in the evening.** Until the host has answered who is here, the
  page keeps the ground it was opened with, so a signed-in person never sees the
  scene flash by on the way to the world.
- **A failed Core is said everywhere.** Inside Telegram, Discord and a native
  host the footer and the runtime line are left out, except when the runtime is
  blocked: the frame around the page cannot know that.
- **The scene is decoration.** It is hidden from assistive technology, and the
  Avaia beside the pane only mirrors what the page already says in words: she
  minds an error, and shuts her eyes while a password is shown.
- While the page stands, it tints the host's own bar with its sky
  (`coverGround`) and gives the interface's colour back when it leaves.

The pictures are in `packages/product-app/src/assets/sign-in`; its `README.md`
says where they come from and how to replace one.

## Ownership

- the navigation owns where a person is; it never owns the toast stack, Bond
  state, or the world's lifecycle;
- the Dock owns contextual interaction. Settings are reached from its header and
  open as a screen of their own, never from inside the Bond's card: a settings
  control there would make the Bond appear to own application state;
- the line under the Dock's name is the system status: the connection as the
  browser reports it, Core as the runtime reports it, and the sync as the
  identity service last answered. It repeats answers and never hopes for one: a
  host with no such service says the world is ready, not that it is synced;
- renderer status ("Loading map", "Map unavailable") is transient feedback and
  joins the toast stack. What was said and not yet put away waits behind the
  bell;
- the host, the Core contract and the runtime's state are facts about this
  client, and Settings → About 0x1 says them.

Host adapters may pass host-specific actions, such as signing out, which
Settings → Security offers. They must not fork the canonical routes or redefine
these layout semantics.

<!-- © 2026 aiaiaiai · aiaiaiai.org -->

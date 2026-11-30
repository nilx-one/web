# Identity Service

The identity service owns native Web credentials, browser sessions, remembered-Bond
hints and legacy recovery material. New registrations require only a username and password. A user can register and sign
in with only an exact, case-sensitive `pub_dress` and password. Provider
adapters remain isolated for later optional bindings.

The service is an adapter, not protocol authority. Canonical `pub_dress` validation comes from a pinned `nilx-one/core` contract; provider identity, messenger transport, persistence, and provider verification stay outside `nilx-one/0x1`.

Provider accounts are namespaced as `(provider, provider_subject)`. Telegram and Discord IDs therefore never collide merely because their numeric values happen to match. The storage model also permits multiple provider bindings to point at one identity when an explicit account-linking flow is introduced; this PR does not invent such a link without proof from both sides.

## Ecosystem role

This service is the identity authority of the aiaiaiai ecosystem: 0x1, Prism
and every client rely on it for who a person is, and no other service writes
people, provider bindings, credentials or sessions. The full design, including
the stable `subject_id`, signed tokens, SQLite with continuous off-site
replication and the migration phases, is
[ECO-0001: Shared identity and connected providers](https://github.com/aiaiaiai-org/.github/blob/main/ecosystem/identity/DESIGN.md).
It and its machine-readable version are maintained only there.

## Native Web API

- `POST /api/v1/identity/resolve` resolves an exact public `pub_dress` candidate.
- `GET /api/v1/auth/native/context` returns authenticated, remembered, or anonymous context.
- `POST /api/v1/auth/native/registration` atomically claims an address, activates its password and returns an authenticated session (contract 14); no recovery material is generated.
- `POST /api/v1/auth/native/recovery/acknowledgement` finishes legacy registrations that already received a challenge.
- `POST /api/v1/auth/native/session` verifies a password and creates a session.
- `POST /api/v1/auth/native/recovery` rotates the password and recovery key after valid recovery proof.
- `POST /api/v1/auth/native/logout` revokes the active session.
- `POST /api/v1/auth/native/remembered/forget` removes only the remembered hint.

Registration requires an `Idempotency-Key`. State-changing endpoints require
the same-origin `X-0x1-CSRF: 1` header. Session and remembered-Bond cookies
are Secure, HttpOnly, SameSite=Lax; the signed remembered hint is never accepted
as authentication.

Passwords contain 8–128 Unicode scalar values after NFC normalization. Leading
or trailing whitespace and control/line-separator characters are rejected;
ordinary spaces inside the password remain valid. The service blocks known
compromised values and stores versioned Argon2id verifiers with 19 MiB memory,
two iterations, and one lane. Authentication uses generic failures, a dummy
hash path, and source/address/global rate limits.

## Inactive provider adapters

- Telegram and Discord code remains buildable for later binding work.
- The Web surface renders both provider controls as visible but disabled.
- No Telegram Mini App or Discord Activity route is published in phase 0.

The bot does not accept a `pub_dress` candidate as chat text. Telegram chat is an entry point, not a second registration implementation.

## Provider API

- `GET /api/v1/identity` returns the registered public identity projection for the authenticated provider account.
- `GET /api/v1/identity/availability?discriminator=0&slug=sky` checks exact, case-sensitive availability for the authenticated provider without reserving the address.
- `POST /api/v1/identity/registration` accepts `{"discriminator":"0","slug":"sky"}` and registers `0x0sky`.
- `GET /api/v1/auth/discord/config` exposes only the public Discord application/client ID required by the Activity SDK.
- `POST /api/v1/auth/discord/token` exchanges a Discord Activity authorization code server-side; the Discord client secret never reaches JavaScript.
- `GET /health` reports process health without identity state.

Telegram identity requests use `Authorization: tma <Telegram.WebApp.initData>`. The service verifies the Telegram HMAC, rejects duplicate fields, enforces a bounded `auth_date`, and derives the provider subject only from the verified `user` object.

Discord identity requests use `Authorization: discord <access_token>`. The Activity obtains its authorization code through Discord's Embedded App SDK, exchanges that code through the server endpoint, and then the identity service resolves the provider subject from Discord's authenticated `/users/@me` response. A collision response never discloses another provider binding.

Availability is advisory. The database insert remains the only collision boundary, so a client must still handle a candidate becoming unavailable between the check and registration.

## aiaiaiai Identity issuer (`auth.aiaiaiai.org`)

Contract 17. This service is also the issuer every product signs people in
through, on one origin, so a password manager keeps one credential for all
of them ([unified auth](../../docs/unified-auth.md)). It speaks OpenID
Connect: authorization code with PKCE (S256 only), a **pairwise** `sub` per
client (Core's `client_pairwise_subject`, never the private subject) and
`id_token`s signed with **EdDSA** (Ed25519).

- `GET /.well-known/openid-configuration` and `GET /.well-known/jwks.json`.
- `GET /authorize` renders the sign-in page on the server; it needs no
  JavaScript. The person names a `pub_dress`; an existing one asks for its
  password, a free one creates the account **with** a password. Only the
  issuer host (`Host` equal to `AIAIAIAI_ISSUER`'s) is served. An unknown
  client or an unregistered redirect URI stops on an error page and never
  redirects. The request travels through the page signed and bound to the
  browser by `__Host-aiaiaiai_authz`, so a form posted from elsewhere is
  refused. `__Host-aiaiaiai_bond` remembers the last address, as a hint only.
- `POST /token` authenticates the client (Basic or form secret, compared by
  SHA-256), spends the code on its first exchange right or wrong, checks the
  redirect URI and the PKCE verifier, and answers an `id_token` that lives
  five minutes. Codes live sixty seconds in process memory; a restart only
  makes the person sign in again. The `access_token` OIDC requires is
  accepted by nothing yet.

An unfinished Bond, one without an active password, cannot sign in here.
There is no issuer session yet: every product sign-in asks for the password.

Settings, all three or none: `AIAIAIAI_ISSUER` (https origin),
`AIAIAIAI_ISSUER_SIGNING_KEY` (base64url 32-byte Ed25519 seed, server-only)
and `AIAIAIAI_ISSUER_CLIENTS` (a JSON array of `client_id`, `name`, exact
`redirect_uris`, `secret_sha256`, and `pub_dress` to allow that scope).

### The 0x1 site as a client of AIS

Contract 19. 0x1 signs people in through AIS (`aiaiaiai-org/4x-ais`, at
`auth.aiaiaiai.org`) and reaches it only through Core: `PublicInfoService`
in `nilx-one/core` (`docs/ais-public-info.md`) forms the request, holds the
signed `__Host-0x1_aiaiaiai` transaction cookie, checks `state` and the
return path, exchanges the code, verifies the token, and attaches the 0x1
profile by the pairwise subject AIS issued to client `nilx-one`. The profile
and its sessions are tables in 0x1's one database (`DATABASE_URL`), never
in AIS's. `src/product_sign_in.rs` only forwards the query and `Cookie`
header, applies the redirect and `Set-Cookie` values, and adds CSRF and rate
limits:

- `GET /api/v1/auth/aiaiaiai/config` answers `{ "enabled", "issuer" }`.
- `GET /api/v1/auth/aiaiaiai/start?return=/path` redirects to AIS.
- `GET /api/v1/auth/aiaiaiai/callback` opens the product session
  `__Host-0x1_product` and returns to the path Core approved; a failure
  returns to `/?auth_error=` with Core's code. The transaction cookie is
  cleared either way.
- `GET /api/v1/product/session` answers `{ "profile" }` for the session's
  owner, or `401 product_session_required`.
- `POST /api/v1/product/session/sign-out` ends the session (CSRF).
- `POST /api/v1/product/experience` publishes the owner-asserted
  `{ "bond_xp", "avaia_xp" }` carry (CSRF, session). It awards nothing.
  From a session that is not the active client it answers
  `403 session_inactive`.
- `GET /api/v1/product/profiles/{profile_id}` is the public projection.

One product session per owner is the active client (Core
`docs/client-activation.md`). The callback labels the session from the
`User-Agent` with Core's `session_client_label` and passes the cookie the
browser already held to Core, which replaces it in the same step; signing
in again on the active client keeps it active. `src/product_activation.rs`
serves the handoff, each route one `PublicInfoRepository` call with the
session cookie's digest; Core decides every state, step, percentage,
deadline and part:

- `GET /api/v1/session/activation` answers the caller's state.
- `POST /api/v1/session/activation/requests` asks to become active (`201`).
- `POST …/requests/{id}/cancel`, `…/approve` and `…/decline`.
- `PUT …/requests/{id}/sync?offset=&total_bytes=` takes one raw part of
  up to 256 KiB; it and `PUT /api/v1/session/parked` are the only product
  routes above 1 KiB.
- `GET …/requests/{id}/sync?offset=` answers one part as
  `application/octet-stream`.
- `POST …/requests/{id}/complete` takes `{ "digest" }`.
- `PUT /api/v1/session/parked?offset=&total_bytes=` parks the active
  client's data, a raw part at a time, before it signs out.
- `GET /api/v1/session/parked?offset=` answers one part of the data parked
  for the owner, to the active client that keeps its state on its device;
  its state carries `parked` while there is some.
- `POST /api/v1/session/parked/ack` takes `{ "digest" }` once that client
  applied the data; a matching digest deletes it.

Writes need CSRF; a missing or unknown session answers
`401 provider_authentication_required`, and Core's refusals carry their own
code and status. The legacy `/api/v1/session/activation-requests…` routes
for native sessions are unchanged.

Every answer is `no-store`, and the only profile shape that leaves the
service is Core's allowlist: `profile_id`, `pub_dress` and `experience`.
The pairwise subject and issuer never do.

**An AIS sign-in does not open a native session.** `__Host-0x1_session`
names a Bond in the identity database, and matching a public address to one
would let whoever holds that name in AIS take the Bond. The routes that
still authenticate by the native session (wallet, awards, finds, Avaia,
Market visits) therefore do not yet accept a product session; they move
behind the product profile in later changes (`docs/identity-boundary.md`).
The earlier first-sight link through `aiaiaiai_accounts` is no longer
reachable from any route.

Settings: `AIAIAIAI_SIGN_IN_ISSUER`, an https origin, is the one setting and
it turns sign-in on. It is not a secret: 0x1 is a **public client** of AIS
(`SignInClientConfig::public`), so there is no client secret to generate,
store, seal or register. What binds a code to the client is PKCE and the exact
callback, `PUBLIC_ORIGIN` + `/api/v1/auth/aiaiaiai/callback`. 0x1 has one
database, so the product tables open in the same `DATABASE_URL`; no other
setting names a database. `AIAIAIAI_SIGN_IN_BACKCHANNEL` is only for reaching
`/token` and the keys somewhere other than the issuer origin. The client id
is always `nilx-one`: Core's product service accepts no other.

It is off until `AIAIAIAI_SIGN_IN_ISSUER` is set. To turn sign-in on for
production:

1. Register client `nilx-one` in AIS without `secret_sha256`, with
   `https://nilx.one/api/v1/auth/aiaiaiai/callback` as its redirect URI and
   `pub_dress` allowed (`aiaiaiai-org/4x-ais` `docs/runtime.md`).
2. Add `AIAIAIAI_SIGN_IN_ISSUER=https://auth.aiaiaiai.org` to the
   `nilxone-identity` contract's `runtime.environment` in
   `aiaiaiai-org/infra`. That is a reviewed, public setting, and the one
   switch.

Deploying AIS and the site's "Sign in" button are separate steps.

### Sign-in attempts and password changes

A sign-in while another client of the Bond is active asks that client at
once. It shows "a sign-in attempt from {device — place} was noticed", with
approve, decline and "not you?". An attempt nobody answered within fifteen
minutes stays on the active client as a missed attempt, with "it was me"
(`POST /api/v1/session/activation/missed/{id}/dismiss`) and "not you?". Core
owns all of it (`nilx-one/core` `docs/client-activation.md`); the host only
supplies the place and serves the routes.

- **Place.** `PRODUCT_PLACE_HEADERS=city-header,country-header` names the
  coarse location headers that the edge in front of this host sets, for
  example `cf-ipcity,cf-ipcountry` behind Cloudflare. Name only headers that
  edge overwrites on every request, because a browser can send any other
  header itself. Without the setting no place is shown. The setting is not a
  secret.
- **"Not you?"** leads to AIS's password change. `/api/v1/auth/aiaiaiai/config`
  answers its URL as `password_change_url`.
- **Password change.** AIS delivers a signed security event to
  `POST /api/v1/ais/events`. Core verifies it against the issuer's keys, with
  no shared secret, and ends every session of the person. Register
  `"events_uri":"https://nilx.one/api/v1/ais/events"` on the client in AIS
  (`aiaiaiai-org/4x-ais` `docs/runtime.md`).

### AIS Bonds

With AIS sign-in on (`AIAIAIAI_SIGN_IN_ISSUER`), a person's Bond comes from
their aiaiaiai Identity. There is no separate switch. They need legacy and
product tables in one SQLite store.

**New people.** The AIS callback gives a person's first sign-in its Bond before
any session exists. Core's `provision_new_bond` creates the human Bond at the
address AIS assigned and binds it to the profile in one transaction; a repeat
sign-in changes nothing. An address that already belongs to another Bond (a
legacy Bond, or one made for another AIS account) is **never linked by name**:
no Bond, no session, and the callback redirects to `/?auth_error=` with
`bond_address_taken` (owners of existing Bonds use the migration below),
`bond_address_missing` (the sign-in carried no usable address) or
`bond_unavailable` (storage).

**Existing Bonds.** The owner of a legacy Bond attaches an AIS identity:

- `POST /api/v1/auth/aiaiaiai/migrate/start` — `x-0x1-csrf: 1`, a fresh
  password-authenticated native `__Host-0x1_session`. Returns
  `{"authorization_url"}` and sets the handle `__Host-0x1_migration` plus
  Core's migration-only OIDC transaction cookie.
- the shared `/api/v1/auth/aiaiaiai/callback` hands a migration transaction
  to Core and redirects to `/?migration=confirm` (or `/?migration_error=…`).
- `POST /api/v1/auth/aiaiaiai/migrate/confirm` — `x-0x1-csrf: 1`, the
  explicit owner action. Core attaches the existing Bond atomically and
  revokes the legacy session; the response clears both cookies and points to
  an ordinary AIS sign-in, which restores the attached profile.

Nothing is matched by `pub_dress`. From then on native logins for an attached
Bond are refused.

**Playing.** Every route that resolves a Bond (`authenticated_bond`, the
identity read, the map and location control, speech, Avaia) also accepts the
AIS product session cookie `__Host-0x1_product` of an attached Bond, after a
native session or a Telegram/Discord proof. The Bond comes solely from Core's
durable `legacy_bond_bindings` link (`resolve_session_bond`); a product session
never mints a native session or cookie. The `active` flag is an early answer:
Core re-checks `active = 1` atomically at the wallet writes it guards.

## Bond roles and location modes

All hexadecimal prefixes `0`–`f` are available for new human registrations.
The shared form defaults to `0x0`. Roles are explicitly stored; choosing `0x0`
does not grant administrator rights. Existing explicit grants remain intact.
Human discriminators remain immutable after registration.

Human Bonds default to `user`; known stored roles are `user`, `admin`,
and `business`. Non-reserved roles remain assignable out of band, with no
public role-assignment API:

```sql
INSERT INTO bond_roles (pub_dress, role) VALUES ('0x1example', 'business')
ON CONFLICT(pub_dress) DO UPDATE SET role = excluded.role;
```

### Business stations

A `business` Bond keeps one stationed Avaia per shop. A station never walks:
it stands at its shop's point. It is not the Bond's own Avaia: that one stays
the single Avaia the owner creates, and owner-keyed reads never see a
station. A station leaves with its business.

A business names each station by a caption, kept as written. The station's
address is formed from it once by Core (`StationPubDress::from_caption`,
`docs/business-station.md` in nilx-one/core): the business's own full address,
`-`, then the caption's place transliterated, with no Avaia `ai` ending
(`"xda-market Золоті Ворота"` stations `0xda-market-zoloti-vorota`). This
service only stores what Core forms and allocates it in the global namespace.

A business is its own identity with many points on the map, one per shop,
and no single location of its own: it declares no `bond_locations` row. Its
public card (`GET /api/v1/identity/public`) lists every station it keeps
under `stations`; a person keeps none, and a person's location is never
public.

All of it is out of band, by the service binary against its own database:

```sh
identity-bot business register 0xda-market   # a business Bond, no sign-in yet
identity-bot business grant 0x1shop          # or make an existing Bond a business
identity-bot business station 0xda-market "xda-market Золоті Ворота" 30.5131 50.4489
identity-bot business station 0xda-market "xda-market Батьківщина-Мати" 30.5632 50.4265
```

`register` creates a human Bond with the `business` role and no credential or
provider; its owner signs in later through the ordinary paths. Stationing an
address the business already keeps restates its point (and caption).
`GET /api/v1/identity/stations` answers every station to anyone:
`{ "stations": [{ "pub_dress": "…", "owner_pub_dress": "…", "caption": "…", "coordinate": … }] }`.

`Bond.location` has two modes. Every role may use `live`: it is entered only by an explicit current-location share in the bot, where Telegram asks for the device location. The Mini App's background `POST /api/v1/location-control` only refreshes a location that is already `live` and answers `409` for a `manual` one. `manual` is a declared point and needs `admin`, whose rights are exactly those of `user` plus setting a manual location.

A Bond has exactly one location, whichever host it is set from. `GET /api/v1/location-control` answers it to every host: the Telegram Mini App with `initData`, the website with its `__Host-0x1_session` cookie, and the Discord Activity with `authorization: discord <access token>`. While the location is `manual`, each host stands the Bond at the declared point and never asks its device, so no host draws the same Bond a second time at its own position.

## pub_info

`pub_info` is the public, synced slice of a Bond's `.bnd`. Experience is what it holds: `bond_xp` and `avaia_xp`, one shared total each. Those totals are an owner assertion. The service stores and redistributes them. It does not price an action or attest that the play happened. Every experience object the service writes includes `"authority": "client"`. The client cannot choose that field; a body that tries to is refused.

- `GET /api/v1/identity/pub-info` returns `{ "experience": { "authority": "client", "bond_xp": 0, "avaia_xp": 0 } }` for the authenticated Bond. No stored row is zero.
- `POST /api/v1/identity/pub-info` accepts `{ "carry": { "bond_xp": 0, "avaia_xp": 0 }, "events": [{ "id": "xp:…", "earner": "bond", "amount": 30 }] }`. It requires the CSRF header and an active authenticated Bond. Carry only rises, to the greatest pre-sync total a device reports. An event id is an opaque `xp:` nonce; a repeat does not pay again, and an id that names a subject is refused. Carry is capped, and so is one event amount. The caps are abuse bounds on an untrusted number, not proof the award was earned. Idempotency and the rate limit are not that proof either.
- `POST /api/v1/identity/pub-info/awards` accepts `{ "awards": [{ "id": "xp:<43 base64url>", "parent": "xp:…" | null, "chain": "ch:…", "kind": "zone_walked", "earner": "bond", "tier": 5, "artifact_id": "art:…", "orb": 3 }] }` (R3 in `docs/avaia-outings.md`). The id is the award's commitment, an HMAC of a record that stays on the device. There is no amount: the service prices each award by its kind, earner and tier, and refuses a kind its earner cannot earn. An award is paid only on top of its chain's head, under the week's cap for its kind. Only a pick-up of tier 4 to 6 names a find, and it must: the service rolls the `artifact_id` itself, and the first Bond to pick it up claims it. Each award answers `accepted`, `duplicate`, `behind` (with the chain's `head`), `capped`, `already_yours`, `taken` or `too_many_chains`. Totals stay `authority: "client"`.
- `GET /api/v1/identity/finds/claims?buckets=ab,cd` answers `{ "epoch": 2961, "claims": [{ "sha": "…", "yours": true }] }`: this week's claims in up to sixteen sha buckets (the first byte, as two hex digits), each marked as this Bond's or not. It never names another Bond. Claims are deleted once their week is two weeks old.
- `POST /api/v1/identity/finds/spills` accepts `{ "artifact_id": "art:…" }` from an active Bond (CSRF header required) when a fog cell it opened holds that find: the service rolls the find itself, refuses one not of this week, and counts its orbs itself (5 to 30, Core's `orb_count`, `docs/orb-spills.md` in nilx-one/core). A find spills once a week; the answer is the spill, `{ "sha": "…", "count": 12, "expires_at_ms": …, "taken": [0, 3] }`, which lies for thirty minutes. The service stores the find's sha, the count and the expiry: never who spilled it or where.
- `GET /api/v1/identity/finds/spills?buckets=ab,cd` answers `{ "spills": [ … ] }`: the spills still lying in up to sixteen sha buckets, with the orbs already picked up. It names nobody.
- `GET /api/v1/identity/xping/engine` answers the Bond's server-owned xPing engine (`docs/xping-engine.md` in nilx-one/core) and its Core-calculated repair price. The returned `authority: "identity"` identifies the source of engine state; the old local inventory is not a wallet authority.
- `POST /api/v1/identity/xping/engine` (active Bond, CSRF required) takes `{ "op": "force", "forced_ms": n }` or `{ "op": "repaired", "expected": <state> }`. Force is priced by Core's energy contract; **repair is priced by Core on Identity's clock and debits the Bond's authoritative Identity seeds balance in the same SQLite transaction as the repair**. The `expected` engine state is checked under that lock, as is the active client session / absence of competing activation. Insufficient wallet balance returns `409 not_enough_seeds`; stale engine returns `409 stale_engine`; a superseded client cannot spend. A legacy `paid_seeds` request field is accepted but completely ignored, not a proof of payment. No local inventory write can pay for xPing. The completed response comes from Identity; a second identical repair cannot debit twice.
- An `orb_picked_up` award names its find (`artifact_id`) and which orb (`orb`), from either earner, and pays 10. Like a rare pick-up it is a claim: the first Bond to reach the orb keeps it, a later one gets `taken`, as does an orb whose spill is gone or never fell.
- `POST /api/v1/identity/orbs/cell-spill` accepts `{ "cell": "<H3 index>" }` (resolution 9, lowercase hex) from a signed-in Bond (CSRF header required) when a fog cell opens for it ([Experience Orbs](../../docs/exp-orbs.md), contract 16). It answers the cell's spill in Core's `orb_world` `cells` shape, less the device's own `appeared_at`: `{ "key": "<64 hex>", "center": { "longitude_e7": "…", "latitude_e7": "…" }, "registry": 1, "rated_landmarks": [] }`. The key is the service's keyed digest of the Bond and the cell, so the same cell always answers the same spill. Nothing about the request is stored or logged. No landmark source is wired yet: a spill holds the cell's own five Common orbs.
- A `cell_orb_picked_up` award names Core's rated orb id (`orb_id`) and its `cell`, from either earner, and nothing else. The service remakes the cell's key for this Bond, refuses an id of another key, an unpublished registry or a landmark it cannot place in the cell, and prices the orb by Core's `rated_orb_award` (10 for a Common orb). It has no weekly cap; the same orb pays once, to the Bond or its Avaia, and a second pick-up is `already_yours`. Only a SHA-256 of the orb id is kept, never the cell.
- `GET /api/v1/identity/public` nests the same totals under `pub_info.experience`, with the same `authority: "client"`, and nests the owned Avaia's `configuration_state`, so a public reader can derive the same levels the owner sees from the shared report. The per-device model-download achievement is not part of this projection. The public card says the standing is reported by this Bond.

## Spoken lines

A permitted Bond (`bond_speakers`) can say a short text aloud; Bonds within
earshot hear it on the web and in a Telegram private chat. See
[Spoken lines](../../docs/spoken-lines.md) for the contract.

- `POST /api/v1/speech` ingests one line. It needs a `Bearer` service token (`SPEECH_INGEST_TOKEN`) and refuses any speaker without a `bond_speakers` row.
- `GET /api/v1/speech/nearby` returns what the authenticated Bond can hear now.
  It never returns a coordinate.

`bond_speakers` is set out of band, like `bond_roles`. `0x0sky` and `0xfrSb` are
carried over once when the table is created:

```sql
INSERT OR IGNORE INTO bond_speakers (pub_dress)
SELECT pub_dress FROM identities WHERE identity_kind = 'human' AND pub_dress = '0xfrSb';
```

Optional runtime settings: `SPEECH_INGEST_TOKEN` (at least 32 bytes; without it
the routes are not mounted) and `SPEECH_EARSHOT_METERS` (default `500`, at most
`5000`).

## Partner provider lookup

A partner, such as a business in the 0x1 world, can ask which Bond a provider
account belongs to. The decision is Core's (`provider_lookup_view`, see
`nilx-one/core` `docs/provider-bindings.md`). This service only reads the
binding.

- `POST /api/v1/partner/provider-lookup` with `Authorization: Bearer <PARTNER_LOOKUP_TOKEN>`
  and body `{"provider": "telegram", "subject": "123456789"}`.
- `200 {"state": "linked", "pub_dress": "…"}`: only the public handle, never an
  internal identifier.
- `200 {"state": "sign_in_required", "provider": "telegram"}`: the account is not
  bound, so the partner asks the person to sign in with 0x1 and connect it.
- `401 unauthorized`, `422` (`unknown_provider`, `malformed_request`, or a
  subject error), `503 unavailable` when the store cannot answer. A `503` is
  never a `sign_in_required`.

Optional runtime setting: `PARTNER_LOOKUP_TOKEN` (at least 32 bytes; without it
the route is not mounted).

### Partner account summary

The same partner token also reads what a partner channel needs to offer
Special for seeds to the person behind one of its accounts (for example
0xda-market's Telegram bot). It is read-only and grants or debits nothing; the
issuer worker checks the same rules again under the wallet lock.

- `POST /api/v1/partner/provider-account` with the same body as the lookup.
- `200 {"state": "linked", "pub_dress", "seeds", "special": {"held", "ends_at_ms"?}, "special_purchase_open"}`:
  `seeds` is the authoritative Identity wallet (the first read issues the
  starter credit, like any wallet use). `special.held` is true while the Bond
  holds Special, running or paused behind Exclusive; Core's
  `special_purchase_open` is then false, and the partner must not offer a
  purchase.
- `200 {"state": "sign_in_required", "provider", "link_refusal"?}`: not bound.
  `link_refusal: "provider_type_already_linked"` means the person's last attempt
  in the past day to connect this account was refused because their Bond
  already holds another account of that provider. No Bond is named.
- `401`, `422` and `503` as for the lookup. A `503` is never `sign_in_required`.

## Seeds wallet and starter credit

Identity holds each Bond's one authoritative seeds wallet. Until verified
gameplay credits (jobs) exist, every Bond receives Core's `STARTER_SEEDS`
(10,000) once (owner decision, 2026-10-30): a new Bond and an existing Bond
alike, on its first wallet use. That is `GET /api/v1/identity/seeds`, the
Market visit's balance snapshot, an xPing repair or a Special purchase. The
credit is written in the same transaction as the first debit, so that purchase
already sees it. The once-only receipt in `bond_seed_credits` follows a
rename, so the credit is never issued again, even after it is spent. A refused
purchase or repair commits nothing, the credit included. A browser
`inventory.state` balance is never credited.

Web reads this wallet through `SeedsWalletAccessPort.readSeedsWallet()` and the
inventory shows only that balance (or says it is unavailable); it never shows
the browser inventory's local `seeds` as spendable, and the Market handoff
carries no seeds at all.

## Attested finds, sales and paid crafts

Contract 18. Core owns the rules (`nilx-one/core` `docs/find-attestation.md`);
these routes authenticate an active Bond, require CSRF, rate-limit and answer
`no-store`. No request carries an amount.

- `POST /api/v1/identity/finds/attest` takes `{ "artifact_id", "finder":
"bond"|"avaia", "found_at_ms", "longitude", "latitude" }`. Core rolls the id,
  checks the finder's tier, the find's week and a 50 m radius, and the service
  stores the pick-up with its time and position. `200 { "outcome":
"attested"|"already_yours", "attestation_id", "item_id", "seeds_credited" }`
  (money is credited here, once); `409 taken`; `422` with `unknown_find`,
  `out_of_time`, `too_far`, `not_the_avaias` or `invalid_pickup`.
- `POST /api/v1/identity/finds/sell` takes `{ "attestation_id" }` and credits
  Core's price once: `200 { "outcome": "sold"|"already_sold",
"seeds_credited" }`; `404 unknown_attestation`; `409 not_for_sale`/`used_up`.
- `POST /api/v1/identity/crafts` takes `{ "craft_id", "recipe", "inputs":
[attestation ids] }` and debits Core's recipe price under the active session,
  using the inputs up: `200 { "outcome": "started"|"already_started",
"seeds_debited" }`; `404 unknown_recipe`; `409` with `not_enough_seeds`,
  `wrong_inputs`, `unverifiable_inputs` or `conflicting_replay`.

## Market Special orders (0x1 issuer)

0xda-market sells Special in seeds; this service is the issuer that owns the
wallet and the grant (`nilx-one/0x1` `authoritative-seeds-wallet.md`).

- `POST /api/v1/identity/market-visit` (active Bond, CSRF required) takes
  `{ "point", "avaia", "return_path"? }`. `return_path` is a host page such as
  `/telegram/` (default `/`). The service creates an opaque 43-character
  `visit_id`, binds it to the Bond and the session that asked, and hands Market
  `visit_id`, the public `recipient` handle and `return_path` with the seeds
  snapshot. The binding allows a new debit for one hour; Market never sees the
  private subject or a session hash. A session that could not be minted
  browses without a purchase binding.
- Wherever `NILX_BROWSER_HANDOFF_TOKEN` is set, a background worker polls Market's issuer API
  (`MARKET_ISSUER_URL`, default `https://0xda-market.nilx.one/issuer`). It
  authenticates with lowercase hex HMAC-SHA256 of `nilx-market-issuer-v1` keyed
  by `NILX_BROWSER_HANDOFF_TOKEN`, as Market derives it. It recovers
  `processing` orders first, then claims `pending` ones, and settles each
  Special order in one SQLite transaction keyed by the order id: seeds debit,
  a paid item for the Bond to collect and activate, receipt. Payment starts no
  subscription time; activation does. Then it fulfils with
  `identity:<order id>` and the order's `term_months`, or rejects with
  `insufficient_seeds`, `session_changed`, `visit_expired`, `visit_unknown`,
  `recipient_mismatch` or `invalid_terms`.
- A production service can run a second worker for the chat checkout: set
  `MARKET_TELEGRAM_ISSUER_URL` to the production Market issuer queue (empty or
  unset means none; a `DEPLOY_ENV=development` service never runs it). It
  authenticates the same way, with `NILX_BROWSER_HANDOFF_TOKEN`, so that
  Market's own `NILX_BROWSER_HANDOFF_TOKEN` must be the same value. Unlike the
  browser worker it grants the term at payment, with no paid item and no
  pickup: a Bond that already holds Special is refused with `special_active`.
  Never point both workers at one Market queue, or an order would be an item or
  a grant by whichever worker claims it first.
- A committed receipt is always confirmed again, never rejected, so a lost
  confirmation or a crash cannot charge twice or lose a paid order. A receipt
  that disagrees with its order stays `processing` for an operator.
- A term of N months follows Market's `calendar_months_utc` through Core's
  `special_seeds_term_months` and `SubscriptionClock::grant_special_months`:
  the same day of the month and time of day, in UTC, N calendar months later,
  and a missing day becomes the month's last day. The term starts at the
  grant, or where existing Special ends (after queued Exclusive), so a second
  purchase extends the first. The receipt keeps the duration granted. A replay
  compares SKU, price and amount and never recomputes it.

The worker has no switch of its own and no HTTP route: it follows the handoff
secret. Crediting wallets and activating the Market catalog are separate,
authorized steps.

## Secret boundary

`NATIVE_AUTH_SECRET`, `PASSWORD_PEPPER`, `AIAIAIAI_ISSUER_SIGNING_KEY`,
`TELEGRAM_BOT_TOKEN`,
`DISCORD_CLIENT_SECRET`, `SPEECH_INGEST_TOKEN`, and `PARTNER_LOOKUP_TOKEN` are server-only runtime secrets. The native authentication
secret and password pepper must be independent values of at least 32 bytes. None
may be exposed through Vite, browser configuration, repository files, build
output, Telegram Mini App JavaScript, or Discord Activity JavaScript.

Production keeps `NATIVE_AUTH_SECRET` and `PASSWORD_PEPPER` server-owned. On the
first production activation the deploy layer creates independent random values
inside the persistent identity secrets directory; later activations preserve
those exact values. This prevents a deployment from accidentally rotating the
password pepper or invalidating native authentication state. Provider credentials
remain supplied by the production environment and may be updated independently.

`DISCORD_CLIENT_ID` is public OAuth configuration and is intentionally exposed through the bounded config endpoint so the Activity and service cannot drift between application IDs.

## Run

For local or manual execution, set `NATIVE_AUTH_SECRET` and `PASSWORD_PEPPER`.
Provider credentials may remain unset while phase-0 provider controls are inactive.
Optional runtime settings:

- `DATABASE_URL` — default `sqlite://identity.db`;
- `HTTP_BIND` — default `0.0.0.0:1927`;
- `TELEGRAM_INIT_DATA_MAX_AGE_SECONDS` — default `300`. This is how long a
  single `initData` proof is accepted, not how long a Mini App stays signed
  in: a successful check mints a native session (`__Host-0x1_session`), and
  later requests present that instead. See `authenticated_bond` in `api.rs`.

Then run:

```bash
cargo run --manifest-path services/identity/Cargo.toml
```

Supplying only one Discord credential is a configuration error. Provider
credentials do not activate a public provider host by themselves.

## Runtime package

[`Dockerfile`](Dockerfile) builds the combined Telegram bot and identity API. [`deploy/compose.yaml`](deploy/compose.yaml) persists SQLite state in a named volume and exposes only the private `nilxone-identity:1927` edge alias. The canonical Web runtime proxies the bounded `/api/v1/identity*` and `/api/v1/auth/*` surfaces to that alias.

CI validates the service and deployment contract. Packaging publishes an immutable GHCR image. Production activation is a separate manual workflow. The production deploy composes provider credentials with the persistent server-owned native secrets into a `0600` runtime environment file.

Before activation commits a release, it verifies the public Web shell, the
unpublished provider routes, and the provider-neutral unauthenticated `401`
identity boundary. A proxy `502` fails activation and enters the existing
rollback path.

## Verify

```bash
cargo generate-lockfile --manifest-path services/identity/Cargo.toml
cargo fmt --manifest-path services/identity/Cargo.toml --all -- --check
cargo clippy --manifest-path services/identity/Cargo.toml --locked --all-targets --all-features -- -D warnings
cargo test --manifest-path services/identity/Cargo.toml --locked --all-features
```

The normative identity contract remains in [`nilx-one/0x1`](https://github.com/nilx-one/0x1/blob/master/documents/04-identity.md).

---

© 2026 aiaiaiai · aiaiaiai.org

## Wiping registered users

`deploy/wipe-users.sh` deletes every identity from the SQLite file; all identity-owned tables
cascade. Stop the container first. Dry run unless `WIPE_CONFIRM=wipe-all-identities`; a backup copy is made beside the database. Irreversible.

### Checkout completion projections

`GET /api/v1/identity/market-return?visit_id=…&order_id=…` is an authenticated,
read-only completion check. It requires the caller's visit and committed debit
receipt, then reads the order through the private issuer API. Only a matching
fulfilled order returns `confirmed: true`; redirects, browser storage, another
Bond's receipt, pending/cancelled orders and network failures do not confirm a
purchase. It works after visit expiry and owner rename. It needs only
`NILX_BROWSER_HANDOFF_TOKEN`, the same secret the worker uses.

`GET /api/v1/identity/subscription` returns the authenticated Bond's Core clock
snapshot with a 30-second refresh deadline and `Cache-Control: no-store`.
Neither endpoint grants a subscription or credits/debits seeds. The handoff
response now includes its opaque `visit_id` and owner for the tab's return-trip
association; these fields are not authentication credentials.

## Core ownership

Shared Identity authority now comes from the pinned `nilxone-identity` package
in `nilx-one/core`: repository and migrations, credentials, wallet/receipts,
subscription settlement, location persistence and Market issuer worker.
`identity-bot` re-exports those types for adapter compatibility; it contains no
second implementation of those rules.

This directory remains the composition root and client transport adapters:
browser/Telegram/Discord authentication, routes, cookies, host presentation and
process startup. Future native payment flows must provide verified evidence to
the common Core authority rather than implement their own wallet/grant rules.
Market still owns catalog, quote and order state. The database URL, volume,
service binary, HTTP routes and disabled activation flags are unchanged.

Source moves preserve migration SQL and do not migrate data. Merge the Core
package before this consumer change; the dependency is pinned to its exact
reviewed source commit. Deployment, funding and activation remain separate.

### Telegram polling owner

Telegram allows one poller per bot token. By default Identity polls
`@nilxone_bot`. `TELEGRAM_POLLING=disabled` hands its updates to the 0x1 bot
runtime (nilx-one/bot). In that mode Identity sets no command menu and starts
no dispatcher. It still serves HTTP and sends admin notifications with the same
token. The legacy chat features of this dispatcher stop: the compact chat,
location intents, unlink and admin approval buttons. Any value other than
`enabled` or `disabled` fails at startup.

### Isolated Telegram bot login start

The host mounts `POST /api/v1/telegram/login/start` when
`TELEGRAM_LOGIN_AIS_PUBLIC_JWK` holds the trusted public Ed25519 signing JWK
from AIS. Refresh this pin on AIS key rotation. Only a direct AIS access token
for client `0x1-telegram-test-bot`, audience `0x1` and scope
`telegram.login.start` may start the Core transaction. The sender, private
chat and message IDs come from the authenticated bot's update. Login start
returns a short-lived link.

### Telegram chat sign-in: callback and confirmation

With `TELEGRAM_LOGIN_HOST_AIS_KEY_ID` and `TELEGRAM_LOGIN_HOST_AIS_SIGNING_SEED`
(base64url, unpadded 32-byte Ed25519 seed) set together, the host also mounts:

- `GET /api/v1/telegram/login/callback`: public, reached from AIS. The host
  fetches its own AIS grant (client `0x1`, `private_key_jwt`, audience `ais`,
  scope `telegram.identity.resolve`). Core then verifies the code and that AIS
  links the signed-in identity to the Telegram sender who sent `/login`. The
  page only says to return to Telegram. It sets no cookie and opens no session.
- `POST /api/v1/telegram/login/confirm`: behind the same bot grant as login
  start. The bot sends the confirm press's sender and chat and the original
  `/login` message id. Core consumes the verified callback once, provisions
  the Bond on a first sign-in as browser sign-in does, and opens a
  `Telegram · Chat` product session.

One Core and one product database serve the Mini App, the browser and the
chat. The chat session follows Single Active Client: it is active only when no
other client is, and otherwise waits for the confirmed handoff. The bot never
receives a session token; Core binds the session to the bot workload and the
sender. AIS must register the matching public key on the `0x1` product with
`"tokens": {"ais": ["telegram.identity.resolve"]}`.

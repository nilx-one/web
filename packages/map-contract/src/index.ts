// © 2026 aiaiaiai · aiaiaiai.org
// SPDX-License-Identifier: MPL-2.0

export interface MapCamera {
  readonly center: readonly [longitude: number, latitude: number];
  readonly zoom: number;
  readonly bearing: number;
  readonly pitch: number;
}

/** Viewport chrome a camera transition must keep the target clear of. */
export interface MapCameraPadding {
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly left: number;
}

/**
 * How a camera change is presented. `immediate` is also the reduced-motion
 * equivalent of `eased` or `flight`: the destination is identical, only
 * the transition is not animated.
 */
export type MapCameraMotion = "immediate" | "eased" | "flight";

export interface MapCameraOptions {
  readonly motion?: MapCameraMotion;
  readonly padding?: MapCameraPadding;
  /**
   * How long an `eased` change takes, when the caller is staging a shot
   * rather than moving the camera out of the way. Absent means the renderer's
   * own transition length. Ignored for `immediate`.
   */
  readonly durationMs?: number;
  /**
   * A background move, such as a camera following a walking body, that must
   * never cost a person their gesture. While a finger or a mouse button is on
   * the map it is skipped, because a camera change there would cancel the
   * drag, the turn or the pinch that is just starting.
   */
  readonly yieldToGesture?: boolean;
}

/**
 * A camera change the renderer observed. `gesture` marks the changes a person
 * made, which is what lets presentation state stop following automatically
 * without the application guessing at intent.
 */
export interface MapCameraChange {
  readonly camera: MapCamera;
  readonly gesture: boolean;
  /**
   * `start` when a person's gesture begins, `end` once a move has settled.
   * Absent reads as `end`: a renderer that cannot tell the two apart only
   * ever reports a camera at rest.
   */
  readonly phase?: "start" | "end";
  /**
   * The gesture came from a touch screen: a finger drag, a pinch or a tap
   * zoom. Absent on application moves and on a renderer that cannot tell.
   */
  readonly touch?: boolean;
}

/**
 * What a zoom gesture closes in on. `pointer` keeps the ground under the
 * wheel or the pinch where it is, the way a map zooms; `center` keeps the
 * viewport centre where it is, the way a game camera closes in on the body it
 * follows.
 */
export type MapZoomPivot = "pointer" | "center";

// Presentation appearance only. Appearance selects a published map style
// variant; it never carries Bond, Relationship, or shared world meaning.
export type MapAppearance = "light" | "dark";

/**
 * Presentation depth only. `volumetric` lets the renderer raise measured
 * terrain and the published style's close-zoom building extrusion; `flat`
 * keeps the same geography on a flat ground plane with building footprints.
 * One geographic truth, two presentations of it.
 */
export type MapDimension = "flat" | "volumetric";

/**
 * The named zoom ladder the published styles and the camera policy share, so
 * city, neighborhood, street, and building scale mean one thing across the
 * renderer, the styles, and the application.
 */
export type MapScale = "city" | "neighborhood" | "street" | "building";

export const MAP_SCALE_ZOOM: Readonly<Record<MapScale, number>> = Object.freeze(
  {
    city: 11,
    neighborhood: 13,
    street: 15,
    building: 16.5,
  },
);

/**
 * The scale a body stands on the world from. A body is drawn at true human
 * height, so it only appears once the ground is close enough for a person to
 * be one: here a 1.8 m body is roughly a dozen pixels tall at mid latitudes,
 * the same local-cell scale a first fix opens at. Further out it would be a
 * speck — or, drawn larger than life, as tall as the houses beside it — so the
 * label carries the identity instead and shows the study as a still. Renderer
 * and application share this so the two never both speak, and never both fall
 * silent.
 */
export const MAP_BODY_HANDOVER_ZOOM = 18.5;

/**
 * The height a published study stands at. The three studies measure 1.80 m to
 * 1.89 m from the ground, and the shortest is what both sides hold themselves
 * against: the application scales a body against it, and the renderer measures
 * the reach of one by it.
 */
export const MAP_BODY_HEIGHT_METERS = 1.8;

/**
 * The reach of a drawn body, as a square of screen pixels around where it
 * stands. A body drawn at true height is often smaller than a fingertip, so
 * what answers a tap is this target rather than the pixels the body happens to
 * cover. It is the size interface guidance has settled on for anything a person
 * is expected to hit on a touch screen.
 */
export const MAP_BODY_TARGET_PIXELS = 44;

/** A point in the renderer's own viewport, in CSS pixels from its top left. */
export interface MapScreenPoint {
  readonly x: number;
  readonly y: number;
}

/**
 * A geographic point chosen explicitly by a person while the map is acting as
 * an editor. It is presentation input only: it is never an observation,
 * presence evidence, BondChain fact, or Relationship state.
 */
export interface MapPointSelection {
  readonly longitude: number;
  readonly latitude: number;
}

/**
 * A person reaching for a body the world is drawing.
 *
 * It says which body was reached for and nothing about what that means: the
 * renderer answers where a person pointed, and the application decides what
 * activating an identity does. Activation is presentation — it moves a camera,
 * never shared-world state.
 */
export interface MapBodyActivation {
  /** The avatar handle the activated body was drawn from. */
  readonly id: string;
}

// Web Mercator ground resolution at zoom 0 for the 512 px tile scheme both
// the renderer and the application reason in.
const EQUATOR_METERS_PER_PIXEL = 156_543.03392804097 / 2;

/**
 * Ground metres one screen pixel covers at a latitude and zoom. Renderer and
 * application share it so "geographic accuracy" and "close enough to centred"
 * mean the same distance on both sides of the contract.
 */
export function mapMetersPerPixel(latitude: number, zoom: number): number {
  return (
    (EQUATOR_METERS_PER_PIXEL * Math.cos((latitude * Math.PI) / 180)) /
    2 ** zoom
  );
}

const EARTH_RADIUS_METERS = 6_371_008.8;

function radians(degrees: number): number {
  return (degrees * Math.PI) / 180;
}

/**
 * Great-circle ground distance between two points. Renderer and application
 * share it so "within reach" is the same distance on both sides.
 */
export function mapDistanceMeters(
  from: MapPointSelection,
  to: MapPointSelection,
): number {
  const dLat = radians(to.latitude - from.latitude);
  const dLng = radians(to.longitude - from.longitude);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(radians(from.latitude)) *
      Math.cos(radians(to.latitude)) *
      Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_METERS * Math.asin(Math.min(1, Math.sqrt(a)));
}

/**
 * Whether a point lies in a polygon given as its rings, outer ring first:
 * even-odd over every ring, so a point in a hole is outside. Renderer and
 * application share it so "inside an area" is the same test on both sides.
 */
export function insideRings(
  [x, y]: readonly [number, number],
  rings: readonly (readonly (readonly [number, number])[])[],
): boolean {
  let inside = false;
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i]!;
      const [xj, yj] = ring[j]!;
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) {
        inside = !inside;
      }
    }
  }
  return inside;
}

/**
 * The compass heading from one point to another: degrees clockwise from
 * north, in [0, 360). It is what `AvatarHandle.bearingDeg` means.
 */
export function mapCompassBearing(
  from: MapPointSelection,
  to: MapPointSelection,
): number {
  const phi1 = radians(from.latitude);
  const phi2 = radians(to.latitude);
  const dLng = radians(to.longitude - from.longitude);
  const y = Math.sin(dLng) * Math.cos(phi2);
  const x =
    Math.cos(phi1) * Math.sin(phi2) -
    Math.sin(phi1) * Math.cos(phi2) * Math.cos(dLng);
  const degrees = (Math.atan2(y, x) * 180) / Math.PI;
  return (degrees + 360) % 360;
}

/**
 * A device observation supplied by the application. It carries presentation
 * geometry and nothing else: the renderer never learns who is observed, never
 * requests a position, and never turns one into shared-world truth.
 */
export interface MapObservedPosition {
  readonly center: readonly [longitude: number, latitude: number];
  /** Horizontal uncertainty, rendered as geographic uncertainty. */
  readonly accuracyMeters: number;
}

/**
 * Display text for the observed position, supplied separately from the
 * geographic observation. It means "this client's observed device position",
 * never a persisted or shared assertion of presence.
 */
export interface MapObservedPositionLabel {
  readonly subscriptionTier?: SubscriptionAuraTier;
  readonly title: string;
  readonly detail?: string;
  /**
   * Where the card stands when the body at the wheel stands somewhere other
   * than the observation — an Avaia that walked off. Absent means over the
   * observation itself.
   */
  readonly at?: readonly [longitude: number, latitude: number];
  /**
   * A line the body at the wheel is saying to itself. While present the card
   * opens beneath the title to carry it and stays shown at every scale, the
   * body's own included: it is who is talking, not a second marker. It is
   * presentation copy the application already localized, never a message
   * sent anywhere.
   */
  readonly speech?: string;
  /**
   * What the body is doing right now — walking, standing, looking around —
   * as presentation copy the application already localized.
   */
  readonly activity?: string;
  /**
   * The avatar handle this card speaks for. While the world hides that body,
   * the card draws it: the same study, outfit and clip, live, at a size that
   * survives the distance. While the world draws it, the card does not. The
   * card's body is loaded once and only shown and hidden after that.
   */
  readonly bodyId?: string;
  /**
   * A still of the study standing here, shown beside the text while the world
   * hides the body and the card cannot draw it live — still loading, or a host
   * with no usable graphics. It is the same body, never a second identity.
   */
  readonly avatarUrl?: string;
}

/**
 * What the ground under a tap is, as far as the renderer can tell from what it
 * paints. `open` is somewhere a body could walk to; the rest say why not.
 * `fog` is ground this device has not revealed yet: the renderer only reports
 * it when its composition gave it a way to know.
 */
export type MapGround = "open" | "building" | "water" | "fog";

/**
 * A person tapping the world itself — not a body, not an editor point. The
 * renderer reports where and what is painted there; the application decides
 * what that means. It is presentation input, never presence evidence.
 */
export interface MapGroundTap {
  readonly longitude: number;
  readonly latitude: number;
  readonly ground: MapGround;
}

/**
 * A point of interest the basemap already draws that is worth walking up to —
 * a monument, a memorial, an artwork. It is what the published archive says
 * about a place, read locally: never protocol state, never a claim that anyone
 * was there, and never a landmark projection in the sense of the map
 * architecture.
 */
export interface MapLandmark {
  /** Stable for the same feature across tiles and sessions. */
  readonly id: string;
  readonly longitude: number;
  readonly latitude: number;
  readonly kind: string;
  readonly name?: string;
  /**
   * The remaining attributes the archive declares for this feature, verbatim.
   * What a body "learns" about a landmark is exactly this and nothing more.
   */
  readonly facts: Readonly<Record<string, string | number | boolean>>;
}

/**
 * A named area the basemap carries: a park, a reserve, a beach, a lake — the
 * archive's label for it and the polygons it draws. `layer`, `kind` and
 * `kindDetail` are the polygon's own attributes, read verbatim; the
 * application decides what, if anything, such an area is. Each polygon is
 * its rings in `[longitude, latitude]` order, outer ring first. A large area
 * arrives as the pieces of it the loaded tiles hold, clipped at each tile.
 */
export interface MapArea {
  /** Stable for the same feature across tiles and sessions. */
  readonly id: string;
  readonly layer: "landuse" | "water";
  readonly kind: string;
  readonly kindDetail?: string;
  readonly name: string;
  /** Where the archive puts the label: always inside the area. */
  readonly label: MapPointSelection;
  readonly polygons: readonly (readonly (readonly (readonly [
    number,
    number,
  ])[])[])[];
}

/**
 * What a pinned landmark is, as far as its colour goes: something built, a
 * place of worship, a square people gather on, or ground that is green.
 */
export type MapPinnedLandmarkKind =
  "monument" | "sacred" | "civic" | "nature" | "business";

/**
 * A landmark the product names on the world at its real coordinates, drawn
 * the way this device's own position is: a glowing point on the ground and a
 * card over it. Unlike a `MapLandmark` it is not read from the archive — it is
 * a short, hand-seeded list — and like one it is presentation only: never
 * protocol state, never a claim that anyone was there.
 */
export interface MapPinnedLandmark {
  /** Stable across sessions and locales. */
  readonly id: string;
  readonly longitude: number;
  readonly latitude: number;
  readonly kind: MapPinnedLandmarkKind;
  /**
   * 0 to 1. A heavier landmark glows wider and keeps its card further out;
   * values outside the range are clamped, never rejected.
   */
  readonly weight: number;
  /** Display text, already localized by the application. */
  readonly title: string;
  readonly detail?: string;
  /** Core-derived published rarity, visual only; never client-computed. */
  readonly rarity?: "rare" | "special" | "exclusive";
}

/**
 * Ground a body walks around rather than through: a building footprint or a
 * stretch of water, as the basemap draws it. Each polygon is its rings in
 * `[longitude, latitude]` order, outer ring first and holes after — a
 * courtyard inside a block is open ground.
 */
export interface MapObstacle {
  readonly kind: "building" | "water";
  readonly polygons: readonly (readonly (readonly (readonly [
    number,
    number,
  ])[])[])[];
  /**
   * How tall each building polygon is raised, in metres, in the same order as
   * `polygons` — what the basemap draws, its default where the data is
   * silent. Absent for water, and for a renderer that cannot say.
   */
  readonly heights?: readonly number[];
  /**
   * How high each building polygon's underside starts, in metres, in the same
   * order as `polygons`: 0 for one standing on the ground, more for a part
   * drawn overhead — a statue's arm, a walkway bridging two blocks. Absent
   * where the renderer cannot say, which reads as on the ground.
   */
  readonly bases?: readonly number[];
}

/**
 * One line of the basemap's road network, as the archive carries it: `kind`
 * and `kindDetail` are the `roads` layer's own attributes, read verbatim, and
 * each line is `[longitude, latitude]` pairs. A street crossing several tiles
 * arrives once per tile, clipped at each; whoever walks it joins the pieces.
 */
/**
 * A green area the basemap paints: a park, a garden, a wood, a lawn. `kind`
 * is the archive's landuse kind; `polygon` is its outer ring and its holes.
 */
export interface MapGreenArea {
  readonly kind: string;
  readonly polygon: readonly (readonly (readonly [number, number])[])[];
}

export interface MapRoad {
  readonly kind: string;
  readonly kindDetail?: string;
  readonly isBridge?: boolean;
  readonly lines: readonly (readonly (readonly [number, number])[])[];
}

/**
 * What one `preloadRoads` or `preloadLandmarks` did, so a caller can see what it cost: the tiles
 * the box touched, those turned down as somewhere a walk cannot go, those left
 * over the cap, and of the rest how many were already held, fetched, or failed.
 */
export interface MapRoadPreload {
  readonly covering: number;
  readonly refused: number;
  readonly skipped: number;
  readonly cached: number;
  readonly fetched: number;
  readonly failed: number;
}

/**
 * A route drawn on the world as a dash-dot line, first point to last.
 * Presentation only: drawing one moves nothing and records nothing.
 */
export interface MapRoute {
  readonly points: readonly (readonly [longitude: number, latitude: number])[];
}

/** A geographic box, west to east and south to north. */
export interface MapBounds {
  readonly west: number;
  readonly south: number;
  readonly east: number;
  readonly north: number;
}

/**
 * One cell of the fog, as the composition that draws the fog cuts it. The id
 * is opaque to the application: it is compared and handed back, never decoded.
 * The geometry is presentation only.
 */
export interface MapFogCell {
  readonly id: string;
  readonly center: MapPointSelection;
  /** The outline, as `[longitude, latitude]` pairs, not closed. */
  readonly boundary: readonly (readonly [
    longitude: number,
    latitude: number,
  ])[];
}

/**
 * The fog this device draws over the world, and what has lifted it.
 *
 * Ground lifts in two ways. This device's own presence journal lights the
 * cells it dwelt in; and an Avaia sent to a cell at the edge of that ground,
 * or this device observing itself inside one, reveals it. A reveal is local
 * presentation state on this device: it is never presence evidence, never a
 * visit, never sent anywhere, and it asserts nothing about any Bond.
 */
export interface MapFogField {
  /**
   * False while the composition cannot say what is revealed — the journal is
   * loading, or could not load. No fog is drawn then, so none is offered.
   */
  isActive(): boolean;
  cellAt(point: MapPointSelection): MapFogCell;
  isRevealed(cellId: string): boolean;
  /** Transient open ground under this Bond; never a visit or persisted reveal. */
  setOccupied?(point: MapPointSelection | undefined): void;
  /**
   * The unrevealed cells a Bond standing at `point` can reach into: every
   * cell within `rings` of it that touches open ground — revealed, or the
   * cell the Bond stands on. That cell is never offered: a Bond is never in
   * the fog, so what is under its feet is not something to send an Avaia
   * into. Nearest first.
   */
  frontier(point: MapPointSelection, rings: number): readonly MapFogCell[];
  /** Lifts the fog from one cell on this device. Idempotent. */
  reveal(cellId: string): void;
  /**
   * Where this device has dwelt longest, by its own presence journal: the
   * centre of that one cell, or nothing while the journal is loading, could
   * not load, or holds too little time anywhere to call a place home. It is
   * one derived point, never the visits behind it, and like the fog it stays
   * on this device. A composition with no journal may omit this.
   */
  home?(): MapPointSelection | undefined;
  /** Notifies when a cell was revealed, by either path. */
  subscribe(listener: () => void): () => void;
  /**
   * Which Bond's reveals this field reads and writes. A composition that
   * persists reveals on this device (`map-shade`'s) keeps one cell set per
   * owner and switches which one `isRevealed`/`reveal` touch; until this is
   * called at least once it keeps reveals in memory only, so a device never
   * writes a completed reveal under the wrong Bond, or reads another Bond's.
   * A composition with nothing to persist may omit this.
   */
  bindOwner?(owner: string): void;
}

/**
 * A fog cell the application wants marked on the world: one a Bond may send
 * its Avaia into, or one being revealed right now and how far along it is.
 */
export interface MapFogMark {
  readonly cell: MapFogCell;
  readonly state: "available" | "revealing";
  /** 0 to 1, for a cell being revealed. */
  readonly progress?: number;
}

/**
 * One orb lying on the world, or the find a trail of them leads to. It is
 * presentation only: where to draw it and when it fell, never who spilled it
 * or who may pick it up.
 */
export interface MapOrb {
  /** Stable while it lies, so a redraw does not drop it again. */
  readonly id: string;
  readonly longitude: number;
  readonly latitude: number;
  readonly kind: "orb" | "goal";
  /**
   * Wall-clock milliseconds it lands at. An orb drawn before then is still
   * falling; one whose time has passed is simply there.
   */
  readonly landsAt: number;
  /** A cell orb's rarity, which tints it; a find's orbs have none. */
  readonly rarity?: FlightLootRarity;
  /**
   * Set once it is picked up: it is drawn to whoever reached it, from `at`
   * (wall-clock milliseconds), and is gone when it arrives. Presentation only.
   */
  readonly pulledTo?: {
    readonly longitude: number;
    readonly latitude: number;
    readonly at: number;
  };
}

/** Flight collectibles are transient renderer props, not durable claims. */
export type FlightLootRarity =
  "common" | "uncommon" | "rare" | "special" | "exclusive";

export const FLIGHT_LOOT_COLORS: Readonly<Record<FlightLootRarity, number>> =
  Object.freeze({
    common: 0x899199,
    uncommon: 0x00bfd4,
    rare: 0x358ff0,
    special: 0x9b6cfa,
    exclusive: 0xe8b84c,
  });

/** Positioned in the real 3D world; no purchase or pick-up authority. */
export interface MapFlightLoot {
  readonly id: string;
  readonly lngLat: readonly [longitude: number, latitude: number];
  /** Metres above local terrain at the chosen point. */
  readonly heightMeters: number;
  readonly kind: "orb" | "seeds" | "balloon" | "cell" | "cosmetic";
  readonly rarity: FlightLootRarity;
  /** Strong emissive aura appears only in the last 30 m before contact. */
  readonly near: boolean;
  /** At most two 3D laser locks are selected by the flight, never the renderer. */
  readonly laserTarget?: boolean;
  /** 0–1 local visual tractor animation after actual collision. */
  readonly intakeProgress?: number;
}

export type MapRendererStatus =
  | { readonly kind: "unmounted" }
  | { readonly kind: "loading" }
  | { readonly kind: "ready" }
  | { readonly kind: "unavailable"; readonly reason: string };

export interface MapRenderer {
  mount(container: HTMLElement): void;
  unmount(): void;
  getStatus(): MapRendererStatus;
  /**
   * Optional renderer-owned paint barrier for the current view: camera at rest,
   * tiles/terrain loaded and scene assets settled (including optional fallbacks).
   * Unlike ready, this means the world can be revealed. Abort on teardown/retry.
   */
  whenSceneReady?(signal: AbortSignal): Promise<void>;
  subscribe(listener: (status: MapRendererStatus) => void): () => void;
  getCamera(): MapCamera;
  /** Snapshot of actual viewport padding for temporary cinematic framing. */
  getCameraPadding?(): MapCameraPadding;
  setCamera(camera: MapCamera, options?: MapCameraOptions): void;
  subscribeCamera(listener: (change: MapCameraChange) => void): () => void;
  /**
   * Hands over the world canvas each time a frame is drawn, in the same task:
   * a WebGPU or WebGL canvas holds its frame only until that task ends.
   * Presentation only, for chrome that refracts the world behind it.
   */
  subscribeFrame?(listener: (frame: HTMLCanvasElement) => void): () => void;
  /**
   * What a person's zoom gesture closes in on. Optional: a renderer without
   * it always zooms toward the pointer.
   */
  setZoomPivot?(pivot: MapZoomPivot): void;
  setAppearance(appearance: MapAppearance): void;
  setDimension(dimension: MapDimension): void;
  setObservedPosition(position: MapObservedPosition | null): void;
  setObservedPositionLabel(label: MapObservedPositionLabel | null): void;
  /**
   * Shows the current editor point without conflating it with the observed
   * device position. Optional because non-interactive renderers need not expose
   * map editing at all.
   */
  setSelectionPoint?(point: MapPointSelection | null): void;
  /**
   * While at least one listener is present, a map tap selects geography instead
   * of activating a body. The application owns the meaning and persistence of
   * the selected point.
   */
  subscribePointSelection?(
    listener: (point: MapPointSelection) => void,
  ): () => void;
  /**
   * The avatar surface, present when this renderer draws avatars at all. The
   * application drives exactly one handle through it — the signed-in Bond's
   * own body — and an avatar on the map is never evidence of presence.
   */
  readonly avatars?: AvatarLayerContract;
  /** Local system prop. Never an identity, presence report or selectable avatar. */
  readonly systemDrone?: SystemDroneLayerContract;
  /** The city's animals. Scenery: never an identity, presence or selectable. */
  readonly animals?: AmbientAnimalLayerContract;
  /**
   * Notifies when a person activates a body this renderer drew. Absent on a
   * renderer that draws no bodies, or draws them where nothing can be pointed
   * at — an application that finds it absent simply offers the same outcome
   * from the interface it already has.
   */
  subscribeBodyActivation?(
    listener: (activation: MapBodyActivation) => void,
  ): () => void;
  /**
   * Notifies when a person taps the world where no body is drawn and no
   * editor is listening. Point selection and body activation keep precedence.
   */
  subscribeGroundTap?(listener: (tap: MapGroundTap) => void): () => void;
  /**
   * Ephemeral geographic tap acknowledgement, colored by the current driver.
   * This is display-only: not a waypoint, selection, position observation,
   * route decision, Interaction or BondChain entry.
   */
  showGroundTapFeedback?(
    point: MapPointSelection,
    seat: "bond" | "avaia",
  ): void;
  /**
   * The landmarks the basemap carries within a radius of a point, nearest
   * first. It reads tiles already loaded, for the current view or read ahead
   * by `preloadLandmarks`, and nothing else: no request is made on its
   * behalf, so a place off the loaded map answers with nothing rather than a
   * guess.
   */
  landmarksNear?(
    point: MapPointSelection,
    radiusMeters: number,
  ): readonly MapLandmark[];
  /**
   * The archive's points of the given `kinds` within a radius of a point,
   * nearest first, from the tiles the view has loaded. Unlike
   * `landmarksNear`, the caller names the kinds: a repair workshop is a place
   * the product cares about, not a landmark a body studies.
   */
  pointsNear?(
    point: MapPointSelection,
    radiusMeters: number,
    kinds: ReadonlySet<string>,
  ): readonly MapLandmark[];
  /**
   * The named areas whose label lies within a radius of a point, nearest
   * first, from the same tiles `landmarksNear` reads and nothing else.
   */
  areasNear?(
    point: MapPointSelection,
    radiusMeters: number,
  ): readonly MapArea[];
  /**
   * Notifies when what `landmarksNear` can answer may have changed: the map
   * has settled after loading what the current view needs. A position known
   * before its tiles arrive is asked again then, rather than missed.
   */
  subscribeLandmarksChanged?(listener: () => void): () => void;
  /**
   * The buildings and water the basemap carries that touch a box. Like
   * `landmarksNear` it reads only tiles already loaded, so ground the map has
   * not loaded answers with nothing: a walk there goes straight, as it would
   * on a renderer that cannot answer at all.
   */
  obstaclesWithin?(bounds: MapBounds): readonly MapObstacle[];
  /**
   * The green areas the basemap paints that touch a box: what its parks
   * layer draws, and nothing else. Tiles already loaded only, like
   * `obstaclesWithin`.
   */
  greenAreasWithin?(bounds: MapBounds): readonly MapGreenArea[];
  /**
   * The roads and paths the basemap carries that touch a box, for walking
   * along. Tiles already loaded only, like `obstaclesWithin`: ground the map
   * has not loaded has no paths, and a walk there crosses open ground.
   */
  roadsWithin?(bounds: MapBounds): readonly MapRoad[];
  /**
   * Reads the `roads` of the tiles covering a box ahead of a walk, from the
   * same archive the map draws, so `roadsWithin` answers past the view. It is
   * the one place the renderer fetches tiles the view did not ask for: one
   * zoom, a fixed cap on tiles fetched and held, the oldest dropped first.
   * `accept` turns down a tile's box before it is fetched.
   */
  preloadRoads?(
    bounds: MapBounds,
    accept?: (tile: MapBounds) => boolean,
  ): Promise<MapRoadPreload>;
  /**
   * Reads the landmarks of the tiles covering a box ahead of an outing, from
   * the same archive, so `landmarksNear` answers past the view. Like
   * `preloadRoads`: one zoom, a fixed cap on tiles fetched and held, the
   * oldest dropped first, and `accept` turns a tile down before it is fetched.
   */
  preloadLandmarks?(
    bounds: MapBounds,
    accept?: (tile: MapBounds) => boolean,
  ): Promise<MapRoadPreload>;
  /**
   * The fog this renderer draws, when its composition draws one. Absent means
   * there is no fog: nothing is offered to reveal and no tap is `fog`.
   */
  readonly fog?: MapFogField;
  /** Marks fog cells on the world; an empty list clears them. */
  setFogMarks?(marks: readonly MapFogMark[]): void;
  /** Pins landmarks on the world; an empty list clears them. */
  setPinnedLandmarks?(landmarks: readonly MapPinnedLandmark[]): void;
  /** Lays orbs on the world; an empty list clears them. */
  setOrbs?(orbs: readonly MapOrb[]): void;
  /** World-space loot supplied by the flight, never item ownership. */
  setFlightLoot?(loot: readonly MapFlightLoot[]): void;
  /** Draws one route on the world; `null` clears it. */
  setRoute?(route: MapRoute | null): void;
}

/**
 * The published avatar studies. All three are one parametric construction
 * read with different proportions, with the same skeleton, the same clips and
 * the same wardrobe, so choosing one changes the body a person is represented
 * by and nothing about how it moves or what it can wear.
 */
export type AvatarModelId = "eva-study" | "adam-study" | "kai-study";

export type AvaiaModelId = "avaia" | "avaia-cleaner";
export type BodyModelId = AvatarModelId | AvaiaModelId;

/** Saved preferences cannot activate a work skin: every Avaia is the base body. */
export function resolveAvaiaModel(): AvaiaModelId {
  return "avaia";
}

/** Eva, Adam and Kai are built together and published under one version. */
export const AVATAR_ASSET_VERSION = "0.7.0";

export const AVATAR_ASSET_VERSIONS: Readonly<Record<BodyModelId, string>> = {
  avaia: "0.6.0",
  "avaia-cleaner": "0.6.0",
  "eva-study": AVATAR_ASSET_VERSION,
  "adam-study": AVATAR_ASSET_VERSION,
  "kai-study": AVATAR_ASSET_VERSION,
};

/** The still image a picker shows for a study, generated from that study. */
export function avatarPreviewUrl(modelId: BodyModelId): string {
  return `/avatars/${AVATAR_ASSET_VERSIONS[modelId]}/${modelId}.png`;
}

/**
 * The still a wardrobe shows for one item, generated from that item on this
 * body. A picker never stands a swatch in for cloth nobody rendered, so the
 * path is derived from the item's own semantic id rather than authored beside
 * it — an item with no still is a missing file, not a silently different one.
 */
export function avatarWardrobeThumbnailUrl(
  modelId: AvatarModelId,
  itemId: string,
): string {
  const slug = itemId.replaceAll("/", "-");
  return `/avatars/${AVATAR_ASSET_VERSIONS[modelId]}/${modelId}.${slug}.png`;
}

/**
 * The rigged geometry a study is drawn from. Every consumer resolves it here,
 * so settings, the editor and the world can never be looking at different
 * bytes for the same chosen body.
 */
export function avatarAssetUrl(modelId: BodyModelId): string {
  return `/avatars/${AVATAR_ASSET_VERSIONS[modelId]}/${modelId}.glb`;
}

export const AVATAR_MODEL_IDS: readonly AvatarModelId[] = [
  "eva-study",
  "adam-study",
  "kai-study",
];
export type AvatarClipId =
  "idle" | "walk" | "turn_in_place" | "wake" | "quiesce";

/**
 * Local presentation state for one avatar. It is not evidence of presence,
 * proximity, consent, or Relationship state. Callers may only create handles
 * from authority they already possess.
 */
export type SubscriptionAuraTier = "special" | "exclusive";

/**
 * Whose colour a body's footprints take. It is a presentation role, never an
 * identity, a permission or a claim about where anyone is.
 */
export type FootprintSeat = "bond" | "avaia";

/** A body's opt-in to leave fading footprints where it is drawn walking. */
export interface AvatarFootprints {
  readonly seat: FootprintSeat;
  /**
   * Where in the `walk` clip each foot lands, right foot first, as a share of
   * the stride: the drawn study's own measurement, so a print lies under the
   * foot that made it rather than on a clock of its own.
   */
  readonly footfallPhases: readonly [right: number, left: number];
}

export interface AvatarHandle {
  /**
   * Opt-in, local presentation: the renderer may print this body's steps on
   * the ground behind it, fading with time and with distance from the body.
   * Set it only for a body whose movement the caller is already showing on
   * authority it holds; omit it and its prints are cleared at once. The
   * renderer keeps no step beyond a print's own few seconds and publishes
   * nothing about it.
   */
  readonly footprints?: AvatarFootprints;
  /** Transient local movement only. Omit on permission loss or stale input. */
  readonly ribbonSource?: "stance" | "device";
  /** Presentation only: caller must resolve a current, authority-backed tier.
   * Omit to clear the effect; pickup preferences and loot rarity cannot set it. */
  readonly subscriptionAura?: SubscriptionAuraTier;
  /** Identity key for immediate clearing when a reused body changes owner. */
  readonly subscriptionSubject?: string;
  /** Freeze decorative aura motion without removing its tier colour. */
  readonly reducedMotion?: boolean;
  /** Equipped carry supplied by the application, independent of wardrobe. */
  readonly backpack?: boolean;
  readonly id: string;
  readonly modelId: BodyModelId;
  readonly lngLat: readonly [longitude: number, latitude: number];
  /**
   * Absolute altitude in metres above sea level. It is not a terrain-relative
   * offset; omit it when the body should stand on the loaded terrain surface.
   */
  readonly altitudeMeters?: number;
  /**
   * Metres above the drawn ground the body stands: on a terrace it walks
   * across, or partway up a flight of steps. Ignored with `altitudeMeters`.
   */
  readonly liftMeters?: number;
  /** The way the body faces: degrees clockwise from north, as a compass reads. */
  readonly bearingDeg: number;
  readonly clipId: AvatarClipId;
  /** Normalized [0, 1) phase used to make deterministic loops reproducible. */
  readonly clipPhase: number;
  readonly scale: number;
  readonly visible: boolean;
  /**
   * The mesh nodes of this study's asset that this body draws, resolved by the
   * application from what the person is wearing. Absent — or empty — means the
   * asset is drawn exactly as it was authored, which is what a single sculpted
   * study is. The renderer only shows and hides what it is given names for: it
   * never decides what an outfit is, and never reads appearance state.
   */
  readonly visibleNodes?: readonly string[];
}

/**
 * Dependency-free avatar presentation boundary. Camera state flows one way from
 * the map into the avatar renderer; this surface never owns or mutates camera
 * state and never publishes viewport or position telemetry.
 */
export interface AvatarLayerContract {
  /** Fetch and decode known study assets without asserting world presence. */
  preload?(models: readonly BodyModelId[]): Promise<void>;
  upsert(handle: AvatarHandle): void;
  remove(id: string): void;
  setCamera(camera: MapCamera): void;
}

/**
 * Which drone a system prop is. `xping` is the informer's own, the default.
 * The other two are the city's ambient traffic, renderer-local scenery that
 * nobody owns: a `street` cargo drone that keeps to the streets, and a small
 * `yard` scout that cuts through courtyards and park paths.
 */
export const XPING_CRUISE_MPS = 30;
export const XPING_ION_CRUISE_MPS = 36;
export type SystemDroneKind = "xping" | "xping-ion" | "street" | "yard";

/** xPing is renderer-local presentation and cannot enter the avatar catalogue. */
export interface SystemDroneHandle {
  readonly id: string;
  /** Omitted, `xping`. */
  readonly kind?: SystemDroneKind;
  readonly lngLat: readonly [number, number];
  readonly bearingDeg: number;
  readonly phase: number;
  readonly reducedMotion: boolean;
  /**
   * Metres the drone is raised over the ground the map draws, beneath its
   * own hover of 1.9 m at scale 1. Omitted, it hovers just over that ground.
   */
  readonly heightMeters?: number;
  /** Banking into a turn: degrees, positive lowers the right side. */
  readonly rollDeg?: number;
  /** Leaning into speed: degrees, positive lowers the nose. */
  readonly pitchDeg?: number;
  /** Size against the 1.2 m drone; omitted, 1. */
  readonly scale?: number;
  /**
   * How worn its engine is, from 0 to 1: it smokes and sparks more the
   * more is spent. Omitted, the faint puff of a tired but sound drone.
   */
  readonly wear?: number;
  /**
   * How fast it flies, in m/s. Above xPing's 30 m/s cruise the air gathers
   * into clots shed past it, thickest at its 90 m/s top. Omitted, none.
   */
  readonly speedMps?: number;
  /** Highest locally collected rarity during this flight, presentation only. */
  readonly lootAura?: FlightLootRarity;
}
export interface SystemDroneLayerContract {
  /**
   * Taps on the drone with this id. Only drones someone listens to are hit
   * tested, so a parked prop never takes a tap meant for a body beneath it.
   */
  subscribeActivation?(id: string, listener: () => void): () => void;
  /** True only once the prop has a mounted, hydrated 3D layer. */
  upsert(handle: SystemDroneHandle): boolean;
  remove(id: string): void;
}

/**
 * Which animal an ambient animal is. Like the ambient drones they are the
 * city's own scenery, renderer-local and owned by nobody: a dog or a cat on
 * the pavement, an eagle overhead, a piranha in the water, a squirrel in a
 * park.
 */
export type AmbientAnimalKind =
  "dog" | "cat" | "eagle" | "piranha" | "squirrel";

export const AMBIENT_ANIMAL_KINDS: readonly AmbientAnimalKind[] = [
  "dog",
  "cat",
  "eagle",
  "piranha",
  "squirrel",
];

/**
 * The clips each animal's asset carries, read off the asset itself. The kind
 * decides the clips: `as const` keeps each list literal, so the handle below
 * can admit only the clips its own kind has.
 */
export const AMBIENT_ANIMAL_CLIPS = {
  dog: ["idle", "walk"],
  cat: ["idle", "walk"],
  eagle: ["fly", "idle"],
  piranha: ["swim", "bite"],
  squirrel: ["idle", "run", "eat"],
} as const satisfies Record<AmbientAnimalKind, readonly string[]>;

/** Every clip any animal carries. */
export type AmbientAnimalClipId =
  (typeof AMBIENT_ANIMAL_CLIPS)[AmbientAnimalKind][number];

/** The clips one kind of animal carries. */
export type AmbientAnimalClipOf<K extends AmbientAnimalKind> =
  (typeof AMBIENT_ANIMAL_CLIPS)[K][number];

interface AmbientAnimalCommon {
  readonly id: string;
  readonly lngLat: readonly [number, number];
  readonly bearingDeg: number;
  /** Normalized [0, 1) phase, as an avatar's. */
  readonly clipPhase: number;
  /**
   * Metres over the ground the map draws: a bird's flight height. Omitted,
   * it stands, walks or swims on that ground, leaning with its slope.
   */
  readonly heightMeters?: number;
  readonly visible: boolean;
}

/**
 * One animal on the world. It is drawn at its true size, the way bodies are,
 * so it is only readable from street zoom in. Local presentation only: it is
 * never sent anywhere, and it is not evidence of anything. A handle is one
 * kind with that kind's clips; a `dog` in `bite` does not type-check.
 */
export type AmbientAnimalHandle = {
  readonly [K in AmbientAnimalKind]: AmbientAnimalCommon & {
    readonly kind: K;
    readonly clipId: AmbientAnimalClipOf<K>;
  };
}[AmbientAnimalKind];

export interface AmbientAnimalLayerContract {
  upsert(handle: AmbientAnimalHandle): void;
  remove(id: string): void;
}

export const DEFAULT_MAP_CAMERA: MapCamera = {
  center: [0, 0],
  zoom: 1,
  bearing: 0,
  pitch: 0,
};

export const DEFAULT_MAP_APPEARANCE: MapAppearance = "light";
export const DEFAULT_MAP_DIMENSION: MapDimension = "volumetric";

const AMBIENT_CLIPS: readonly AvatarClipId[] = [
  "idle",
  "walk",
  "turn_in_place",
];
const AMBIENT_SLOT_MS = 8_000;

export interface AmbientAvatarSample {
  readonly clipId: AvatarClipId;
  readonly clipPhase: number;
}

/** Pure, offline ambient sampling. No inference and no network input. */
export function sampleAmbientAvatar(
  seed: number,
  timeMs: number,
  reducedMotion = false,
): AmbientAvatarSample {
  if (reducedMotion) {
    return { clipId: "idle", clipPhase: 0 };
  }
  const slot = Math.floor(Math.max(0, timeMs) / AMBIENT_SLOT_MS);
  let value = (seed ^ Math.imul(slot + 1, 0x9e3779b1)) >>> 0;
  value ^= value << 13;
  value ^= value >>> 17;
  value ^= value << 5;
  const clipId = AMBIENT_CLIPS[(value >>> 0) % AMBIENT_CLIPS.length] ?? "idle";
  return {
    clipId,
    clipPhase: (Math.max(0, timeMs) % AMBIENT_SLOT_MS) / AMBIENT_SLOT_MS,
  };
}

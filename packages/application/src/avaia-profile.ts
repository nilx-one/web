// © 2026 aiaiaiai · aiaiaiai.org
// SPDX-License-Identifier: MPL-2.0

import type { WorldPosition } from "./avaia-movement-controller";

/**
 * The Avaia a Bond owns, as identity contract 8 keeps it.
 *
 * Configuration is what the owner decided and the service stored. It is never
 * what a device can run: a Bond configures its Avaia from a phone that could
 * not load a runtime, and an absent runtime does not make a configured Avaia
 * unconfigured. Nothing here is a protocol fact about two Bonds — this is one
 * owner naming what they own.
 */
export type AvaiaConfigurationState = "unconfigured" | "configured";

/**
 * The owner-published location for this Avaia, distinct from `WorldPosition`
 * as used by {@link AvaiaMovementController}: that position is local,
 * never-persisted presentation (see `avaia-walk.md`). This one is an explicit
 * coordinate the owner chose to publish, and the identity service stores it.
 */
export interface AvaiaLocationProjection {
  readonly coordinate: WorldPosition;
  /** Nonzero only after an explicit administrator journey. */
  readonly travelRevision?: string;
}

/** The owner-authenticated Avaia the identity service keeps. */
export interface AvaiaProfileProjection {
  /**
   * The full stored address. The service owns it, so it is carried whole
   * rather than rebuilt from a discriminator and a name this client assumed.
   */
  readonly pubDress: string;
  readonly ownerPubDress: string;
  readonly configurationState: AvaiaConfigurationState;
  /** Service-derived admin capability; never client-guessed. */
  readonly canTravel?: boolean;
  /** Absent while the owner has not published a location for this Avaia. */
  readonly location?: AvaiaLocationProjection;
  /**
   * The chassis the owner chose, as the service stores it. Absent while none
   * was chosen; the renderer resolves it, so an unknown value is never drawn.
   */
  readonly avatarModel?: string;
  /** The scale Core gives this Avaia's body; applied uniformly, never shown. */
  readonly avatarScale?: number;
}

export type AvaiaProfileReadResult =
  | { kind: "available"; profile: AvaiaProfileProjection }
  | { kind: "authentication-required" }
  | { kind: "service-unavailable" };

export type AvaiaProfileUpdateRejection =
  | "authentication-required"
  | "invalid-address"
  | "owner-discriminator-mismatch"
  | "unavailable"
  | "rate-limited";

export type AvaiaProfileUpdateResult =
  | { kind: "updated"; profile: AvaiaProfileProjection }
  | { kind: "rejected"; reason: AvaiaProfileUpdateRejection }
  | { kind: "service-unavailable" };

export type AvaiaLocationPublishRejection =
  "authentication-required" | "invalid-location" | "rate-limited";

export type AvaiaLocationPublishResult =
  | { kind: "published"; profile: AvaiaProfileProjection }
  | { kind: "rejected"; reason: AvaiaLocationPublishRejection }
  | { kind: "service-unavailable" };

/** Admin-only arrival after the owner confirms a real GPS observation. */
export type AvaiaTravelResult =
  | { kind: "arrived"; profile: AvaiaProfileProjection }
  | {
      kind: "rejected";
      reason:
        | "authentication-required"
        | "admin-required"
        | "avaia-unavailable"
        | "invalid-location"
        | "rate-limited";
    }
  | { kind: "service-unavailable" };

/** The owner choosing which chassis its Avaia is drawn from. */
export type AvaiaAvatarModelResult =
  | { kind: "chosen"; profile: AvaiaProfileProjection }
  | {
      kind: "rejected";
      reason:
        | "authentication-required"
        | "avaia-unavailable"
        | "unknown-model"
        | "rate-limited";
    }
  | { kind: "service-unavailable" };

/**
 * The Avaia profile capability, kept apart from `IdentityAccessPort` so a host
 * that has not reached contract 8 stays a valid identity client instead of
 * being required to answer for a capability its service does not publish.
 */
export interface AvaiaProfileAccessPort {
  readAvaiaProfile(): Promise<AvaiaProfileReadResult>;
  updateAvaiaProfile(pubDress: string): Promise<AvaiaProfileUpdateResult>;
  /** Publishes the owner-chosen location nested under this Avaia. */
  publishAvaiaLocation(
    position: WorldPosition,
  ): Promise<AvaiaLocationPublishResult>;
  /** Optional for older clients, never inferred from the pub_dress prefix. */
  travelAvaiaToBond?(position: WorldPosition): Promise<AvaiaTravelResult>;
  /** Optional for hosts whose service does not keep the Avaia's chassis yet. */
  chooseAvaiaAvatarModel?(model: string): Promise<AvaiaAvatarModelResult>;
}

/** Whether an identity client also answers for the Avaia profile. */
export function hasAvaiaProfileAccess(
  value: unknown,
): value is AvaiaProfileAccessPort {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as Partial<AvaiaProfileAccessPort>;
  return (
    typeof candidate.readAvaiaProfile === "function" &&
    typeof candidate.updateAvaiaProfile === "function" &&
    typeof candidate.publishAvaiaLocation === "function"
  );
}

export class ReadAvaiaProfile {
  public constructor(private readonly avaia: AvaiaProfileAccessPort) {}

  public async execute(): Promise<AvaiaProfileReadResult> {
    try {
      return await this.avaia.readAvaiaProfile();
    } catch {
      return { kind: "service-unavailable" };
    }
  }
}

export class UpdateAvaiaProfile {
  public constructor(private readonly avaia: AvaiaProfileAccessPort) {}

  public async execute(pubDress: string): Promise<AvaiaProfileUpdateResult> {
    try {
      return await this.avaia.updateAvaiaProfile(pubDress);
    } catch {
      return { kind: "service-unavailable" };
    }
  }
}

export class PublishAvaiaLocation {
  public constructor(private readonly avaia: AvaiaProfileAccessPort) {}

  public async execute(
    position: WorldPosition,
  ): Promise<AvaiaLocationPublishResult> {
    try {
      return await this.avaia.publishAvaiaLocation(position);
    } catch {
      return { kind: "service-unavailable" };
    }
  }
}

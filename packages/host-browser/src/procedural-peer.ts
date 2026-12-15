// © 2026 aiaiaiai · aiaiaiai.org
// SPDX-License-Identifier: MPL-2.0

/** One dedicated channel on a peer connection authenticated by signaling.
 * Payloads remain Core wire text so u64 epoch/sequence values retain precision.
 * The host passes accepted messages and the authenticated peer identity to Core.
 */
const LABEL = "nilx-one.procedural.snapshot.v1";
const LIMIT = 16 * 1024;
const encoder = new TextEncoder();

function fits(wire: string): boolean {
  return (
    wire.length > 0 &&
    wire.length <= LIMIT &&
    encoder.encode(wire).length <= LIMIT
  );
}

function attach(channel: RTCDataChannel, receive: (wire: string) => void) {
  const onMessage = (event: MessageEvent<unknown>) => {
    if (typeof event.data === "string" && fits(event.data)) receive(event.data);
  };
  channel.addEventListener("message", onMessage);
  let closed = false;
  return {
    /** False means the host should retain its latest full snapshot for retry. */
    send(wire: string): boolean {
      if (
        closed ||
        channel.readyState !== "open" ||
        channel.bufferedAmount > LIMIT ||
        !fits(wire)
      )
        return false;
      try {
        channel.send(wire);
        return true;
      } catch {
        return false;
      }
    },
    close(): void {
      closed = true;
      channel.removeEventListener("message", onMessage);
      channel.close();
    },
  };
}

/** Called by the offerer before creating its SDP offer. Full snapshots may
 * overtake one another; Core owns replay and epoch checks.
 */
export function offerProceduralChannel(
  peer: RTCPeerConnection,
  receive: (wire: string) => void,
) {
  return attach(
    peer.createDataChannel(LABEL, { ordered: false, maxRetransmits: 0 }),
    receive,
  );
}

/** Called by the answerer's datachannel dispatcher on the authenticated peer. */
export function acceptProceduralChannel(
  channel: RTCDataChannel,
  receive: (wire: string) => void,
) {
  if (
    channel.label !== LABEL ||
    channel.ordered ||
    channel.maxRetransmits !== 0
  )
    return null;
  return attach(channel, receive);
}

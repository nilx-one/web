// © 2026 aiaiaiai · aiaiaiai.org
// SPDX-License-Identifier: MPL-2.0

import { describe, expect, it, vi } from "vitest";

import { createIdentityHttpAdapter } from "./index";

const ID = "0123456789abcdef0123456789abcdef";

function adapter(response: Response) {
  const fetch = vi.fn(async () => response);
  const readActivationState = vi.fn(async () => ({
    kind: "unavailable" as const,
  }));
  return {
    fetch,
    readActivationState,
    http: createIdentityHttpAdapter({
      fetch,
      getAuthorization: () => undefined,
      core: { readActivationState },
    }),
  };
}

describe("client activation routes", () => {
  it("keeps the runtime receiver when reading the session", async () => {
    class Runtime {
      private readonly answer = { kind: "unavailable" as const };

      async readActivationState() {
        return this.answer;
      }
    }
    const core = new Runtime();
    const http = createIdentityHttpAdapter({
      fetch: async () => new Response("{}"),
      getAuthorization: () => undefined,
      core,
    });
    expect(await http.readActivationState()).toBe(
      await core.readActivationState(),
    );
  });

  it("hands every answer to Core, success or not", async () => {
    const { fetch, readActivationState, http } = adapter(
      new Response('{"error":{"code":"sync_incomplete"}}', { status: 409 }),
    );
    await http.completeActivation(ID, "ab12");
    const [path, init] = fetch.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(path).toBe(`/api/v1/session/activation/requests/${ID}/complete`);
    expect(init.method).toBe("POST");
    expect(init.headers).toMatchObject({
      "x-0x1-csrf": "1",
      "content-type": "application/json",
    });
    expect(init.body).toBe('{"digest":"ab12"}');
    expect(readActivationState).toHaveBeenCalledWith(
      false,
      '{"error":{"code":"sync_incomplete"}}',
    );
  });

  it("uploads raw bytes with the offset and total in the query", async () => {
    const { fetch, http } = adapter(new Response("{}"));
    await http.uploadActivationSyncPart(ID, 262144, 600000, new Uint8Array(3));
    const [path, init] = fetch.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(path).toBe(
      `/api/v1/session/activation/requests/${ID}/sync?offset=262144&total_bytes=600000`,
    );
    expect(init.method).toBe("PUT");
    expect(init.headers).toMatchObject({
      "x-0x1-csrf": "1",
      "content-type": "application/octet-stream",
    });
    expect((init.body as Blob).size).toBe(3);
  });

  it("reads the state without CSRF and downloads bytes as given", async () => {
    const state = adapter(new Response("{}"));
    await state.http.readActivationState();
    const [path, init] = state.fetch.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(path).toBe("/api/v1/session/activation");
    expect(init.headers).not.toHaveProperty("x-0x1-csrf");

    const part = adapter(new Response(new Uint8Array([1, 2, 3])));
    expect(await part.http.downloadActivationSyncPart(ID, 0)).toEqual({
      kind: "bytes",
      bytes: new Uint8Array([1, 2, 3]),
    });
    const missing = adapter(new Response("", { status: 409 }));
    expect(await missing.http.downloadActivationSyncPart(ID, 0)).toEqual({
      kind: "unavailable",
    });
  });

  it("parks, fetches and acknowledges parked data on its own routes", async () => {
    const { fetch, http } = adapter(new Response("{}"));
    await http.parkActivationPart(0, 10, new Uint8Array(10));
    await http.acknowledgeParked("ab12");
    const [parkPath, parkInit] = fetch.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(parkPath).toBe("/api/v1/session/parked?offset=0&total_bytes=10");
    expect(parkInit.method).toBe("PUT");
    expect(parkInit.headers).toMatchObject({
      "x-0x1-csrf": "1",
      "content-type": "application/octet-stream",
    });
    const [ackPath, ackInit] = fetch.mock.calls[1] as unknown as [
      string,
      RequestInit,
    ];
    expect(ackPath).toBe("/api/v1/session/parked/ack");
    expect(ackInit.body).toBe('{"digest":"ab12"}');

    const bytes = adapter(new Response(new Uint8Array([1, 2, 3])));
    expect(await bytes.http.downloadParkedPart(262144)).toEqual({
      kind: "bytes",
      bytes: new Uint8Array([1, 2, 3]),
    });
    const [downloadPath] = bytes.fetch.mock.calls[0] as unknown as [string];
    expect(downloadPath).toBe("/api/v1/session/parked?offset=262144");
    const missing = adapter(new Response("{}", { status: 404 }));
    expect(await missing.http.downloadParkedPart(0)).toEqual({
      kind: "unavailable",
    });
  });

  it("dismisses a missed attempt with CSRF and reads the password change", async () => {
    const dismiss = adapter(new Response("{}"));
    await dismiss.http.dismissMissedAttempt(ID);
    const [path, init] = dismiss.fetch.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(path).toBe(`/api/v1/session/activation/missed/${ID}/dismiss`);
    expect(init.method).toBe("POST");
    expect(init.headers).toMatchObject({ "x-0x1-csrf": "1" });

    const config = (body: unknown) =>
      adapter(
        new Response(JSON.stringify(body)),
      ).http.readPasswordChangeUrl?.();
    expect(
      await config({
        enabled: true,
        password_change_url: "https://auth.aiaiaiai.org/password?client_id=0x1",
      }),
    ).toBe("https://auth.aiaiaiai.org/password?client_id=0x1");
    expect(
      await config({ password_change_url: "javascript:alert(1)" }),
    ).toBeNull();
    expect(await config({ enabled: false })).toBeNull();
    expect(
      await adapter(
        new Response("", { status: 503 }),
      ).http.readPasswordChangeUrl?.(),
    ).toBeNull();
  });
});

import http from "node:http";
import net from "node:net";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ipv6LoopbackAvailable } from "../src/index.js";

/** Every message in an error and its `cause` chain, joined. */
function errorText(error: unknown): string {
  const parts: string[] = [];
  let current: unknown = error;
  while (current instanceof Error) {
    parts.push(current.message);
    current = current.cause;
  }
  return parts.join(" <- ");
}

/** Resolves with the error a client emits or throws, or rejects if it connects. */
function connectionError(start: () => { on(event: "error", cb: (e: Error) => void): unknown }) {
  return new Promise<string>((resolve, reject) => {
    try {
      const client = start();
      client.on("error", (e) => resolve(errorText(e)));
      setTimeout(() => reject(new Error("no error within 2 s: connection was not blocked")), 2000);
    } catch (e) {
      resolve(errorText(e));
    }
  });
}

describe("test-pyramid", () => {
  let server: http.Server;
  let port: number;

  beforeAll(async () => {
    server = http.createServer((_req, res) => res.end("ok"));
    // Listen on every local address the machine supports.
    const host = (await ipv6LoopbackAvailable()) ? "::" : "0.0.0.0";
    await new Promise<void>((resolve) => server.listen(0, host, resolve));
    port = (server.address() as AddressInfo).port;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it("AC-2: fetch to a non-local host is rejected by the network guard", async () => {
    const error = await fetch("https://example.com").then(
      () => "",
      (e: unknown) => errorText(e),
    );
    expect(error).toContain("network guard");
    expect(error).toContain("example.com:443");
  });

  it("AC-3: http.request to a non-local host is blocked by the network guard", async () => {
    const error = await connectionError(() => http.get("http://example.com/"));
    expect(error).toContain("network guard");
    expect(error).toContain("example.com:80");
  });

  it("AC-3: net.connect to a non-local address is blocked by the network guard", async () => {
    const error = await connectionError(() => net.connect(80, "203.0.113.1"));
    expect(error).toContain("network guard");
    expect(error).toContain("203.0.113.1:80");
  });

  it("AC-4: requests to 127.0.0.1 and localhost reach a local server", async () => {
    for (const host of ["127.0.0.1", "localhost"]) {
      const res = await fetch(`http://${host}:${port}/`);
      expect(res.status, host).toBe(200);
      expect(await res.text()).toBe("ok");
    }
  });

  it("AC-4: requests to [::1] are allowed by the network guard", async () => {
    if (await ipv6LoopbackAvailable()) {
      const res = await fetch(`http://[::1]:${port}/`);
      expect(res.status).toBe(200);
    } else {
      // No IPv6 on this machine: the connection fails, but not because of the guard.
      const error = await connectionError(() => net.connect(port, "::1"));
      expect(error).not.toContain("network guard");
    }
  });
});

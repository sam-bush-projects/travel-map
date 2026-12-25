import { isIP } from "node:net";

/** True for hosts a unit test may reach: loopback names and addresses. */
export function isLocalHost(host: string | undefined): boolean {
  if (host === undefined || host === "") return true; // Node's default host is localhost
  const h = host.replace(/^\[|\]$/g, "").toLowerCase();
  if (h === "localhost" || h.endsWith(".localhost")) return true;
  if (isIP(h) === 4) return h.startsWith("127.");
  if (isIP(h) === 6) {
    if (h === "::1" || h === "0:0:0:0:0:0:0:1") return true;
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(h);
    return mapped?.[1]?.startsWith("127.") ?? false;
  }
  return false;
}

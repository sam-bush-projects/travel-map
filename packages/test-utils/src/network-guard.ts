// Network guard for unit tests. Load it through Vitest `setupFiles`.
// Every client (fetch, http, https, tls, net) connects through
// net.Socket.prototype.connect, so wrapping it blocks them all before any
// DNS lookup or connection. Only local hosts are allowed.
// This prevents accidents; it is not a security boundary.
import net from "node:net";
import { isLocalHost } from "./hosts.js";

interface Target {
  host?: string;
  port?: number | string;
  path?: string;
}

/** The target of a Socket#connect call, in any of its argument forms. */
function targetOf(args: unknown[]): Target {
  let first = args[0];
  // net.connect() passes its normalized arguments as one array.
  if (Array.isArray(first)) first = first[0];
  if (typeof first === "string" && Number.isNaN(Number(first))) return { path: first };
  if (typeof first === "number" || typeof first === "string") {
    const host = typeof args[1] === "string" ? args[1] : undefined;
    return host === undefined ? { port: first } : { port: first, host };
  }
  return (first ?? {}) as Target;
}

const GUARDED = Symbol.for("ai-bootstrap.network-guard");
type Connect = (this: net.Socket, ...args: unknown[]) => net.Socket;
const proto = net.Socket.prototype as unknown as Record<PropertyKey, unknown> & {
  connect: Connect;
};

if (!proto[GUARDED]) {
  const original = proto.connect;
  proto.connect = function guardedConnect(this: net.Socket, ...args: unknown[]) {
    const target = targetOf(args);
    // A Unix socket has a `path` and no host or port. `http` also passes the
    // URL path as `path`, together with host and port: that is TCP.
    const unixSocket =
      target.path !== undefined && target.host === undefined && target.port === undefined;
    if (!unixSocket && !isLocalHost(target.host)) {
      throw new Error(
        `network guard: blocked connection to ${target.host}:${target.port}. ` +
          "Unit tests may only reach local hosts; use the integration tier for real services.",
      );
    }
    return original.apply(this, args);
  };
  proto[GUARDED] = true;
}

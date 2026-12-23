/**
 * Listening where another machine can reach the server (the hosted mode of
 * docs/design/direction.md): one address or host name, named by the person who starts it.
 *
 * Two things hold here and nowhere above, so that no caller can leave them out: the server does
 * not start open (`LOCAL_ACCESS` is refused), and it answers only to the name it was started
 * under, as the loopback server answers only to its own (`src/ui/server/http.ts`).
 */
import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import { type AddressInfo, isIPv6 } from "node:net";
import type { MiddlewareHandler } from "hono";
import { HttpError } from "../../ui/server/http.js";
import { type Access, LOCAL_ACCESS } from "./access.js";
import type { AppEnv } from "./policy.js";

/** This machine's own addresses, by each name a person may give them. */
const LOOPBACK = new Set(["127.0.0.1", "localhost", "::1", "[::1]"]);

/** Every address of the machine at once: no `Host` names it, so the server cannot check one. */
const EVERY_ADDRESS = new Set(["0.0.0.0", "::", "[::]"]);

export function isLoopback(host: string): boolean {
  return LOOPBACK.has(host.toLowerCase());
}

/** Why a server cannot be started on `host`: said before a store, a port or a lock is opened. */
export class NetworkRefusedError extends Error {}

/** The address without the brackets a person may write around an IPv6 one. */
const bare = (host: string) => host.replace(/^\[(.*)\]$/, "$1");

/** The `Host` a request to `host` and `port` carries. */
function hostHeader(host: string, port: number): string {
  const name = bare(host).toLowerCase();
  return isIPv6(name) ? `[${name}]:${port}` : `${name}:${port}`;
}

/** The page's address on `host` and `port`. */
export function networkUrl(host: string, port: number): string {
  return `http://${hostHeader(host, port)}/`;
}

const everyAddress = (host: string) =>
  new NetworkRefusedError(
    `--host ${host}: name the one address or host name people reach this server by; it answers to no other`,
  );

/** Refuses a server on `host` that would be open, or that could not tell its own name. */
export function checkNetwork(host: string, access: Access | undefined): void {
  if (EVERY_ADDRESS.has(host)) throw everyAddress(host);
  if (access === undefined || access === LOCAL_ACCESS)
    throw new NetworkRefusedError(
      `--host ${host}: a control room that other machines can reach does not start without access control`,
    );
}

/** 403 unless `Host` is the name the server was started under, with its port. */
export function namedHostOnly(
  host: string,
  port: () => number,
): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    if (c.env.incoming.headers.host?.toLowerCase() !== hostHeader(host, port()))
      throw new HttpError(
        403,
        "forbidden: this server answers only to the name it was started under",
      );
    await next();
  };
}

interface NetworkServer {
  port: number;
  /** The address listened on; none once closed. */
  addresses(): AddressInfo[];
  close(): Promise<void>;
}

/** Serves `handler` on `host`, never without `access`; port 0 picks a free one. */
export async function listenOnNetwork(
  handler: (req: IncomingMessage, res: ServerResponse) => void,
  wanted: number,
  host: string,
  access: Access | undefined,
): Promise<NetworkServer> {
  checkNetwork(host, access);
  const server = createServer(handler);
  await new Promise<void>((listening, failed) => {
    const onError = (error: NodeJS.ErrnoException) =>
      failed(
        new NetworkRefusedError(
          error.code === "EADDRINUSE"
            ? `port ${wanted} on ${host} is in use; choose another with --port <n> (or --port 0 for a free one)`
            : `--host ${host}: cannot listen there (${error.code ?? error.message})`,
        ),
      );
    server.once("error", onError);
    server.listen({ port: wanted, host: bare(host), exclusive: true }, () => {
      server.off("error", onError);
      listening();
    });
  });
  // Not a string: this server listens on TCP, never on a pipe or a socket file.
  const addresses = () => {
    const address = server.address();
    return address instanceof Object ? [address] : [];
  };
  const close = () =>
    new Promise<void>((done) => {
      server.close(() => done());
      server.closeAllConnections();
    });
  // A name that led to every address after all (`0`, another spelling of `::`).
  if (addresses().some((a) => EVERY_ADDRESS.has(a.address))) {
    await close();
    throw everyAddress(host);
  }
  return {
    port: addresses()[0]?.port ?? wanted,
    addresses,
    close,
  };
}

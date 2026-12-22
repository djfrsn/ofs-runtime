/**
 * Listening for a control room's server: 127.0.0.1, and ::1 on the same port when the machine
 * has it. There is no way to name another address here, so no server built on it can be reached
 * from another machine.
 */
import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from "node:http";
import type { AddressInfo } from "node:net";

/** The port is taken on 127.0.0.1. */
export class UiPortBusyError extends Error {
  readonly port: number;

  constructor(port: number) {
    super(
      `port ${port} on 127.0.0.1 is in use; choose another with --port <n> (or --port 0 for a free one)`,
    );
    this.port = port;
  }
}

/** What answers a request; `port` is the one the server listens on. */
type LoopbackHandler = (
  req: IncomingMessage,
  res: ServerResponse,
  port: number,
) => void;

interface LoopbackServer {
  port: number;
  /** Every address listened on (loopback only). */
  addresses(): AddressInfo[];
  /** Stops listening and drops every open connection. */
  close(): Promise<void>;
}

/** The address a server listens on, while it listens on one; a closed server is on none. */
function listeningAddress(server: Server): AddressInfo[] {
  const address = server.address();
  // Not a string: this server listens on TCP, never on a pipe or a socket file.
  return address instanceof Object ? [address] : [];
}

/** The address of a server that has just started listening on TCP. */
function boundAddress(server: Server): AddressInfo {
  const [address] = listeningAddress(server);
  if (address === undefined) throw new Error("the server is not listening");
  return address;
}

function listen(server: Server, port: number, host: string): Promise<void> {
  return new Promise((resolveListen, reject) => {
    const onError = (error: Error) => {
      server.off("listening", onListening);
      reject(error);
    };
    const onListening = () => {
      server.off("error", onError);
      resolveListen();
    };
    server.once("error", onError);
    server.once("listening", onListening);
    server.listen({ port, host, exclusive: true });
  });
}

/** Serves `handler` on loopback; port 0 picks a free one. */
export async function listenOnLoopback(
  handler: LoopbackHandler,
  wanted: number,
): Promise<LoopbackServer> {
  let port = 0;
  const answer = (req: IncomingMessage, res: ServerResponse) =>
    handler(req, res, port);
  const v4 = createServer(answer);
  try {
    await listen(v4, wanted, "127.0.0.1");
  } catch (error) {
    if (
      error instanceof Error &&
      "code" in error &&
      error.code === "EADDRINUSE"
    )
      throw new UiPortBusyError(wanted);
    throw error;
  }
  port = boundAddress(v4).port;
  const servers: Server[] = [v4];
  // IPv6 loopback on the same port, when the machine has one; nothing else.
  const v6 = createServer(answer);
  try {
    await listen(v6, port, "::1");
    servers.push(v6);
  } catch {
    v6.close();
  }
  return {
    port,
    addresses: () => servers.flatMap(listeningAddress),
    close: async () => {
      await Promise.all(
        servers.map(
          (s) =>
            new Promise<void>((done) => {
              s.close(() => done());
              s.closeAllConnections();
            }),
        ),
      );
    },
  };
}

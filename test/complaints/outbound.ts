/**
 * What this process sends out while `work` runs: each connection it opens and each program it starts,
 * as Node itself reports them, so that no module has to say what it sends.
 */
import { ChildProcess } from "node:child_process";
import { subscribe, unsubscribe } from "node:diagnostics_channel";
import { z } from "zod";

interface Outbound {
  /** One entry for each connection or request, by the channel that reported it. */
  connections: string[];
  /** The command lines, without the ids of tasks and in order of the alphabet. */
  programs: string[];
}

/** What Node sends on the channel `child_process`. */
const Started = z.object({ process: z.instanceof(ChildProcess) });

const CONNECTIONS = [
  "net.client.socket",
  "http.client.request.start",
  "undici:request:create",
  "udp.socket",
];

export async function outbound(work: () => Promise<void>): Promise<Outbound> {
  const connections: string[] = [];
  const children: ChildProcess[] = [];
  const connected = (_message: unknown, name: string | symbol) => {
    connections.push(String(name));
  };
  const started = (message: unknown) => {
    children.push(Started.parse(message).process);
  };
  for (const name of CONNECTIONS) subscribe(name, connected);
  subscribe("child_process", started);
  try {
    await work();
  } finally {
    for (const name of CONNECTIONS) unsubscribe(name, connected);
    unsubscribe("child_process", started);
  }
  // The channel reports a process before it has its arguments, so they are read here.
  const programs = children.map(({ spawnargs }) =>
    spawnargs.join(" ").replace(/\bt-[a-z0-9]{4,16}\b/g, "t-ID"),
  );
  return { connections, programs: programs.toSorted() };
}

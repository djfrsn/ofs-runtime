/**
 * Helpers for the MCP tests: a real MCP client connected in memory to the server, over a runtime
 * with a temporary `OFS_HOME`, the fake agent and a fake spawn (so no runtime process starts).
 */
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import type { SpawnRequest } from "../../src/mcp/autostart.js";
import { createMcpServer } from "../../src/mcp/server.js";
import {
  openRuntime,
  type DriverFactory,
  type Runtime,
} from "../../src/runtime/runtime.js";

export interface Connected {
  client: Client;
  runtime: Runtime;
  spawns: SpawnRequest[];
  logs: string[];
  /** Calls a tool; returns the parsed JSON (or the error text, with `isError`). */
  call(
    name: string,
    args?: Record<string, unknown>,
  ): Promise<{ isError: boolean; json: unknown; text: string }>;
  close(): Promise<void>;
}

export function homeEnv(
  home: string,
  extra: NodeJS.ProcessEnv = {},
): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env, ...extra, OFS_HOME: home };
  delete env["OFS_AGENT_SESSION"];
  return env;
}

export async function connect(options: {
  home: string;
  cwd?: string;
  driverFactory?: DriverFactory;
  spawnPid?: number;
  env?: NodeJS.ProcessEnv;
}): Promise<Connected> {
  const runtime = openRuntime({
    env: homeEnv(options.home, options.env),
    pollMs: 20,
    ...(options.cwd ? { cwd: options.cwd } : {}),
    ...(options.driverFactory ? { driverFactory: options.driverFactory } : {}),
  });
  const spawns: SpawnRequest[] = [];
  const logs: string[] = [];
  const server = createMcpServer({
    runtime,
    log: (line) => logs.push(line),
    autoStart: {
      cliEntry: "fake-cli-entry.js",
      spawn: (request) => {
        spawns.push(request);
        return options.spawnPid !== undefined ? { pid: options.spawnPid } : {};
      },
    },
  });
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "ofs-test-client", version: "0.0.0" });
  await server.connect(serverTransport);
  await client.connect(clientTransport);
  return {
    client,
    runtime,
    spawns,
    logs,
    async call(name, args = {}) {
      const result = (await client.callTool({
        name,
        arguments: args,
      })) as CallToolResult;
      const first = result.content[0];
      const text = first && first.type === "text" ? first.text : "";
      let json: unknown;
      try {
        json = JSON.parse(text);
      } catch {
        json = undefined;
      }
      return { isError: result.isError === true, json, text };
    },
    async close() {
      await client.close();
      await server.close();
      await runtime.close();
    },
  };
}

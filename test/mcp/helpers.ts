/**
 * Helpers for the MCP tests: a real MCP client connected in memory to the server, over a runtime
 * with a temporary `OFS_HOME`, the fake agent and a fake spawn (so no runtime process starts).
 */
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { CallToolResultSchema } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { join } from "node:path";
import type { SpawnRequest } from "../../src/mcp/autostart.js";
import { createMcpServer } from "../../src/mcp/server.js";
import { registerFactory } from "../../src/registry/registry.js";
import {
  openRuntime,
  type DriverFactory,
  type Runtime,
  type RuntimeOptions,
} from "../../src/runtime/runtime.js";
import { makeRepo, writeFactory } from "../runtime/helpers.js";

/** The arguments of a tool call, as the MCP client takes them. */
export type ToolArguments = NonNullable<
  Parameters<Client["callTool"]>[0]["arguments"]
>;

// The tool results the tests read, parsed from the JSON text of a result. Loose objects: a key
// a schema does not name is kept, so what a test compares is what the server sent.

export const StartResult = z.looseObject({
  task: z.looseObject({
    taskId: z.string(),
    status: z.string(),
    factory: z.string(),
  }),
  factory: z.looseObject({ name: z.string(), id: z.string() }),
  runtimeProcess: z.string(),
  runtimePid: z.number().optional(),
  next: z.string(),
});

export const FactoryList = z.looseObject({
  factories: z.array(
    z.looseObject({
      name: z.string(),
      repositories: z
        .array(
          z.looseObject({
            repository: z.string(),
            checkout: z.string().nullable(),
          }),
        )
        .optional(),
      tasks: z.looseObject({
        running: z.number(),
        queued: z.number(),
        waitingGate: z.number(),
        waitingRetry: z.number(),
      }),
      openGates: z.number(),
    }),
  ),
  hint: z.string().optional(),
});

export const TaskList = z.looseObject({
  tasks: z.array(
    z.looseObject({
      taskId: z.string(),
      factory: z.string(),
      status: z.string(),
    }),
  ),
});

const OpenGate = z.looseObject({
  gateId: z.string(),
  factory: z.string(),
  taskId: z.string(),
  /** The ticket key of the gate's task, when it carries one (`ofs run --ticket`). */
  ticket: z.string().optional(),
  stage: z.string(),
  gate: z.string(),
  question: z.string(),
  presented: z.string(),
  allowedAnswers: z.union([
    z.array(z.string()),
    z.looseObject({ freeText: z.string() }),
  ]),
  ageSeconds: z.number(),
  humanRunsOneOf: z.array(z.string()),
  /** The standing statement that only the human answers; `note` is the gate's note (393). */
  humanAnswersOnly: z.string(),
});

export const GateList = z.looseObject({
  openGates: z.array(OpenGate),
  note: z.string(),
});

export const TaskDetail = z.looseObject({
  taskId: z.string(),
  /** The task's ticket key, when it carries one (`ofs run --ticket`). */
  ticket: z.string().optional(),
  status: z.string(),
  meaning: z.string(),
  position: z.looseObject({ stage: z.string().optional() }),
  openGate: OpenGate.nullable(),
  answeredGates: z.array(
    z.looseObject({
      gateId: z.string(),
      stage: z.string(),
      gate: z.string(),
      choice: z.string().optional(),
      answeredBy: z.string().optional(),
    }),
  ),
  outputs: z.record(
    z.string(),
    z.looseObject({ visit: z.number(), outputs: z.json() }),
  ),
});

export const TaskLog = z.looseObject({
  /** The task the `task` argument named: its id, also when a ticket key was passed. */
  taskId: z.string(),
  /** The task's ticket key, when it carries one. */
  ticket: z.string().optional(),
  log: z.string(),
  totalLines: z.number(),
  shownLines: z.number(),
});

/** A tool's result: whether it is an error, its text, and the text parsed as JSON when it is JSON. */
interface ToolCall {
  isError: boolean;
  json: unknown;
  text: string;
}

export interface Connected {
  client: Client;
  runtime: Runtime;
  spawns: SpawnRequest[];
  logs: string[];
  /** Calls a tool; returns the parsed JSON (or the error text, with `isError`). */
  call(name: string, args?: ToolArguments): Promise<ToolCall>;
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
  /** The clock of the stores this server reads (gate ages, the staleness of a gate's note). */
  now?: () => number;
}): Promise<Connected> {
  const runtimeOptions: RuntimeOptions = {
    env: homeEnv(options.home, options.env),
    pollMs: 20,
  };
  if (options.now) runtimeOptions.now = options.now;
  if (options.cwd) runtimeOptions.cwd = options.cwd;
  if (options.driverFactory)
    runtimeOptions.driverFactory = options.driverFactory;
  const runtime = openRuntime(runtimeOptions);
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
      const result = CallToolResultSchema.parse(
        await client.callTool({ name, arguments: args }),
      );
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

/** Two factories, each driving one repository with a checkout that has a matching remote. */
export async function twoFactories(temp: (prefix: string) => string) {
  const home = temp("home");
  const env = homeEnv(home);
  const webDir = writeFactory(temp("web"), {
    name: "web-factory",
    repositories: [{ owner: "acme-test", name: "web" }],
  });
  const docsDir = writeFactory(temp("docs"), {
    name: "docs-factory",
    repositories: [{ owner: "acme-test", name: "docs" }],
  });
  const webRepo = makeRepo(
    join(temp("repo"), "web"),
    "git@github.com:acme-test/web.git",
  );
  const docsRepo = makeRepo(
    join(temp("repo"), "docs"),
    "https://github.com/acme-test/docs.git",
  );
  const web = (
    await registerFactory(webDir, {
      env,
      checkouts: { "acme-test/web": webRepo },
    })
  ).factory;
  const docs = (await registerFactory(docsDir, { env })).factory;
  return { home, env, web, docs, webDir, docsDir, webRepo, docsRepo };
}

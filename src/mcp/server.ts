/**
 * The MCP server (`ofs mcp`): lets the user's own coding agent start tasks in a factory and read
 * their state, and rename one. It has no tool that answers a gate, cancels or retries a
 * task, registers a factory or changes the machine config; a gate is answered only by the human,
 * with `ofs answer` in their own terminal. See docs/mcp.md.
 *
 * Over stdio, stdout carries protocol messages only; logs go to stderr.
 */
import type { Readable, Writable } from "node:stream";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import type { Runtime } from "../runtime/runtime.js";
import { packageVersion } from "../runtime/version.js";
import type { AutoStartOptions } from "./autostart.js";
import { errorText, isExpectedError } from "./errors.js";
import {
  renameSchema,
  type RenameTaskResult,
  renameTaskTool,
} from "./rename-tool.js";
import {
  getTaskLogTool,
  getTaskTool,
  listFactoriesTool,
  listGatesTool,
  listTasksTool,
  NoFactoryError,
  schemas,
  startTaskTool,
  type ToolContext,
  type ToolResult,
} from "./tools.js";

export const SERVER_NAME = "ofs";

const INSTRUCTIONS =
  "Software factories registered with ofs-runtime run tasks through their blueprints. Use start_task to hand work to a " +
  "factory (pass cwd), and get_task, list_tasks, list_gates and get_task_log to read state. When a task waits at a gate, " +
  "show the human the question, what was presented, the allowed answers and the `ofs answer` command; only the human runs " +
  "it, in their own terminal. Never run ofs answer, ofs cancel, ofs pause, ofs stop, ofs resume, ofs retry, ofs reopen or ofs accept yourself, never edit the " +
  "files under $OFS_HOME, and do not poll in a tight loop.";

/** The tools: name and description. Tests compare this list with what a client sees. */
export const TOOL_DESCRIPTIONS = {
  list_factories:
    "List the software factories on this machine: name, id, folder, the repositories each one drives (with the local checkout), " +
    "and how many of its tasks are running, queued or waiting at a gate, and how many gates are open. Read only.",
  start_task:
    "Hand a piece of work to a software factory: creates a task (queued) for the request and returns its id, the factory, " +
    "and what happens next. The factory is the one named by `factory`, else the one chosen by `cwd` (inside a factory folder, " +
    "or the factory that drives the git repository checked out at `cwd`); always pass your working directory as `cwd`. " +
    "If no runner is running, one is started in the background unless the machine config turns that off; the result says which.",
  rename_task:
    "Change the name of a task, the label people see, in any state of the task; an empty name takes it away. It changes nothing " +
    "the task does, and neither its ticket nor its branch.",
  get_task:
    "Read one task: status and what it means, position (scope, phase, stage), the open gate if any (question, what was presented, " +
    "allowed answers, and the command the human runs), accepted outputs so far, the failure reason, and the cost the agents reported. Read only.",
  list_tasks:
    "List tasks, newest first (at most 50): id, factory, status, request. Filter by factory and status. Read only.",
  list_gates:
    "List the gates waiting for the human, oldest first, for every factory or one: factory, task, stage, gate name, the question, " +
    "what was presented, the allowed answers, age, and the exact `ofs answer` command the human runs in their own terminal. " +
    "You must not run that command yourself or answer for the human. Read only.",
  get_task_log:
    "Read the last lines of a task's event log in readable form (default 40 lines, at most 200, bounded in size). Read only.",
} as const;

type ToolName = keyof typeof TOOL_DESCRIPTIONS;

export interface McpServerOptions {
  runtime: Runtime;
  autoStart?: AutoStartOptions;
  /** Log lines (stderr by default). */
  log?: (line: string) => void;
}

type Answer = ToolResult | RenameTaskResult;

function ok(value: Answer): CallToolResult {
  return { content: [{ type: "text", text: JSON.stringify(value) }] };
}

/** Builds the server with its tools. Connect it to a transport; the caller owns the runtime. */
export function createMcpServer(options: McpServerOptions): McpServer {
  const ctx: ToolContext = {
    runtime: options.runtime,
    autoStart: options.autoStart ?? {},
  };
  const log =
    options.log ??
    ((line: string) => void process.stderr.write(`ofs mcp: ${line}\n`));
  const server = new McpServer(
    { name: SERVER_NAME, version: packageVersion() },
    { instructions: INSTRUCTIONS },
  );

  const call = async (
    name: ToolName,
    fn: () => Answer | Promise<Answer>,
  ): Promise<CallToolResult> => {
    try {
      return ok(await fn());
    } catch (error) {
      if (!isExpectedError(error) && !(error instanceof NoFactoryError))
        log(
          `${name} failed: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`,
        );
      return {
        isError: true,
        content: [{ type: "text", text: errorText(error) }],
      };
    }
  };
  const readOnly = {
    readOnlyHint: true,
    destructiveHint: false,
    openWorldHint: false,
  };

  server.registerTool(
    "list_factories",
    {
      description: TOOL_DESCRIPTIONS.list_factories,
      inputSchema: schemas.list_factories,
      annotations: readOnly,
    },
    () => call("list_factories", () => listFactoriesTool(ctx)),
  );
  server.registerTool(
    "start_task",
    {
      description: TOOL_DESCRIPTIONS.start_task,
      inputSchema: schemas.start_task,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    (args) => call("start_task", () => startTaskTool(ctx, args)),
  );
  server.registerTool(
    "rename_task",
    {
      description: TOOL_DESCRIPTIONS.rename_task,
      inputSchema: renameSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    (args) => call("rename_task", () => renameTaskTool(ctx, args)),
  );
  server.registerTool(
    "get_task",
    {
      description: TOOL_DESCRIPTIONS.get_task,
      inputSchema: schemas.get_task,
      annotations: readOnly,
    },
    (args) => call("get_task", () => getTaskTool(ctx, args)),
  );
  server.registerTool(
    "list_tasks",
    {
      description: TOOL_DESCRIPTIONS.list_tasks,
      inputSchema: schemas.list_tasks,
      annotations: readOnly,
    },
    (args) => call("list_tasks", () => listTasksTool(ctx, args)),
  );
  server.registerTool(
    "list_gates",
    {
      description: TOOL_DESCRIPTIONS.list_gates,
      inputSchema: schemas.list_gates,
      annotations: readOnly,
    },
    (args) => call("list_gates", () => listGatesTool(ctx, args)),
  );
  server.registerTool(
    "get_task_log",
    {
      description: TOOL_DESCRIPTIONS.get_task_log,
      inputSchema: schemas.get_task_log,
      annotations: readOnly,
    },
    (args) => call("get_task_log", () => getTaskLogTool(ctx, args)),
  );
  return server;
}

/** The server's options, and the streams to serve on (the process's own by default). */
interface StdioServerOptions extends McpServerOptions {
  stdin?: Readable;
  stdout?: Writable;
}

/**
 * Serves over stdio until the client closes stdin (or the transport closes). Resolves when the
 * server has closed.
 */
export async function serveStdio(options: StdioServerOptions): Promise<void> {
  const server = createMcpServer(options);
  const stdin = options.stdin ?? process.stdin;
  const stdout = options.stdout ?? process.stdout;
  const transport = new StdioServerTransport(stdin, stdout);
  const closed = new Promise<void>((resolve) => {
    server.server.onclose = () => resolve();
  });
  const end = () => void server.close();
  stdin.once("end", end);
  stdin.once("close", end);
  // A client that is gone reads no answer, whatever its end of the input does.
  stdout.once("error", end);
  await server.connect(transport);
  try {
    await closed;
  } finally {
    stdin.off("end", end);
    stdin.off("close", end);
    stdout.off("error", end);
  }
}

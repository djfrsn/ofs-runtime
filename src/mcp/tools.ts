/**
 * The MCP tools: start a task and read state. Nothing here answers a gate, cancels or retries a
 * task, registers a factory or changes the machine config; those act for the human and are
 * only in the CLI (`src/runtime/human.ts`), which this module does not import.
 */
import { z } from "zod";
import { renderLogText } from "../exec/log.js";
import type { RepoRef } from "../model/types.js";
import {
  findCheckout,
  selectFactory,
  declaredRepositories,
} from "../registry/registry.js";
import {
  getTask,
  listFactories,
  listOpenGates,
  listTasks,
  readTaskLog,
  startTask,
} from "../runtime/api.js";
import { pidAlive } from "../runtime/machine.js";
import type { Runtime } from "../runtime/runtime.js";
import {
  ensureRuntimeProcess,
  type AutoStartOptions,
  type RuntimeProcessState,
} from "./autostart.js";
import {
  agentGate,
  agentTask,
  agentTaskDetail,
  cut,
  HUMAN_ONLY_NOTE,
  statusMeaning,
} from "./records.js";

export const TASK_STATUSES = [
  "queued",
  "running",
  "waiting_gate",
  "completed",
  "failed",
  "cancelled",
] as const;

const NO_FACTORY_HINT =
  "No factory is registered on this machine. The user registers one in their own terminal: ofs register <factory folder> " +
  "(and maps the repository it drives: ofs checkout <owner/name> <checkout folder>). Do not do the requested work yourself instead without asking.";

/** State the tools share for the life of the server. */
export interface ToolContext {
  runtime: Runtime;
  autoStart: AutoStartOptions;
  /** The runtime process this server started last, so two quick calls start only one. */
  lastSpawn?: { pid: number; at: number };
}

function repoText(r: RepoRef): string {
  return `${r.codeForge ? `${r.codeForge}:` : ""}${r.owner}/${r.name}`;
}

// ---------------------------------------------------------------------------
// Schemas
// ---------------------------------------------------------------------------

const taskId = z.string().min(1).describe("Task id, e.g. t-k3m9qa");

export const schemas = {
  list_factories: {},
  start_task: {
    request: z
      .string()
      .trim()
      .min(1)
      .max(20_000)
      .describe(
        "What the factory should do, in the user's words (with any detail they gave).",
      ),
    factory: z
      .string()
      .min(1)
      .optional()
      .describe("Factory name or id. Omit to choose by cwd."),
    cwd: z
      .string()
      .min(1)
      .optional()
      .describe(
        "Absolute path of your working directory (the user's checkout). The factory whose repositories include this checkout, or whose folder holds it, is chosen. Pass it whenever you omit factory.",
      ),
    stage: z
      .string()
      .min(1)
      .optional()
      .describe(
        "Start at this stage of the blueprint instead of its start. Only when the user asks for it.",
      ),
  },
  get_task: { task: taskId },
  list_tasks: {
    factory: z
      .string()
      .min(1)
      .optional()
      .describe("Factory name or id. Omit for every factory."),
    status: z
      .enum(TASK_STATUSES)
      .optional()
      .describe("Only tasks with this status."),
  },
  list_gates: {
    factory: z
      .string()
      .min(1)
      .optional()
      .describe("Factory name or id. Omit for every factory."),
  },
  get_task_log: {
    task: taskId,
    tail: z
      .number()
      .int()
      .min(1)
      .max(200)
      .optional()
      .describe(
        "How many of the last log lines to return (default 40, at most 200).",
      ),
  },
} as const;

type Args<K extends keyof typeof schemas> = z.infer<
  z.ZodObject<(typeof schemas)[K]>
>;

// ---------------------------------------------------------------------------
// Handlers: each returns a JSON-serializable value or throws.
// ---------------------------------------------------------------------------

export async function listFactoriesTool(ctx: ToolContext): Promise<unknown> {
  const { runtime } = ctx;
  const config = runtime.config();
  const summaries = listFactories(runtime);
  const factories = await Promise.all(
    summaries.map(async (f) => {
      const entry = config.factories.find((e) => e.id === f.id);
      let repositories:
        | Array<{ repository: string; checkout: string | null }>
        | undefined;
      let problem: string | undefined;
      try {
        const repos = entry ? await declaredRepositories(entry.path) : [];
        repositories = repos.map((r) => ({
          repository: repoText(r),
          checkout: findCheckout(config, r) ?? null,
        }));
      } catch (error) {
        problem = `cannot read factory.yaml: ${(error as Error).message}`;
      }
      return {
        name: f.name,
        id: f.id,
        path: f.path,
        ...(repositories ? { repositories } : {}),
        ...(problem ? { problem } : {}),
        tasks: {
          running: f.tasks.running,
          queued: f.tasks.queued,
          waitingGate: f.tasks.waiting_gate,
        },
        openGates: f.openGates,
      };
    }),
  );
  return {
    factories,
    ...(factories.length === 0 ? { hint: NO_FACTORY_HINT } : {}),
  };
}

function nextStep(state: RuntimeProcessState): string {
  switch (state) {
    case "already_running":
      return "A runtime process (ofs start) is running and will pick the task up. Check on it later with get_task; it may stop at a gate the human answers.";
    case "started":
      return "No runtime process was running, so one was started in the background (ofs start --drain); it runs the task and exits when nothing is left. Check on it later with get_task; it may stop at a gate the human answers.";
    case "not_running":
      return "The task is queued, but no runtime process is running and auto-start is off in the machine config (mcp.autoStart). Tell the user to run `ofs start` (or `ofs resume <task>`) in their own terminal.";
  }
}

export async function startTaskTool(
  ctx: ToolContext,
  args: Args<"start_task">,
): Promise<unknown> {
  const { runtime } = ctx;
  if (runtime.factories().length === 0) throw new NoFactoryError();
  const entry = await selectFactory({
    ...(args.factory !== undefined ? { factory: args.factory } : {}),
    cwd: args.cwd ?? runtime.cwd,
    env: runtime.env,
  });
  let created;
  try {
    created = await startTask(runtime, {
      request: args.request,
      factory: entry.id,
      detach: true,
      ...(args.stage !== undefined ? { entryStage: args.stage } : {}),
    });
  } finally {
    // Drop the validated factory from this long-lived process, so an edited factory is read again.
    await runtime.release(entry);
  }
  let state: RuntimeProcessState;
  let pid: number | undefined;
  const recent = ctx.lastSpawn;
  if (recent && Date.now() - recent.at < 30_000 && pidAlive(recent.pid)) {
    state = "started";
    pid = recent.pid;
  } else {
    const started = ensureRuntimeProcess(runtime, ctx.autoStart);
    state = started.state;
    pid = started.pid;
    if (started.pid !== undefined)
      ctx.lastSpawn = { pid: started.pid, at: Date.now() };
  }
  return {
    task: agentTask(created.task),
    factory: { name: entry.name, id: entry.id },
    runtimeProcess: state,
    ...(pid !== undefined ? { runtimePid: pid } : {}),
    next: nextStep(state),
  };
}

export function getTaskTool(ctx: ToolContext, args: Args<"get_task">): unknown {
  return agentTaskDetail(getTask(ctx.runtime, args.task));
}

export function listTasksTool(
  ctx: ToolContext,
  args: Args<"list_tasks">,
): unknown {
  const { runtime } = ctx;
  const factory =
    args.factory !== undefined ? runtime.factory(args.factory) : undefined;
  const tasks = listTasks(runtime, {
    ...(factory ? { factory } : {}),
    ...(args.status !== undefined ? { status: args.status } : {}),
  });
  // Newest first, at most 50.
  const newest = tasks.reverse();
  return {
    tasks: newest
      .slice(0, 50)
      .map((t) => ({ ...agentTask(t, 160), meaning: statusMeaning(t.status) })),
    ...(newest.length > 50 ? { more: newest.length - 50 } : {}),
    ...(runtime.factories().length === 0 ? { hint: NO_FACTORY_HINT } : {}),
  };
}

export function listGatesTool(
  ctx: ToolContext,
  args: Args<"list_gates">,
): unknown {
  const { runtime } = ctx;
  const factory =
    args.factory !== undefined ? runtime.factory(args.factory) : undefined;
  const gates = listOpenGates(runtime).filter(
    (g) => !factory || g.factory.id === factory.id,
  );
  return {
    openGates: gates.map(agentGate),
    note:
      gates.length > 0 ? HUMAN_ONLY_NOTE : "No gate is waiting for the human.",
    ...(runtime.factories().length === 0 ? { hint: NO_FACTORY_HINT } : {}),
  };
}

/** At most this many characters of log text in one result. */
export const LOG_MAX_CHARS = 12_000;

export function getTaskLogTool(
  ctx: ToolContext,
  args: Args<"get_task_log">,
): unknown {
  const { factory, events } = readTaskLog(ctx.runtime, args.task);
  const tail = args.tail ?? 40;
  const lines = renderLogText(events)
    .split("\n")
    .filter((l) => l !== "")
    .map((l) => cut(l, 400));
  let shown = lines.slice(-tail);
  while (shown.length > 1 && shown.join("\n").length > LOG_MAX_CHARS)
    shown = shown.slice(1);
  return {
    taskId: args.task,
    factory: factory.name,
    totalLines: lines.length,
    shownLines: shown.length,
    log: shown.join("\n"),
  };
}

/** No factory is registered: `start_task` cannot choose one. */
export class NoFactoryError extends Error {
  constructor() {
    super(NO_FACTORY_HINT);
  }
}

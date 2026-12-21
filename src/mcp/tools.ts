/**
 * The MCP tools: start a task and read state. Nothing here answers a gate, cancels or retries a
 * task, registers a factory or changes the machine config; those act for the human and are
 * only in the CLI (`src/runtime/human.ts`), which this module does not import.
 */
import { z } from "zod";
import { taskTicket } from "../deliver/state.js";
import { documentsProblem } from "../documents/attach.js";
import { listedCriteria } from "../exec/criteria.js";
import { parseEffort } from "../exec/effort.js";
import { renderLogText } from "../exec/log.js";
import type { RepoRef } from "../model/types.js";
import { factoryRepositories } from "../registry/factory-repositories.js";
import {
  findCheckout,
  selectFactory,
  type SelectOptions,
} from "../registry/registry.js";
import {
  getTask,
  listFactories,
  listOpenGates,
  listTasks,
  readTaskLog,
  startTask,
  type StartOptions,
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
  type AgentGate,
  type AgentTask,
  type AgentTaskDetail,
} from "./records.js";

const TASK_STATUSES = [
  "queued",
  "running",
  "waiting_gate",
  "waiting_retry",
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

const taskId = z
  .string()
  .min(1)
  .describe(
    "Task id, e.g. t-k3m9qa, or a ticket key that exactly one task of the registered factories carries, e.g. 0.2.5-2 (these tools take no factory, so a key two factories use names neither task)",
  );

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
    effort: z
      .array(z.string().min(1))
      .optional()
      .describe(
        "Reasoning level for this task only, in place of the level the machine config gives the role: `high` for the role `worker` (the one that does the work), or `reviewer=high` for another role. One entry per role. Only when the user asks for it; which levels an agent offers is its own business.",
      ),
    criteria: z
      .array(z.string().min(1))
      .optional()
      .describe(
        "The acceptance criteria of the request, one statement per entry, when the user gives them or the factory requires them (x-ofs.request.criteria: required): what must be true when the work is done, best written as given/when/then. They are recorded with the task as AC1, AC2, ... in this order, given to the implementing stages, and validated one by one by a review.",
      ),
    ticket: z
      .string()
      .min(1)
      .optional()
      .describe(
        "Key of the ticket or slice of the plan this task belongs to (for example OFS-13 or 0.2.5-2), when the user names one. It is shown wherever the task is, names the task wherever a task id does, and is in the name of the task's branch; the pull request's description links it through the factory's tracker. Letters, digits, ., -, _ and #, at most 64 characters, no leading . and no .., never the shape of a task id, and never a reserved Windows device name before a dot (CON., NUL., COM1., ...).",
      ),
    onto: z
      .string()
      .min(1)
      .optional()
      .describe(
        "A task of the same factory to start this one on top of, when the user asks for work that builds on a task that is not merged yet: its task id, or a ticket key only one task of that factory carries. Its workspace is prepared from that task's branch and its pull request is opened against it.",
      ),
    documents: z
      .array(
        z.object({
          name: z
            .string()
            .min(1)
            .describe(
              "File name of the document in the task, ending in .html, .htm, .md or .txt.",
            ),
          // No minimum: the rules are the kind, the name and the size, and `ofs run --attach`
          // takes an empty file, so the same document must come through here (decision 261).
          content: z.string().describe("The whole text of the document."),
        }),
      )
      .optional()
      .describe(
        "Documents to attach to the task: a spec, a design or a mock-up as a self-contained HTML page, Markdown or plain text. Each one at most 2 MiB, 8 MiB together. The stages of the task are given their text.",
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
// Results: what each tool returns, serialized as JSON.
// ---------------------------------------------------------------------------

/** A repository a factory drives, with the local checkout mapped to it. */
interface FactoryRepository {
  repository: string;
  checkout: string | null;
}

/** The name, id and folder of a factory, and what could or could not be read of its repositories. */
interface FactoryHead {
  name: string;
  id: string;
  path: string;
  repositories?: FactoryRepository[];
  problem?: string;
}

interface FactoryEntry extends FactoryHead {
  tasks: {
    running: number;
    queued: number;
    waitingGate: number;
    waitingRetry: number;
  };
  openGates: number;
}

interface FactoryListResult {
  factories: FactoryEntry[];
  hint?: string;
}

/** The task started, where, and the runtime process that will run it. */
interface StartedTask {
  task: AgentTask;
  factory: { name: string; id: string };
  runtimeProcess: RuntimeProcessState;
  runtimePid?: number;
}

interface StartTaskResult extends StartedTask {
  next: string;
}

interface ListedTask extends AgentTask {
  meaning: string;
}

interface TaskListResult {
  tasks: ListedTask[];
  more?: number;
  hint?: string;
}

interface GateListResult {
  openGates: AgentGate[];
  note: string;
  hint?: string;
}

interface TaskLogResult {
  taskId: string;
  /** The ticket key of the task, beside its id; absent when it carries none. */
  ticket?: string;
  factory: string;
  totalLines: number;
  shownLines: number;
  log: string;
}

/** What any tool returns. */
export type ToolResult =
  | FactoryListResult
  | StartTaskResult
  | AgentTaskDetail
  | TaskListResult
  | GateListResult
  | TaskLogResult;

// ---------------------------------------------------------------------------
// Handlers: each returns a JSON-serializable value or throws.
// ---------------------------------------------------------------------------

export async function listFactoriesTool(
  ctx: ToolContext,
): Promise<FactoryListResult> {
  const { runtime } = ctx;
  const config = runtime.config();
  const summaries = listFactories(runtime);
  const factories = await Promise.all(
    summaries.map(async (f): Promise<FactoryEntry> => {
      const entry = config.factories.find((e) => e.id === f.id);
      const head: FactoryHead = { name: f.name, id: f.id, path: f.path };
      try {
        // From the factory's source: a branch's factory.yaml as last fetched (414).
        const repos = entry ? await factoryRepositories(entry) : [];
        head.repositories = repos.map((r) => ({
          repository: repoText(r),
          checkout: findCheckout(config, r) ?? null,
        }));
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        head.problem = `cannot read factory.yaml: ${message}`;
      }
      return {
        ...head,
        tasks: {
          running: f.tasks.running,
          queued: f.tasks.queued,
          waitingGate: f.tasks.waiting_gate,
          waitingRetry: f.tasks.waiting_retry,
        },
        openGates: f.openGates,
      };
    }),
  );
  const result: FactoryListResult = { factories };
  if (factories.length === 0) result.hint = NO_FACTORY_HINT;
  return result;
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

/**
 * The options of one `start_task`, in the words of the runtime API. The fields the CLI also has
 * follow the same rules; what breaks one is a tool error before the task exists.
 */
function startOptionsOf(
  args: Args<"start_task">,
  factory: string,
): StartOptions {
  const start: StartOptions = { request: args.request, factory, detach: true };
  if (args.stage !== undefined) start.entryStage = args.stage;
  if (args.ticket !== undefined) start.ticket = args.ticket;
  if (args.onto !== undefined) start.onto = args.onto;
  if (args.effort !== undefined && args.effort.length > 0) {
    // The same forms and the same rules as `ofs run --effort`, with the rule in the message.
    const effort = parseEffort(args.effort);
    if ("problem" in effort) throw new Error(`effort: ${effort.problem}`);
    start.effort = effort.effort;
  }
  const criteria = listedCriteria(args.criteria);
  if (criteria !== undefined) start.criteria = criteria;
  if (args.documents !== undefined && args.documents.length > 0) {
    const documents = args.documents.map((d) => ({
      name: d.name,
      content: d.content,
      source: d.name,
    }));
    // The same rules as `ofs run --attach`: a batch that breaks one is refused with the rule.
    const problem = documentsProblem(documents);
    if (problem !== undefined) throw new Error(`documents: ${problem}`);
    start.documents = documents;
  }
  return start;
}

export async function startTaskTool(
  ctx: ToolContext,
  args: Args<"start_task">,
): Promise<StartTaskResult> {
  const { runtime } = ctx;
  if (runtime.factories().length === 0) throw new NoFactoryError();
  const select: SelectOptions = {
    cwd: args.cwd ?? runtime.cwd,
    env: runtime.env,
    // A task is created: a branch source is fetched before its declarations choose, and the
    // task is created on the commit they were read at (417).
    fetched: new Map(),
  };
  if (args.factory !== undefined) select.factory = args.factory;
  const entry = await selectFactory(select);
  const start = startOptionsOf(args, entry.id);
  // The entry as selected, with the commit its declarations were read at, goes with the task.
  start.chosen = { entry, at: select.fetched?.get(entry.id) };
  let created;
  try {
    created = await startTask(runtime, start);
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
  const started: StartedTask = {
    task: agentTask(created.task),
    factory: { name: entry.name, id: entry.id },
    runtimeProcess: state,
  };
  if (pid !== undefined) started.runtimePid = pid;
  return { ...started, next: nextStep(state) };
}

export function getTaskTool(
  ctx: ToolContext,
  args: Args<"get_task">,
): AgentTaskDetail {
  return agentTaskDetail(getTask(ctx.runtime, args.task));
}

type TaskFilter = NonNullable<Parameters<typeof listTasks>[1]>;

export function listTasksTool(
  ctx: ToolContext,
  args: Args<"list_tasks">,
): TaskListResult {
  const { runtime } = ctx;
  const factory =
    args.factory !== undefined ? runtime.factory(args.factory) : undefined;
  const filter: TaskFilter = {};
  if (factory) filter.factory = factory;
  if (args.status !== undefined) filter.status = args.status;
  const tasks = listTasks(runtime, filter);
  // Newest first, at most 50.
  const newest = tasks.toReversed();
  const result: TaskListResult = {
    tasks: newest.slice(0, 50).map((t) => ({
      ...agentTask(t, 160),
      meaning: statusMeaning(t.status),
    })),
  };
  if (newest.length > 50) result.more = newest.length - 50;
  if (runtime.factories().length === 0) result.hint = NO_FACTORY_HINT;
  return result;
}

export function listGatesTool(
  ctx: ToolContext,
  args: Args<"list_gates">,
): GateListResult {
  const { runtime } = ctx;
  const factory =
    args.factory !== undefined ? runtime.factory(args.factory) : undefined;
  const gates = listOpenGates(runtime).filter(
    (g) => !factory || g.factory.id === factory.id,
  );
  const result: GateListResult = {
    openGates: gates.map(agentGate),
    note:
      gates.length > 0 ? HUMAN_ONLY_NOTE : "No gate is waiting for the human.",
  };
  if (runtime.factories().length === 0) result.hint = NO_FACTORY_HINT;
  return result;
}

/** At most this many characters of log text in one result. */
const LOG_MAX_CHARS = 12_000;

export function getTaskLogTool(
  ctx: ToolContext,
  args: Args<"get_task_log">,
): TaskLogResult {
  // `task` may be a ticket key: the result names the task the key resolved to (403).
  const log = readTaskLog(ctx.runtime, args.task);
  const { factory, events } = log;
  const tail = args.tail ?? 40;
  const lines = renderLogText(events)
    .split("\n")
    .filter((l) => l !== "")
    .map((l) => cut(l, 400));
  let shown = lines.slice(-tail);
  while (shown.length > 1 && shown.join("\n").length > LOG_MAX_CHARS)
    shown = shown.slice(1);
  const out: TaskLogResult = {
    taskId: log.taskId,
    factory: factory.name,
    totalLines: lines.length,
    shownLines: shown.length,
    log: shown.join("\n"),
  };
  // The key beside the id, so the result names the task as every other reader does.
  const ticket = taskTicket(events);
  if (ticket !== undefined) out.ticket = ticket;
  return out;
}

/** No factory is registered: `start_task` cannot choose one. */
export class NoFactoryError extends Error {
  constructor() {
    super(NO_FACTORY_HINT);
  }
}

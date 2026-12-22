/**
 * The harness of the command-stage tests (`x-ofs.run`, docs/execution.md): a two-stage factory
 * whose second stage is the command under test, run to its end with the fake agent in a scratch
 * `OFS_HOME`. No model and no network.
 */
import { Executor } from "../../src/exec/executor.js";
import { FakeAgent, reply, scriptTable } from "../../src/exec/fake-agent.js";
import type { OfsEvent } from "../../src/exec/events.js";
import { Store } from "../../src/exec/store.js";
import type { WorkspaceProvider } from "../../src/exec/workspace.js";
import type {
  EffectiveFactory,
  Json,
  JsonObject,
} from "../../src/model/types.js";
import { drive, makeFactory, type StageSpec } from "./helpers.js";

/** The stage the command runs as. */
const COMMAND_STAGE = "measure";

/**
 * `report` (an agent stage) and `measure` (a command stage), then end. The command's `x-ofs.run`
 * is the test's, and `extra` is the rest of the stage's `x-ofs`.
 */
export function commandFactory(
  home: string,
  spec: JsonObject,
  extra: JsonObject = {},
): EffectiveFactory {
  const measure: StageSpec = {
    worker: "foreman",
    prompt: "The command counts the files it was asked about.",
    outputs: "What the command wrote to its outputs file.",
    x: { run: spec, ...extra },
    to: "end",
  };
  return makeFactory({
    name: "commands",
    root: `${home}/checkouts/commands`,
    workers: { foreman: { role: "foreman" } },
    blueprint: {
      worker: "foreman",
      start: "report",
      stages: {
        report: {
          worker: "foreman",
          prompt: "Say what to measure.",
          to: COMMAND_STAGE,
        },
        measure,
      },
    },
  });
}

/** What one run of the harness left behind. The caller closes the store. */
export interface CommandRun {
  status: string;
  failureReason: string | undefined;
  events: OfsEvent[];
  store: Store;
  taskId: string;
  executor: Executor;
  effective: EffectiveFactory;
}

/** The one agent stage of the factory: it says what the command then measures. */
const REPORT = [
  {
    kind: "stage" as const,
    stage: "report",
    reply: reply.done({ what: "the files" }),
  },
];

/** What a test may add to the executor of this harness. */
export interface CommandExecutorOptions {
  /** A workspace provider of the test's own; without it, a plain folder per task. */
  workspaces?: WorkspaceProvider;
  /** Called after each committed step, as `ExecutorOptions.onStep` is (a simulated crash). */
  onStep?: ConstructorParameters<typeof Executor>[0]["onStep"];
}

/** An executor of that factory with the scripted agent. */
export function commandExecutor(
  effective: EffectiveFactory,
  store: Store,
  extra: CommandExecutorOptions = {},
): Executor {
  const options: ConstructorParameters<typeof Executor>[0] = {
    factory: effective,
    store,
    driver: new FakeAgent(scriptTable(REPORT), { sessions: store.sessions }),
  };
  if (extra.workspaces) options.workspaces = extra.workspaces;
  if (extra.onStep) options.onStep = extra.onStep;
  return new Executor(options);
}

/** Runs a task of that factory to its end. Without `workspaces`: a plain folder per task. */
export async function runCommandStage(
  home: string,
  spec: JsonObject,
  extra: JsonObject = {},
  workspaces?: WorkspaceProvider,
): Promise<CommandRun> {
  const effective = commandFactory(home, spec, extra);
  const store = Store.open(effective);
  const executor = commandExecutor(
    effective,
    store,
    workspaces ? { workspaces } : {},
  );
  const task = executor.createTask("Measure the change.");
  const { outcome } = await drive(executor, task.id, []);
  return {
    status: outcome.status,
    failureReason: outcome.failureReason,
    events: store.events(task.id),
    store,
    taskId: task.id,
    executor,
    effective,
  };
}

/** The outputs the command stage ended with, from its `output.accepted` event. */
export function commandOutputs(events: readonly OfsEvent[]): Json | undefined {
  const event = events.find(
    (e) => e.type === "output.accepted" && e.stage === COMMAND_STAGE,
  );
  return event?.type === "output.accepted" ? event.payload.outputs : undefined;
}

/** A `sh` command that writes `text` to the outputs file the runtime passes it. */
export const writeOutputs = (text: string): string =>
  `printf %s ${JSON.stringify(text)} > "$OFS_OUTPUTS_FILE"`;

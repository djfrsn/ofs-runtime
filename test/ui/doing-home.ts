/**
 * A home whose tasks stand where a test puts them, for what the control room says of the moment
 * (`TaskRowView.doing`): a factory with a stage that has checks, a review, a command that waits for
 * the forge and a landing. The events are those the executor writes, written here by hand, so no
 * agent, no command and no forge is asked.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { stringify } from "yaml";
import type { TextRef } from "../../src/exec/event-payloads.js";
import type { NewEvent } from "../../src/exec/events.js";
import { rootRunId } from "../../src/exec/ids.js";
import type { Phase } from "../../src/exec/position.js";
import type { Store, TaskStatus } from "../../src/exec/store.js";
import type { JsonObject, ToolCallRecord } from "../../src/model/types.js";
import { MachineState } from "../../src/runtime/machine.js";
import { ReadHome } from "../../src/runtime/read.js";
import { openRuntime } from "../../src/runtime/runtime.js";
import { registerFactory } from "../../src/registry/registry.js";
import type {
  TaskNowResponse,
  TaskDoingView,
} from "../../src/ui/server/api/doing-types.js";
import type { TasksResponse } from "../../src/ui/server/api-types.js";
import { json, PAGE_ROOT, startUiServer } from "./helpers.js";

const BEGAN = Date.parse("2026-12-24T10:00:00.000Z");
const SECOND = 1000;
const MINUTE = 60 * SECOND;
const RUNNER = "runner-doing.1";

/** `10:04:30` of the day the home is of. */
export const at = (minutes: number, seconds = 0) =>
  new Date(BEGAN + minutes * MINUTE + seconds * SECOND).toISOString();

const command = (env: Record<string, string> = {}) => ({
  worker: "foreman",
  prompt: "The runtime runs a command.",
  outputs: "What the command wrote.",
  "x-ofs": {
    run: {
      shell: "sh",
      command: "node step.mjs",
      env,
      exitCodes: { 0: "success", 75: "retry" },
      retry: { intervalSeconds: 30, maxRuns: 100 },
      rerun: true,
    },
  },
});

const check = (name: string) => ({ name, run: `node ${name}.mjs` });

function writeFactory(dir: string): string {
  for (const worker of ["foreman", "implementer", "reviewer"]) {
    mkdirSync(join(dir, "workers", worker), { recursive: true });
    const role =
      worker === "foreman"
        ? "workerRole: foreman\n"
        : worker === "reviewer"
          ? "x-role: reviewer\n"
          : "";
    writeFileSync(
      join(dir, "workers", worker, "worker.md"),
      `---\n${role}description: The ${worker}.\n---\nYou are the ${worker}.\n`,
    );
  }
  writeFileSync(
    join(dir, "factory.yaml"),
    stringify({
      schemaVersion: "0.2.0",
      name: "doing-factory",
      repositories: [],
      workerDefaults: { model: "test-model" },
      blueprint: {
        worker: "foreman",
        start: { to: "implement" },
        stages: {
          implement: {
            worker: "implementer",
            prompt: "Make the change.",
            outputs: "A summary.",
            "x-ofs": {
              maxAttempts: 2,
              checks: [check("unit-tests"), check("lint"), check("browser")],
            },
            to: "review",
          },
          review: {
            worker: "reviewer",
            prompt: "Review the change.",
            outputs: "A verdict.",
            "x-ofs": { review: true },
            to: "wait_for_ci",
          },
          wait_for_ci: { ...command(), to: "land" },
          land: {
            ...command({ PULL_REQUEST: "7", LAND_BY: "direct" }),
            to: "end",
          },
        },
      },
    }),
  );
  return dir;
}

/** What one task does, step by step. */
export interface Script {
  readonly id: string;
  /** Moves the clock to that many minutes (and seconds) after the home began. */
  readonly go: (minutes: number, seconds?: number) => void;
  readonly write: (
    event: NewEvent,
    about?: {
      stage?: string;
      worker?: string;
      adapter?: string;
      model?: string;
    },
  ) => void;
  /** Keeps a text, as the outputs of a check are. */
  readonly text: (words: string) => TextRef;
  /** The step after which the task is in `status` at `phase`. */
  readonly step: (status: TaskStatus, phase: Phase) => void;
  /** A turn of the worker of a stage begins. */
  readonly turn: (
    stage: "implement" | "review",
    attempt?: number,
    visit?: number,
  ) => void;
  /** That turn ends with these outputs. */
  readonly ended: (stage: "implement" | "review", outputs?: JsonObject) => void;
  readonly checkRan: (name: string, passed: boolean, attempt?: number) => void;
  /** A runner has the task; with calls it has a turn under way that made these. */
  readonly runs: (calls?: readonly ToolCallRecord[]) => void;
}

export interface DoingHome {
  readonly factory: string;
  readonly home: string;
  readonly port: number;
  readonly clock: { now: number };
  readonly task: (
    request: string,
    script: (task: Script) => void,
  ) => Promise<string>;
  /** What the list and the read of the one task say of it: the same. */
  readonly doing: (id: string) => Promise<TaskDoingView | undefined>;
  /** An `ofs start` is there at this time of the clock. */
  readonly startRunner: () => void;
  readonly close: () => Promise<void>;
}

export const turnAt = (stage: string, attempt = 1, visit = 1): Phase => ({
  kind: "turn",
  stage,
  visit,
  attempt,
  requested: [],
});

const who = (stage: "implement" | "review") =>
  stage === "implement"
    ? {
        stage,
        worker: "implementer",
        adapter: "claude-code",
        model: "claude-opus-5-6",
      }
    : {
        stage,
        worker: "reviewer",
        adapter: "codex",
        model: "gpt-6.3-astra",
      };

/** What a test writes of the task with this id. */
function scriptOf(store: Store, id: string, clock: { now: number }): Script {
  const write: Script["write"] = (event, about = {}) =>
    void store.append(id, [event], { runId: rootRunId(id), ...about });
  const key = (stage: string) => `${id}/${stage}`;
  const open = { attempt: 1, visit: 1 };
  return {
    id,
    go: (minutes, seconds = 0) => {
      clock.now = BEGAN + minutes * MINUTE + seconds * SECOND;
    },
    write,
    text: (words) => store.putText(words),
    step: (status, phase) =>
      write({
        type: "step.committed",
        payload: {
          step: "made-up",
          status,
          position: { stack: [], phase },
        },
      }),
    turn: (stage, attempt = 1, visit = 1) => {
      Object.assign(open, { attempt, visit });
      write(
        {
          type: "turn.started",
          payload: {
            kind: "stage",
            sessionKey: key(stage),
            attempt,
            visit,
          },
        },
        who(stage),
      );
    },
    ended: (stage, outputs) => {
      write(
        {
          type: "turn.completed",
          payload: {
            kind: "stage",
            sessionKey: key(stage),
            ...open,
            prompt: store.putText("Do the work."),
            reply: store.putText("Done."),
            toolCalls: 1,
            usage: { costUsd: 0.1, inputTokens: 1, outputTokens: 1 },
          },
        },
        who(stage),
      );
      if (outputs !== undefined)
        write(
          {
            type: "output.accepted",
            payload: {
              ...open,
              outputs,
            },
          },
          who(stage),
        );
    },
    checkRan: (name, passed, attempt = 1) =>
      write(
        {
          type: "check.ran",
          payload: {
            visit: open.visit,
            attempt,
            name,
            command: `node ${name}.mjs`,
            passed,
            exitCode: passed ? 0 : 1,
            timedOut: false,
            durationMs: 10,
            output: store.putText("made up"),
          },
        },
        { stage: "implement", worker: "implementer" },
      ),
    runs: (calls) => {
      store.acquireLease(id, RUNNER, 60 * MINUTE);
      if (calls === undefined) return;
      const started = store
        .events(id)
        .findLast(({ type }) => type === "turn.started");
      store.putLiveTurn({
        taskId: id,
        sessionKey: key(started?.stage ?? "implement"),
        startedEvent: started?.id ?? "",
        runner: RUNNER,
        startedAt: clock.now,
        updatedAt: clock.now,
        toolCalls: [...calls],
      });
    },
  };
}

export async function openDoingHome(dir: string): Promise<DoingHome> {
  const home = join(dir, "home");
  mkdirSync(home, { recursive: true });
  const env = { ...process.env, OFS_HOME: home };
  const clock = { now: BEGAN };
  const now = () => clock.now;
  const root = join(dir, "factory");
  mkdirSync(root, { recursive: true });
  const { factory } = await registerFactory(writeFactory(root), { env });
  const machine = MachineState.open(env, { now });

  const task: DoingHome["task"] = async (request, script) => {
    const runtime = openRuntime({ env, now });
    try {
      const { executor, store } = await runtime.prepare(factory);
      const { id } = executor.createTask(request);
      script(scriptOf(store, id, clock));
      return id;
    } finally {
      await runtime.close();
    }
  };

  let held: ReturnType<MachineState["acquireRuntimeLock"]>["held"];
  const read = new ReadHome({ env, now });
  const server = await startUiServer({
    home: read,
    port: 0,
    webRoot: PAGE_ROOT,
    now,
    offsetMinutes: () => 0,
  });
  return {
    factory: factory.id,
    home,
    port: server.port,
    clock,
    task,
    doing: async (id) => {
      const { tasks } = await json<TasksResponse>(server.port, "/api/tasks");
      const row = tasks.find((one) => one.id === id);
      if (row === undefined) throw new Error(`the list has no ${id}`);
      const one = await json<TaskNowResponse>(
        server.port,
        `/api/task/${id}/now`,
      );
      // The machine's pool counts by the clock of the machine, not by the home's.
      const [listed, asked] = [row.doing, one.doing].map((doing) =>
        JSON.stringify(
          doing?.kind === "machine" ? { ...doing, since: "" } : doing,
        ),
      );
      if (listed !== asked)
        throw new Error(`the list says ${listed}, the task ${asked}`);
      return row.doing;
    },
    startRunner: () => {
      held?.release();
      ({ held } = machine.acquireRuntimeLock());
    },
    close: async () => {
      held?.release();
      await server.close();
      read.close();
      machine.close();
    },
  };
}

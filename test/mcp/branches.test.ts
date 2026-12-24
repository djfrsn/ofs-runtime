/**
 * The MCP server's agent-facing records and errors on inputs the end-to-end tests do not reach:
 * long and nested outputs are bounded, every status has a meaning, an open gate always carries
 * the note that only the human answers it, and errors that are not `Error`s still become text.
 */
import { describe, expect, it } from "vitest";
import type { Diagnostic } from "../../src/model/types.js";
import {
  ensureRuntimeProcess,
  type SpawnRequest,
} from "../../src/mcp/autostart.js";
import { errorText } from "../../src/mcp/errors.js";
import {
  agentTask,
  agentTaskDetail,
  cut,
  HUMAN_ONLY_NOTE,
  statusMeaning,
} from "../../src/mcp/records.js";
import { RegistryError, registerFactory } from "../../src/registry/registry.js";
import { getTask, startTask } from "../../src/runtime/api.js";
import { openRuntime } from "../../src/runtime/runtime.js";
import {
  fakeDrivers,
  personEnv,
  present,
  useTemp,
  writeFactory,
} from "../runtime/helpers.js";

const temp = useTemp();

describe("error text", () => {
  it("a thrown value that is not an Error becomes its string", () => {
    expect(errorText("plain failure")).toBe("plain failure");
    expect(errorText(42)).toBe("42");
  });

  it("lists at most 30 diagnostics, then says how many more there are and how to see them", () => {
    const diagnostics: Diagnostic[] = Array.from({ length: 32 }, (_, i) => ({
      code: "x/bad",
      severity: "error",
      message: `problem ${i + 1}`,
    }));
    diagnostics[0] = {
      code: "x/bad",
      severity: "error",
      message: "problem 1",
      file: "factory.yaml",
      pointer: "/name",
    };
    const lines = errorText(new RegistryError("invalid", diagnostics)).split(
      "\n",
    );
    expect(lines.slice(0, 4)).toEqual([
      "invalid",
      "diagnostics:",
      "  factory.yaml:/name error x/bad problem 1",
      "  . error x/bad problem 2",
    ]);
    expect(lines).toHaveLength(2 + 30 + 1);
    expect(lines.at(-1)).toBe(
      "  … 2 more (run: ofs validate <factory folder>)",
    );
  });
});

describe("what each status means", () => {
  it.each([
    ["queued", "Waiting for a runner"],
    ["running", "A runner is working on it."],
    ["waiting_gate", "Stopped at a gate"],
    ["waiting_retry", "asked to be run again later"],
    ["completed", "Finished."],
    ["failed", "the human decides whether to retry it from their terminal"],
    ["cancelled", "Cancelled by the human."],
  ] as const)("%s", (status, meaning) => {
    expect(statusMeaning(status)).toContain(meaning);
  });
});

describe("a task as the agent sees it", () => {
  it("bounds long texts and lists, keeps the cost and result, and gives every open gate the human-only note", async () => {
    const home = temp("home");
    const env = personEnv({ OFS_HOME: home });
    await registerFactory(
      writeFactory(temp("records"), {
        name: "records-factory",
        repositories: [],
      }),
      { env },
    );
    const rt = openRuntime({ env, driverFactory: fakeDrivers().factory });
    try {
      const started = await startTask(rt, {
        request: "make a change",
        factory: "records-factory",
      });
      const detail = getTask(rt, started.task.id);
      const gate = present(detail.openGates[0], "the open gate");
      const long = "x".repeat(3000);
      const freeText = {
        ...gate,
        question: long,
        answers: [],
        expectedOutputs: "Say why.",
      };
      const view = agentTaskDetail({
        ...detail,
        status: "failed",
        failureReason: long,
        openGates: [gate, freeText],
        outputs: {
          implement: {
            visit: 2,
            outputs: {
              list: Array.from({ length: 52 }, (_, i) => i),
              text: long,
            },
          },
        },
        result: { note: long },
        cost: {
          turns: 3,
          reportedUsd: 0.25,
          estimatedUsd: 0.01,
          reported: 1,
          estimated: 1,
          notReported: 1,
        },
      });
      expect(view.meaning).toBe(statusMeaning("failed"));
      expect(view.failureReason).toBe(cut(long, 2000));
      expect(view.failureReason).toHaveLength(2000);
      expect(view.openGate?.humanAnswersOnly).toBe(HUMAN_ONLY_NOTE);
      expect(
        view.moreOpenGates?.map((g) => [g.allowedAnswers, g.humanAnswersOnly]),
      ).toEqual([[{ freeText: "Say why." }, HUMAN_ONLY_NOTE]]);
      // An agent's own question holds what it did so far, and a delegate reads it whole here.
      expect(view.moreOpenGates?.[0]?.question).toBe(long);
      expect(view.outputs["implement"]?.outputs).toEqual({
        list: [...Array.from({ length: 50 }, (_, i) => i), "… 2 more items"],
        text: cut(long, 1500),
      });
      expect(view.result).toEqual({ note: cut(long, 1500) });
      // An estimate is never read as a reported cost: two fields, and a sentence that says which
      // part of the sum is which.
      expect(view.costUsd).toBe(0.25);
      expect(view.estimatedCostUsd).toBe(0.01);
      expect(view.cost).toBe(
        "$0.2500 reported; ~$0.0100 estimated over 1 turn; 1 turn reported no cost",
      );

      // A task waiting to run a command again says when the next run is due, so an agent that
      // relays the status says that nothing has to be done to it (docs/execution.md).
      const waiting = agentTask({
        ...started.task,
        status: "waiting_retry",
        retryDueAt: "2026-03-08T11:30:00.000Z",
      });
      expect(waiting.status).toBe("waiting_retry");
      expect(waiting.retryDueAt).toBe("2026-03-08T11:30:00.000Z");
      expect(agentTask(started.task).retryDueAt).toBeUndefined();
    } finally {
      await rt.close();
    }
  });
});

describe("starting the runtime process", () => {
  it("starts this package's CLI with this Node when no other is given, and reports a start without a pid", async () => {
    const home = temp("home");
    const rt = openRuntime({ env: personEnv({ OFS_HOME: home }) });
    try {
      const spawns: SpawnRequest[] = [];
      const check = ensureRuntimeProcess(rt, {
        spawn: (request) => {
          spawns.push(request);
          return {};
        },
      });
      expect(check).toEqual({ state: "started" });
      expect(spawns).toHaveLength(1);
      expect(spawns[0]?.command).toBe(process.execPath);
      expect(spawns[0]?.args.slice(1)).toEqual(["start", "--drain"]);
      expect(spawns[0]?.args[0]).toMatch(/[/\\]cli[/\\]main\.js$/);
      expect(spawns[0]?.cwd).toBe(rt.home);
    } finally {
      await rt.close();
    }
  });
});

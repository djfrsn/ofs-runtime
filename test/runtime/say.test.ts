// @module-tag protection
/**
 * `ofs say`: what the command logs, who may send a message, and the thread in `ofs show`. Which
 * prompt carries a message is in test/exec/messages.test.ts.
 */
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { registerFactory } from "../../src/registry/registry.js";
import { sendMessage } from "../../src/runtime/human.js";
import { openRuntime } from "../../src/runtime/runtime.js";
import { logOf, registered, reviewRules } from "../review/helpers.js";
import { MIXED } from "../review/machines.js";
import {
  cli,
  fakeDrivers,
  gateIdFrom,
  parseJson,
  personEnv,
  taskIdFrom,
  useTemp,
  writeFactory,
} from "./helpers.js";

const temp = useTemp();

const WORDS = 'Keep "quiet" too:\n  -q is not enough.';

/** A task at its gate `ship`; the implementer has had its turn, the foreman has not. */
async function gatedTask() {
  const home = temp("home");
  await registerFactory(
    writeFactory(temp("say"), { name: "say-factory", repositories: [] }),
    { env: personEnv({ OFS_HOME: home }) },
  );
  const drivers = fakeDrivers();
  const run = await cli(
    ["run", "make a change", "--factory", "say-factory", "--ticket", "X-7"],
    { home, driverFactory: drivers.factory },
  );
  const messages = async (id: string) =>
    (await logOf(home, id)).filter((e) => e.type === "message.sent");
  return {
    home,
    drivers,
    id: taskIdFrom(run.out),
    gate: gateIdFrom(run.out),
    messages,
  };
}

describe("ofs say", () => {
  it("logs the exact words, the conversation, who sent them, the channel and the terminal", async () => {
    const { home, id, messages } = await gatedTask();
    const said = await cli(["say", id, WORDS], { home });
    expect(said.code, said.err).toBe(0);
    expect(said.out).toContain("message logged for implementer of task");

    const scripted = await cli(["say", id, "Report it.", "--to", "foreman"], {
      home,
      interactive: false,
      env: { OFS_HUMAN_NON_INTERACTIVE: "1" },
    });
    expect(scripted.code, scripted.err).toBe(0);

    const sent = await messages(id);
    expect(sent).toMatchObject([
      {
        taskId: id,
        payload: {
          to: "implementer",
          sessionKey: `${id}:implementer`,
          text: WORDS,
          by: "human",
          channel: "cli",
          interactive: true,
        },
      },
      {
        taskId: id,
        payload: {
          to: "foreman",
          sessionKey: `${id}:foreman`,
          text: "Report it.",
          channel: "cli",
          interactive: false,
        },
      },
    ]);
    for (const event of sent) expect(event.payload["actor"]).toBeDefined();
  });

  it("answers in JSON", async () => {
    const { home, id } = await gatedTask();
    const said = await cli(["say", id, WORDS, "--json"], { home });
    expect(JSON.parse(said.out)).toMatchObject({
      task: id,
      to: "implementer",
      sessionKey: `${id}:implementer`,
      noTurnAhead: true,
    });
  });

  it("says when no turn will read the message, and what its sender can do", async () => {
    const { home, id } = await gatedTask();
    // The implementer's stage is over and nothing leads back to it; the foreman's is ahead.
    const late = await cli(["say", id, WORDS, "--to", "implementer"], { home });
    expect(late.code, late.err).toBe(0);
    const says = `the task has no further turn for implementer. Write to another worker with --to <worker>, or, once the task has ended, open it again at a stage of implementer: ofs reopen ${id} --reason "<why>" --from <stage>`;
    expect(late.out).toContain(
      `nobody will read it as things stand: ${says}\n`,
    );
    expect((await cli(["show", id], { home })).out).toContain(
      `(not delivered: ${says})`,
    );
    const heard = await cli(["say", id, WORDS, "--to", "foreman"], { home });
    expect(heard.out).toContain("else with that worker's next prompt");
    expect(heard.out).not.toContain("nobody will read it");
  });

  it("gives it to that worker when the task is opened again at its stage", async () => {
    const { home, drivers, id, gate } = await gatedTask();
    await cli(["say", id, WORDS, "--to", "implementer"], { home });
    const driverFactory = drivers.factory;
    await cli(["answer", gate, "approve"], { home, driverFactory });
    const before = drivers.calls().length;
    const again = await cli(
      ["reopen", id, "--reason", "Once more.", "--from", "implement"],
      { home, driverFactory },
    );
    expect(again.code, again.err).toBe(0);
    const [turn] = drivers.calls().slice(before);
    expect(turn?.meta.stage).toBe("implement");
    expect(turn?.prompt).toContain(WORDS);
  });

  it("refuses a worker the factory does not have, blank words and a task that ended", async () => {
    const { home, drivers, id, gate, messages } = await gatedTask();
    const unknown = await cli(["say", id, WORDS, "--to", "forman"], { home });
    expect(unknown.code).toBe(2);
    expect(unknown.err).toContain(
      'factory say-factory has no worker "forman"; its workers: foreman, implementer',
    );
    const blank = await cli(["say", id, "  "], { home });
    expect(blank.code).toBe(2);
    expect(blank.err).toContain("a message needs words");

    await cli(["answer", gate, "approve"], {
      home,
      driverFactory: drivers.factory,
    });
    const late = await cli(["say", id, WORDS], { home });
    expect(late.code).toBe(2);
    expect(late.err).toContain(
      "only a task that has not ended takes a message",
    );
    expect(await messages(id)).toEqual([]);
  });
});

describe("only a person sends a message", () => {
  it("refuses inside an agent session, a coding agent and a script, and logs nothing", async () => {
    const { home, id, messages } = await gatedTask();
    for (const env of [{ OFS_AGENT_SESSION: "1" }, { CLAUDECODE: "1" }]) {
      const refused = await cli(["say", id, WORDS], { home, env });
      expect(refused.code).toBe(2);
      expect(refused.err).toContain("refusing to write to a task");
    }
    const piped = await cli(["say", id, WORDS], { home, interactive: false });
    expect(piped.code).toBe(2);
    expect(piped.err).toContain("is not an interactive terminal");

    // The function behind the command refuses too, not only the command.
    const runtime = openRuntime({
      env: personEnv({ OFS_HOME: home, OFS_AGENT_SESSION: "1" }),
    });
    try {
      await expect(sendMessage(runtime, id, { text: WORDS })).rejects.toThrow(
        "refusing to write to a task",
      );
    } finally {
      await runtime.close();
    }
    expect(await messages(id)).toEqual([]);
  });
});

describe("the thread in ofs show", () => {
  const Thread = z.looseObject({
    thread: z.array(z.looseObject({ kind: z.string() })).optional(),
  });

  it("shows each message word for word, whether it was delivered, and the turns around it", async () => {
    const { home, drivers, id, gate } = await gatedTask();
    expect((await cli(["show", id], { home })).out).not.toContain("thread");

    await cli(["say", id, WORDS, "--to", "foreman"], { home });
    await cli(["say", id, "Too late."], { home });
    const waiting = (await cli(["show", id], { home })).out;
    expect(waiting).toContain("  thread with foreman:\n");
    expect(waiting).toContain(
      '      Keep "quiet" too:\n        -q is not enough.\n      (not delivered yet:',
    );
    expect(waiting).toMatch(
      /thread with implementer:\n.* turn stage implement, visit 1, attempt 1: .*\n.*:\n {6}Too late\.\n/,
    );

    const answered = await cli(["answer", gate, "approve"], {
      home,
      driverFactory: drivers.factory,
    });
    expect(answered.code, answered.err).toBe(0);
    const reported = drivers.calls().find((c) => c.meta.stage === "report");
    expect(reported?.prompt).toContain(WORDS);

    const ended = (await cli(["show", id], { home })).out;
    expect(ended).toContain("(delivered with the turn that ended at ");
    expect(ended).toContain(
      `(not delivered: the task is completed. To have it read, open it again at a stage of implementer: ofs reopen ${id} --reason "<why>" --from <stage>)`,
    );
    const { thread } = parseJson(
      Thread,
      (await cli(["show", id, "--json"], { home })).out,
    );
    expect(thread).toMatchObject([
      { kind: "turn", stage: "implement" },
      { kind: "message", to: "foreman", text: WORDS },
      { kind: "message", to: "implementer", text: "Too late." },
      { kind: "turn", stage: "report" },
    ]);
    expect(thread?.[1]?.["deliveredAt"]).toBeDefined();
    expect(thread?.[2]?.["deliveredAt"]).toBeUndefined();
  });
});

// Not a criterion of its own: a stage whose agent never runs would ask for the extra turn again
// and again, and the task would never end.
describe("a message to a reviewer whose review is skipped", () => {
  it("gets no extra turn, and the task ends", async () => {
    const { home, repo } = await registered(temp, MIXED, {
      risk: { default: "low" },
    });
    const env = personEnv({ OFS_HOME: home });
    const drivers = fakeDrivers(reviewRules());
    const run = await cli(["run", "Add a greet function."], {
      home,
      cwd: repo,
      driverFactory: (ctx) => {
        const agent = drivers.factory(ctx);
        return {
          runTurn: async (request) => {
            if (request.meta.stage === "implement") {
              const runtime = openRuntime({ env });
              const message = { to: "reviewer", text: WORDS };
              await sendMessage(runtime, request.taskId, message);
              await runtime.close();
            }
            return agent.runTurn(request);
          },
          close: () => agent.close(),
        };
      },
    });
    expect(run.code, run.err).toBe(0);
    const log = await logOf(home, taskIdFrom(run.out));
    expect(log.filter((e) => e.type === "message.sent")).toHaveLength(1);
    expect(log.some((e) => e.type === "review.skipped")).toBe(true);
    expect(log.some((e) => e.type === "message.delivered")).toBe(false);
  });
});

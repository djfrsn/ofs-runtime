/**
 * Why a request of an agent was refused, where a task is read: its log, `ofs log`, `ofs show` and
 * its JSON, Metrics' numbers and the events the page of the task reads (docs/events.md,
 * `permission.decided`). One task of the review factory, with the fake agent.
 */
import { expect, it } from "vitest";
import { z } from "zod";
import { newEvent } from "../../src/exec/events.js";
import { reply } from "../../src/exec/fake-agent.js";
import { rootRunId } from "../../src/exec/ids.js";
import { Store } from "../../src/exec/store.js";
import { taskNumbers } from "../../src/numbers/task-numbers.js";
import { ReadHome } from "../../src/runtime/read.js";
import { logOf, registered, reviewRules } from "../review/helpers.js";
import { ANTHROPIC_ONLY } from "../review/machines.js";
import { cli, fakeDrivers, parseJson, taskIdFrom, useTemp } from "./helpers.js";

const temp = useTemp();

const PUSHING = "pushing is the runtime’s job, not the agent’s";
const Refusals = z.looseObject({
  refusals: z.object({
    count: z.number(),
    reasons: z.array(
      z.object({
        reason: z.string().optional(),
        count: z.number(),
        last: z.string(),
      }),
    ),
  }),
});

it("the log records the reason and the rule, and every reader of a refusal shows it", async () => {
  const { home, repo } = await registered(temp, ANTHROPIC_ONLY);
  // Of what the implementer asks for, one rule refuses the two pushes, another the two commands
  // that change something outside, and none allows the read.
  const asks = [
    { kind: "execute", command: "npm test" },
    { kind: "execute", command: "git push origin main" },
    { kind: "execute", command: "git push\norigin next" },
    { kind: "read", path: "/elsewhere/notes.txt" },
    { kind: "execute", command: "cat ../a > a; rm -rf /elsewhere/data" },
    { kind: "execute", command: "echo x > /elsewhere/log" },
  ];
  const files = { "src/greet.js": "export const greet = () => 1;\n" };
  const rules = reviewRules({
    extra: [
      {
        kind: "stage",
        stage: "implement",
        reply: reply.done({ summary: "Added it." }, { files, asks }),
      },
    ],
  });
  const run = await cli(["run", "Add a greet function."], {
    home,
    cwd: repo,
    driverFactory: fakeDrivers(rules).factory,
  });
  expect(run.code, run.err).toBe(0);
  const taskId = taskIdFrom(run.out);

  const decided = (await logOf(home, taskId))
    .filter((e) => e.type === "permission.decided")
    .map((e) => e.payload);
  expect(decided).toHaveLength(6);
  expect(decided[1]).toMatchObject({
    command: "git push origin main",
    decision: "denied",
    reason: PUSHING,
    rule: expect.stringMatching(/^policy:\d+$/),
  });
  // Nothing allows a read outside the workspace: there is a reason, which names the task's scratch
  // folder, and no rule to name.
  const byDefault = "no rule matched; default is deny";
  expect(decided[3]).toMatchObject({
    decision: "denied",
    reason: expect.stringMatching(
      new RegExp(
        `^${byDefault}; the task's scratch folder is .*[\\\\/]${taskId}[\\\\/]\\.scratch$`,
      ),
    ),
  });
  expect(decided[3]).not.toHaveProperty("rule");
  // What a command may not change is named, and what else the line holds is not.
  const destructive = "destructive command outside the workspace";
  const named = `${destructive}; refused for /elsewhere/data (it is outside the workspace); write in the workspace`;
  expect(decided[4]).toMatchObject({
    decision: "denied",
    reason: expect.stringContaining(named),
  });

  const log = await cli(["log", taskId], { home });
  expect(log.out).toContain(
    `permission denied (${PUSHING}): execute git push origin main`,
  );
  expect(log.out).toContain(`permission denied (${named}`);

  // An event written before the reason was recorded.
  const reader = new ReadHome({ env: { OFS_HOME: home } });
  const entry = reader.registered()[0];
  reader.close();
  if (entry === undefined) throw new Error("no factory is registered");
  const store = Store.open(
    { name: entry.name, root: entry.path },
    { env: { OFS_HOME: home } },
  );
  let denials: ReturnType<typeof taskNumbers>["denials"];
  try {
    const old = newEvent("permission.decided", {
      tool: "WebFetch",
      toolKind: "fetch",
      decision: "denied",
    });
    store.append(taskId, [old], { runId: rootRunId(taskId) });
    denials = taskNumbers(taskId, store.events(taskId)).denials;
  } finally {
    store.close();
  }

  const text = await cli(["show", taskId], { home });
  expect(text.out).toContain("  refused requests: 6\n");
  expect(text.out).toContain(`    2× ${PUSHING}; last: git push origin next\n`);
  // Two targets are one reason, here and in Metrics.
  expect(text.out).toContain(
    `    2× ${destructive}; last: echo x > /elsewhere/log\n`,
  );
  expect(text.out).toContain("    1× reason not recorded; last: WebFetch\n");
  const shown = await cli(["show", taskId, "--json"], { home });
  const { refusals } = parseJson(Refusals, shown.out);
  expect(refusals.count).toBe(6);
  expect(refusals.reasons[0]).toEqual({
    reason: PUSHING,
    count: 2,
    last: "git push\norigin next",
  });
  expect(refusals.reasons.at(-1)).toEqual({ count: 1, last: "WebFetch" });

  expect(denials["git push"]).toMatchObject({
    count: 2,
    reasons: { [PUSHING]: 2 },
  });
  // Counted by the reason alone: the folder differs from task to task.
  expect(Object.values(denials).flatMap((d) => Object.keys(d.reasons))).toEqual(
    expect.arrayContaining([byDefault, destructive]),
  );
  const old = Object.values(denials).find((d) =>
    d.examples.includes("WebFetch"),
  );
  expect(old).toMatchObject({ count: 1, reasons: {} });
});

/**
 * `ofs answer <gate> <answer> --to <target>` through the commands and readers a person and an
 * agent use (docs/execution.md, "Running to a checkpoint"): what the CLI prints, `ofs show`,
 * `ofs log`, the MCP tool `get_task` and the inbox. What the executor does with a target is in
 * `test/exec/run-to.test.ts`. The last case delivers, against a fake `gh` and a local remote.
 */
import { appendFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { reply } from "../../src/exec/fake-agent.js";
import { registerFactory } from "../../src/registry/registry.js";
import { ReadHome } from "../../src/runtime/read.js";
import type { InboxResponse } from "../../src/ui/server/api-types.js";
import { startAppServer } from "../../src/app/server/server.js";
import { makeDeliveryRepos, writeDeliverFactory } from "../helpers/delivery.js";
import { createsPr, NO_OPEN_PR } from "../helpers/fake-gh.js";
import { setupShellGh } from "../helpers/fake-gh-shell.js";
import { connect } from "../mcp/helpers.js";
import { json as httpJson, PAGE_ROOT } from "../ui/helpers.js";
import {
  cli,
  fakeDrivers,
  gateIdFrom,
  parseJson,
  personEnv,
  present,
  taskIdFrom,
  useTemp,
  writeFactory,
} from "./helpers.js";

const temp = useTemp();

const RunToRecord = z.object({
  to: z.string(),
  approval: z.object({
    gateId: z.string(),
    gate: z.string(),
    stage: z.string(),
    to: z.string(),
  }),
  by: z.string(),
  at: z.string(),
  answered: z.array(
    z.object({
      gateId: z.string(),
      gate: z.string(),
      stage: z.string(),
      choice: z.string(),
    }),
  ),
  stopped: z
    .object({ gateId: z.string(), stage: z.string(), at: z.string() })
    .optional(),
});

const ShownTask = z.looseObject({ runTo: RunToRecord.optional() });

const AgentTask = z.looseObject({
  runTo: RunToRecord,
  openGate: z.looseObject({
    gate: z.string(),
    humanRunsOneOf: z.array(z.string()),
  }),
  answeredGates: z.array(
    z.looseObject({
      gate: z.string(),
      answeredBy: z.string(),
      answerer: z.string(),
      approval: z.looseObject({ gate: z.string() }).optional(),
    }),
  ),
});

/**
 * A task at the gate `ship` of the small factory, whose last stage `report` has a pre-approvable
 * gate `sent` and is the checkpoint `reported`.
 */
async function atShipGate() {
  const home = temp("run-to-home");
  const dir = writeFactory(temp("run-to"), {
    name: "run-to-factory",
    repositories: [],
  });
  // The file ends inside the stage `report`.
  appendFileSync(
    join(dir, "factory.yaml"),
    `      gates:
        sent:
          prompt: Is the report right?
          outputs: "'yes' or 'no'."
          x-ofs:
            answers: ["yes", "no"]
            preApprovable: "yes"
  x-ofs:
    checkpoints:
      - name: reported
        stage: report
`,
  );
  const env = personEnv({ OFS_HOME: home });
  await registerFactory(dir, { env });
  const drivers = fakeDrivers();
  const run = (args: string[]) =>
    cli(args, { home, driverFactory: drivers.factory });
  const started = await run(["run", "make a change", "--factory", dir]);
  expect(started.code, started.err).toBe(0);
  return {
    home,
    env,
    run,
    taskId: taskIdFrom(started.out),
    gateId: gateIdFrom(started.out),
  };
}

describe("ofs answer --to", () => {
  it("runs the task to the checkpoint, and every reader shows the target", async () => {
    const t = await atShipGate();
    const answer = await t.run([
      "answer",
      t.gateId,
      "approve",
      "--to",
      "reported",
    ]);
    expect(answer.code, answer.err).toBe(0);
    expect(answer.out).toContain("runs to checkpoint reported");
    expect(answer.out).toMatch(/ofs answer g-\w+ iterate --text "<your note>"/);

    const text = (await t.run(["show", t.taskId])).out;
    expect(text).toContain("runs to: checkpoint reported (said at gate ship");
    expect(text).toContain(
      "stopped at checkpoint reported, after stage report",
    );
    const byApproval = `the approval at gate ship (${t.gateId})`;
    expect(text).toMatch(/gate sent of stage report \(g-\w+\) answered yes by/);
    expect(text).toContain(`answered yes by ${byApproval}`);

    const { runTo } = parseJson(
      ShownTask,
      (await t.run(["show", t.taskId, "--json"])).out,
    );
    expect(runTo).toMatchObject({
      to: "reported",
      approval: { gateId: t.gateId, gate: "ship", to: "reported" },
      by: "human",
      stopped: { stage: "report", at: "reported" },
    });

    const log = (await t.run(["log", t.taskId])).out;
    expect(log).toContain('choice "approve", runs to checkpoint reported');
    expect(log).toContain(`gate sent answered by ${byApproval} via runtime`);

    const mcp = await connect({ home: t.home });
    try {
      const got = await mcp.call("get_task", { task: t.taskId });
      expect(got.isError, got.text).toBe(false);
      const record = AgentTask.parse(got.json);
      expect(record.runTo).toEqual(runTo);
      expect(record.openGate.gate).toBe("run-to");
      expect(record.answeredGates).toMatchObject([
        { gate: "ship", answeredBy: "human", answerer: "human" },
        {
          gate: "sent",
          answeredBy: "approval",
          answerer: byApproval,
          approval: { gate: "ship" },
        },
      ]);
      expect(record.answeredGates[0]?.approval).toBeUndefined();
    } finally {
      await mcp.close();
    }
  });

  it("is listed in the inbox as an earlier approval's answer, not as a person's", async () => {
    const t = await atShipGate();
    await t.run(["answer", t.gateId, "approve", "--to", "reported"]);
    const home = new ReadHome({ env: t.env });
    const server = await startAppServer({
      home,
      port: 0,
      webRoot: PAGE_ROOT,
      offsetMinutes: () => 0,
    });
    try {
      const inbox = await httpJson<InboxResponse>(server.port, "/api/inbox");
      const view = present(
        inbox.answered.find((a) => a.gate === "sent"),
        "the pre-approved gate in the inbox",
      );
      expect(view).toMatchObject({
        by: "approval",
        answerer: "an earlier approval",
        interactive: false,
        actor: { kind: "runtime" },
      });
    } finally {
      await server.close();
      home.close();
    }
  });

  it("refuses a target the factory does not have and a delegate's, and leaves the gate open", async () => {
    const t = await atShipGate();
    const unknown = await t.run([
      "answer",
      t.gateId,
      "approve",
      "--to",
      "nowhere",
    ]);
    expect(unknown.code).not.toBe(0);
    expect(unknown.err).toContain("--to takes: next, reported");
    const shown = await t.run(["show", t.taskId]);
    expect(shown.out).toContain(`ofs answer ${t.gateId} approve`);
    expect(shown.out).not.toContain("runs to:");
    // The mistake in the command is no refused answer of the log.
    const log = (await t.run(["log", t.taskId])).out;
    expect(log).not.toContain("answer refused");
  });
});

describe("the target pull-request", () => {
  it("runs through the delivery and stops after it", async () => {
    const home = temp("home");
    const factory = writeDeliverFactory(join(temp("factory"), "deliver"), {
      name: "deliver",
      gate: true,
    });
    const { checkout } = makeDeliveryRepos(temp("remote"), temp("checkout"), {
      "README.md": "# demo app\n",
    });
    const registered = await cli(
      ["register", factory, "--checkout", `example/demo-app=${checkout}`],
      { home },
    );
    expect(registered.code, registered.err).toBe(0);
    const url = "https://github.com/example/demo-app/pull/5";
    const gh = setupShellGh(temp("gh"), home, [NO_OPEN_PR, createsPr(url)]);
    const drivers = fakeDrivers([
      {
        kind: "stage",
        stage: "implement",
        reply: reply.done(
          { summary: "added a greeting" },
          { files: { "greet.js": "export const greet = () => 'hi';\n" } },
        ),
      },
      {
        kind: "stage",
        stage: "deliver",
        reply: reply.done({
          title: "Add the greeting",
          summary: "Adds greet().",
          approach: "Start at greet.js.",
          keyFunctions: [
            { path: "greet.js", name: "greet", why: "returns the greeting" },
          ],
        }),
      },
      { kind: "stage", stage: "verify", reply: reply.done({ status: "done" }) },
    ]);
    const opts = {
      home,
      cwd: checkout,
      driverFactory: drivers.factory,
      env: gh.env,
    };
    const started = await cli(["run", "Add a greeting."], opts);
    const gateId = gateIdFrom(started.out);
    const answer = await cli(
      ["answer", gateId, "approve", "--to", "pull-request"],
      opts,
    );
    expect(answer.code, answer.err).toBe(0);
    expect(answer.out).toContain("runs to the pull request");
    const shown = (await cli(["show", taskIdFrom(started.out)], opts)).out;
    expect(shown).toContain(`pull request: ${url}`);
    expect(shown).toContain("stopped at the pull request, after stage deliver");
    expect(drivers.calls().map((c) => c.meta.stage)).not.toContain("verify");
    // It has been delivered, and going on does not surely lead to another delivery.
    const again = await cli(
      ["answer", gateIdFrom(answer.out), "continue", "--to", "pull-request"],
      opts,
    );
    expect(again.code).not.toBe(0);
    expect(again.err).toContain("has already been at the pull request");
  });
});

// @module-tag protection
/**
 * Delegates for gate answers (331): `ofs answer <gate> <choice> --as <delegate>` answers a
 * gate for a person under a name they declared in the machine config, and the record says so.
 *
 * Each refusal of docs/cli.md ("A delegate") has its own case; the answer that is allowed is given
 * from a shell that carries a coding agent's markers and no terminal, which is where this is used,
 * and the same shell without `--as` is still refused. Nothing here calls a model.
 *
 * The two places a delegate's answer is *not* a person's are tested where those rules live:
 * `test/proof/plan.test.ts` (it does not approve a proof plan) and `isPersonAction` below. That it
 * *is* a person's for the kickback rule and for an edge condition is in
 * `test/exec/edges-gate.test.ts`.
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { agentTaskDetail } from "../../src/mcp/records.js";
import { isPersonAction } from "../../src/numbers/gates.js";
import { updateConfig } from "../../src/registry/config.js";
import type { DelegateMapping } from "../../src/registry/delegates.js";
import { registerFactory } from "../../src/registry/registry.js";
import { getTask } from "../../src/runtime/api.js";
import { ReadHome } from "../../src/runtime/read.js";
import { openRuntime } from "../../src/runtime/runtime.js";
import type { InboxResponse } from "../../src/ui/server/api-types.js";
import { startAppServer } from "../../src/app/server/server.js";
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
  type CliRun,
  saysOf,
} from "./helpers.js";
import { tamper, Verification } from "./verify-helpers.js";

const temp = useTemp();

/** An agent's shell: a coding agent's marker set, and no terminal. */
const AGENT_SHELL = { env: { CLAUDECODE: "1" }, interactive: false };

/** How a test runs `ofs` on its own home. */
type Run = (
  args: string[],
  options?: { env?: NodeJS.ProcessEnv; interactive?: boolean },
) => Promise<CliRun>;

interface Gated {
  home: string;
  factory: string;
  /** The factory's `state.db`, for a test that writes the row behind the runtime's back. */
  db: string;
  taskId: string;
  gateId: string;
  run: Run;
  /** Declares `delegates` in this home's `config.yaml`, as a person would. */
  declare: (delegates: Record<string, DelegateMapping>) => void;
}

/** A scratch home with one task of a small factory waiting at its `ship` gate. */
async function atShipGate(
  prefix: string,
  spec: { shipGateXOfs?: string } = {},
): Promise<Gated> {
  const home = temp(`${prefix}-home`);
  const env = personEnv({ OFS_HOME: home });
  const name = `${prefix}-factory`;
  const registered = await registerFactory(
    writeFactory(temp(prefix), { name, repositories: [], ...spec }),
    { env },
  );
  const drivers = fakeDrivers();
  const run: Run = (args, options = {}) =>
    cli(args, { home, driverFactory: drivers.factory, ...options });
  const started = await run(["run", "make a change", "--factory", name]);
  expect(started.code, started.err).toBe(0);
  return {
    home,
    factory: name,
    db: join(home, "factories", registered.factory.id, "state.db"),
    taskId: taskIdFrom(started.out),
    gateId: gateIdFrom(started.out),
    run,
    declare: (delegates) =>
      updateConfig(personEnv({ OFS_HOME: home }), (config) => {
        config.delegates = delegates;
      }),
  };
}

const Payload = z.looseObject({ type: z.string(), payload: z.looseObject({}) });

/** One event's payload, as the schema above reads it from `ofs log --json`. */
type LoggedPayload = z.output<typeof Payload>["payload"];

/** The payloads of one event type of the task's log, in order. */
async function payloads(g: Gated, type: string): Promise<LoggedPayload[]> {
  const log = await g.run(["log", g.taskId, "--json"]);
  expect(log.code, log.err).toBe(0);
  return log.out
    .trim()
    .split("\n")
    .map((line) => parseJson(Payload, line))
    .filter((e) => e.type === type)
    .map((e) => e.payload);
}

/** `ofs answer <gate> <choice> --as <delegate> --no-run`, from an agent's shell. */
const answerAs = (g: Gated, choice: string, delegate = "foreman-bot") =>
  g.run(
    ["answer", g.gateId, choice, "--as", delegate, "--no-run"],
    AGENT_SHELL,
  );

describe("ofs answer --as: what is refused", () => {
  it("refuses a delegate the machine does not declare", async () => {
    const g = await atShipGate("unknown");
    const refused = await answerAs(g, "approve");
    expect(refused.code).toBe(2);
    expect(refused.err).toContain(
      'refusing to answer a gate as foreman-bot: this machine declares no delegate "foreman-bot"',
    );
    expect(await payloads(g, "gate.answered")).toEqual([]);
  });

  it("refuses a gate no rule of the delegate covers", async () => {
    const g = await atShipGate("norule");

    // The wrong factory.
    g.declare({
      "foreman-bot": { gates: [{ factory: "other-factory", gate: "ship" }] },
    });
    const wrongFactory = await answerAs(g, "approve");
    expect(wrongFactory.code).toBe(2);
    expect(wrongFactory.err).toContain(
      `refusing to answer a gate as foreman-bot: no rule of this delegate covers gate ship of stage implement in ${g.factory}.`,
    );

    // The right factory, the wrong gate name.
    g.declare({
      "foreman-bot": { gates: [{ factory: g.factory, gate: "release" }] },
    });
    expect((await answerAs(g, "approve")).code).toBe(2);

    // The right factory and gate, a stage the gate is not declared in.
    g.declare({
      "foreman-bot": {
        gates: [{ factory: g.factory, gate: "ship", stage: "report" }],
      },
    });
    const wrongStage = await answerAs(g, "approve");
    expect(wrongStage.code).toBe(2);
    expect(wrongStage.err).toContain(
      "no rule of this delegate covers gate ship",
    );
    expect(await payloads(g, "gate.answered")).toEqual([]);

    // A rule that names the stage the gate is in does cover it.
    g.declare({
      "foreman-bot": {
        gates: [{ factory: g.factory, gate: "ship", stage: "implement" }],
      },
    });
    const allowed = await answerAs(g, "approve");
    expect(allowed.code, allowed.err).toBe(0);
    expect(await payloads(g, "gate.answered")).toMatchObject([
      { by: "delegate", delegate: "foreman-bot", rule: { stage: "implement" } },
    ]);
  });

  it("refuses a choice the rule's answers do not list", async () => {
    const g = await atShipGate("choice");
    g.declare({
      "foreman-bot": {
        gates: [{ factory: g.factory, gate: "ship", answers: ["approve"] }],
      },
    });
    const refused = await answerAs(g, "reject");
    expect(refused.code).toBe(2);
    expect(refused.err).toContain(
      `refusing to answer a gate as foreman-bot: its rule for gate ship of stage implement in ${g.factory} allows only approve (got "reject").`,
    );
    expect(await payloads(g, "gate.answered")).toEqual([]);

    // The answer the rule does list goes through, and the rule is in the record.
    const allowed = await answerAs(g, "approve");
    expect(allowed.code, allowed.err).toBe(0);
    expect(await payloads(g, "gate.answered")).toMatchObject([
      {
        by: "delegate",
        delegate: "foreman-bot",
        rule: { factory: g.factory, gate: "ship", answers: ["approve"] },
      },
    ]);
  });

  it("refuses a gate that declares x-ofs.answeredBy: person", async () => {
    const g = await atShipGate("personal", {
      shipGateXOfs: "            answeredBy: person\n",
    });
    g.declare({
      "foreman-bot": { gates: [{ factory: g.factory, gate: "ship" }] },
    });
    const refused = await answerAs(g, "approve");
    expect(refused.code).toBe(2);
    expect(refused.err).toContain(
      "refusing to answer a gate as foreman-bot: gate ship of stage implement declares `x-ofs.answeredBy: person`, so only a person may answer it.",
    );
    expect(await payloads(g, "gate.answered")).toEqual([]);
    // The gate carries the declaration in its own event, which is where the check reads it.
    expect(await payloads(g, "gate.opened")).toMatchObject([
      { gate: "ship", answeredBy: "person" },
    ]);

    // A person still answers it, from their own terminal.
    const person = await g.run(["answer", g.gateId, "approve", "--no-run"]);
    expect(person.code, person.err).toBe(0);
    expect(await payloads(g, "gate.answered")).toMatchObject([{ by: "human" }]);
  });

  it("refuses a delegate inside an agent session the runtime started", async () => {
    const g = await atShipGate("session");
    g.declare({
      "foreman-bot": { gates: [{ factory: g.factory, gate: "ship" }] },
    });
    const refused = await g.run(
      ["answer", g.gateId, "approve", "--as", "foreman-bot", "--no-run"],
      { env: { OFS_AGENT_SESSION: "1" }, interactive: false },
    );
    expect(refused.code).toBe(2);
    expect(refused.err).toContain(
      "refusing to answer a gate as foreman-bot: this command runs inside an agent session (OFS_AGENT_SESSION is set), and a worker of a task never answers a gate.",
    );
    expect(await payloads(g, "gate.answered")).toEqual([]);
  });
});

describe("the machine config's delegates", () => {
  it("refuses a rule that names every factory, an unknown key and a bad name", async () => {
    const g = await atShipGate("config");
    const cases: Array<[string, string]> = [
      [
        "delegates:\n  foreman-bot:\n    gates:\n      - factory: '*'\n        gate: ship\n",
        "must name one factory by id or name, not *",
      ],
      [
        "delegates:\n  foreman-bot:\n    gates:\n      - factory: f\n        gate: ship\n        why: because\n",
        "delegates.foreman-bot.gates.0",
      ],
      [
        "delegates:\n  'not a name':\n    gates: []\n",
        "delegates.not a name: Invalid key in record",
      ],
      [
        "delegates:\n  foreman-bot:\n    gates:\n      - gate: ship\n",
        "delegates.foreman-bot.gates.0.factory",
      ],
    ];
    const file = join(g.home, "config.yaml");
    for (const [yaml, message] of cases) {
      writeFileSync(file, `factories: []\ncheckouts: {}\n${yaml}`);
      const refused = await g.run(["list"]);
      expect(refused.code, yaml).toBe(2);
      expect(refused.err, yaml).toContain("config.yaml is invalid");
      expect(refused.err, yaml).toContain(message);
    }
  });
});

describe("a delegate's answer, from an agent's shell", () => {
  it("is recorded with the delegate and its rule, the task continues and verify is clean", async () => {
    const g = await atShipGate("allowed");
    g.declare({
      "foreman-bot": {
        gates: [
          {
            factory: g.factory,
            gate: "ship",
            stage: "implement",
            answers: ["approve", "reject"],
          },
        ],
      },
    });

    // The same shell without `--as` is still refused: this is not the human channel.
    const asPerson = await g.run(
      ["answer", g.gateId, "approve", "--no-run"],
      AGENT_SHELL,
    );
    expect(asPerson.code).toBe(2);
    expect(asPerson.err).toContain(
      "this command runs inside a coding agent (CLAUDECODE is set)",
    );

    const answered = await g.run(
      [
        "answer",
        g.gateId,
        "approve",
        "--as",
        "foreman-bot",
        "--text",
        "branch verified",
      ],
      AGENT_SHELL,
    );
    expect(answered.code, answered.err).toBe(0);
    expect(answered.out).toContain(
      `answered gate ship (${g.gateId}) of task ${g.taskId} in ${g.factory} as foreman-bot (delegate)`,
    );
    // The task left the gate on the event in the log (decision 254) and ran on.
    expect(answered.out).toMatch(saysOf(g.taskId, "completed"));

    expect(await payloads(g, "gate.answered")).toMatchObject([
      {
        by: "delegate",
        delegate: "foreman-bot",
        channel: "cli",
        interactive: false,
        choice: "approve",
        text: "branch verified",
        rule: {
          factory: g.factory,
          gate: "ship",
          stage: "implement",
          answers: ["approve", "reject"],
        },
      },
    ]);

    const verified = await g.run(["verify", g.taskId]);
    expect(verified.code, verified.err).toBe(0);
    expect(verified.out).toContain("consistent");
  });
});

describe("the readers of a delegate's answer", () => {
  it("has its delegate compared by ofs verify, like the answer's other fields", async () => {
    const g = await atShipGate("verify");
    g.declare({
      "foreman-bot": { gates: [{ factory: g.factory, gate: "ship" }] },
    });
    expect((await answerAs(g, "approve")).code).toBe(0);

    // A row that names another delegate than the log does is a difference, reported like the
    // other fields of the answer and never repaired.
    tamper(g.db, [
      `UPDATE gates SET delegate = 'someone-else' WHERE id = '${g.gateId}'`,
    ]);
    const differs = await g.run(["verify", g.taskId, "--json"]);
    expect(differs.code).toBe(1);
    const report = parseJson(Verification, differs.out);
    expect(report.consistent).toBe(false);
    const found = present(
      report.differences.find((d) => d.field.includes("answering delegate")),
      "the difference about the answering delegate",
    );
    expect(found.kind).toBe("gate-answer-differs");
    expect(found.table).toContain("someone-else");
    expect(found.log).toContain("foreman-bot");
  });

  it("is named by ofs log, ofs show, the MCP task record and the control room's API", async () => {
    const g = await atShipGate("readers");
    g.declare({
      "foreman-bot": { gates: [{ factory: g.factory, gate: "ship" }] },
    });
    expect((await answerAs(g, "approve")).code).toBe(0);

    const log = await g.run(["log", g.taskId]);
    expect(log.out).toContain(
      'gate ship answered by foreman-bot (delegate) via cli: choice "approve"',
    );

    const Shown = z.looseObject({
      gates: z.array(
        z.looseObject({
          gate: z.string(),
          answeredBy: z.string().optional(),
          delegate: z.string().optional(),
          answerer: z.string().optional(),
        }),
      ),
    });
    const shown = parseJson(
      Shown,
      (await g.run(["show", g.taskId, "--json"])).out,
    );
    expect(shown.gates.find((x) => x.gate === "ship")).toMatchObject({
      answeredBy: "delegate",
      delegate: "foreman-bot",
      answerer: "foreman-bot (delegate)",
    });

    // The MCP task record, built on the read-only API the server uses.
    const rt = openRuntime({ env: personEnv({ OFS_HOME: g.home }) });
    try {
      const record = agentTaskDetail(getTask(rt, g.taskId));
      expect(record.answeredGates).toMatchObject([
        {
          gate: "ship",
          answeredBy: "delegate",
          delegate: "foreman-bot",
          answerer: "foreman-bot (delegate)",
        },
      ]);
    } finally {
      await rt.close();
    }

    const home = new ReadHome({ env: personEnv({ OFS_HOME: g.home }) });
    const server = await startAppServer({
      home,
      port: 0,
      webRoot: PAGE_ROOT,
      offsetMinutes: () => 0,
    });
    try {
      const inbox = await httpJson<InboxResponse>(server.port, "/api/inbox");
      const view = present(
        inbox.answered.find((a) => a.id === g.gateId),
        "the answered gate in the inbox",
      );
      expect(view.by).toBe("delegate");
      expect(view.delegate).toBe("foreman-bot");
      expect(view.answerer).toBe("foreman-bot (delegate)");
    } finally {
      await server.close();
      home.close();
    }
  });
});

describe("what a delegate's answer does not count as", () => {
  it("is not an answer a person gave, whatever terminal it came from", () => {
    // A person at a terminal: counted (decision 86).
    expect(
      isPersonAction({ by: "human", channel: "cli", interactive: true }),
    ).toBe(true);
    // The same terminal, a delegate: not counted (334).
    for (const interactive of [true, false]) {
      expect(
        isPersonAction({
          by: "delegate",
          channel: "cli",
          interactive,
          delegate: "foreman-bot",
        }),
      ).toBe(false);
    }
  });
});

describe("an answer without --as", () => {
  it("is still a person's: by human, no delegate and no rule", async () => {
    const g = await atShipGate("person");
    const answered = await g.run(["answer", g.gateId, "approve", "--no-run"]);
    expect(answered.code, answered.err).toBe(0);
    const [payload] = await payloads(g, "gate.answered");
    expect(payload).toMatchObject({
      by: "human",
      channel: "cli",
      interactive: true,
    });
    expect(payload?.["delegate"]).toBeUndefined();
    expect(payload?.["rule"]).toBeUndefined();
    // The readers name the person by `by` alone: no "(delegate)" anywhere.
    const log = await g.run(["log", g.taskId]);
    expect(log.out).toContain("gate ship answered by human via cli");
    expect(log.out).not.toContain("(delegate)");
    const Shown = z.looseObject({
      gates: z.array(
        z.looseObject({ gate: z.string(), answerer: z.string().optional() }),
      ),
    });
    const shown = parseJson(
      Shown,
      (await g.run(["show", g.taskId, "--json"])).out,
    );
    expect(shown.gates.find((x) => x.gate === "ship")?.answerer).toBe("human");
  });
});

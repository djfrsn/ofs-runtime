/**
 * A review loop that cannot end, over `examples/deliver-factory` (docs/execution.md, docs/review-loop.md):
 * a review that asks for changes again on the commit it last asked on sends the task to the gate
 * `stuck`; any other round goes on as it always did. The scripted agent, real worktrees, a fake
 * `gh` and a local bare repository as the remote.
 */
import { cpSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { reply } from "../../src/exec/fake-agent.js";
import type { OfsEvent } from "../../src/exec/events.js";
import { readTaskLog } from "../../src/exec/log.js";
import { Store } from "../../src/exec/store.js";
import { BESIDE } from "../helpers/beside.js";
import { makeDeliveryRepos, mapRoles } from "../helpers/delivery.js";
import { createsPr, NO_OPEN_PR } from "../helpers/fake-gh.js";
import { setupShellGh } from "../helpers/fake-gh-shell.js";
import { reviewResult } from "../review/helpers.js";
import {
  cli,
  fakeDrivers,
  gateIdFrom,
  present,
  taskIdFrom,
  useTemp,
  type CliRun,
  saysOf,
} from "./helpers.js";

// The tests run beside each other: most of their time is spent waiting for programs.
const temp = useTemp("file");
const EXAMPLE = fileURLToPath(
  new URL("../../examples/deliver-factory", import.meta.url),
);
const SEED = {
  "README.md": "# demo app\n",
  "package.json": JSON.stringify({
    name: "demo-app",
    private: true,
    scripts: { test: "git --version" },
  }),
};
const ASKS = reviewResult([
  {
    file: "greet.js",
    line: 1,
    severity: "high",
    description: "Give the measured time.",
  },
]);

/** What each visit does: whether implement changes a file, and whether review approves. */
interface Rounds {
  changes: boolean[];
  approves: boolean[];
}

/** Runs a task of the example up to its first stop, and returns what the cases read and do. */
async function start(rounds: Rounds) {
  const home = temp("home");
  const factory = join(temp("factory"), "deliver-factory");
  cpSync(EXAMPLE, factory, { recursive: true });
  const { checkout } = makeDeliveryRepos(
    temp("remote"),
    temp("checkout"),
    SEED,
  );
  mapRoles(home);
  const registered = await cli(
    ["register", factory, "--checkout", `example/demo-app=${checkout}`],
    { home },
  );
  expect(registered.code, registered.out + registered.err).toBe(0);
  const gh = setupShellGh(temp("gh"), home, [
    NO_OPEN_PR,
    createsPr("https://github.com/example/demo-app/pull/7"),
    { match: ["api"], stdout: "HTTP/2.0 201 Created\r\n\r\n{}\n" },
  ]);
  const drivers = fakeDrivers([
    {
      kind: "stage",
      stage: "implement",
      reply: ({ meta }) => {
        const visit = meta.visit ?? 1;
        const files = { "greet.js": `export const visit = ${visit};\n` };
        return reply.done(
          { summary: `visit ${visit}` },
          rounds.changes[visit - 1] ? { files } : {},
        );
      },
    },
    {
      kind: "stage",
      stage: "review",
      reply: ({ meta }) =>
        reply.done(
          rounds.approves[(meta.visit ?? 1) - 1] ? reviewResult() : ASKS,
        ),
    },
    {
      kind: "stage",
      stage: "stuck",
      reply: reply.done({ note: "They do not agree." }),
    },
    {
      kind: "stage",
      stage: "deliver",
      reply: reply.done({
        title: "Add the greeting",
        summary: "Adds it.",
        approach: "Start at greet.js.",
        keyFunctions: [],
      }),
    },
  ]);
  const opts = {
    home,
    cwd: checkout,
    driverFactory: drivers.factory,
    env: gh.env,
  };
  const first = await cli(["run", "Add a greeting."], opts);
  expect(first.err).toBe("");
  const taskId = taskIdFrom(first.out);
  const events = (): OfsEvent[] => {
    const store = Store.open(
      { name: "deliver-factory", root: factory },
      { env: { OFS_HOME: home } },
    );
    try {
      return readTaskLog(store, taskId);
    } finally {
      store.close();
    }
  };
  return {
    first,
    taskId,
    events,
    run: (args: string[]): Promise<CliRun> => cli(args, opts),
    /** The stages entered, in order, each with its visit. */
    entered: () =>
      events().flatMap((e) =>
        e.type === "stage.started" ? [`${e.stage} ${e.payload.visit}`] : [],
      ),
    prompt: (stage: string, visit: number) =>
      present(
        drivers
          .calls()
          .find((c) => c.meta.stage === stage && c.meta.visit === visit),
        `the prompt of ${stage} ${visit}`,
      ).prompt,
  };
}

/** The review asks twice, and the visit of implement between the two changes nothing. */
const STUCK: Rounds = {
  changes: [true, false, true],
  approves: [false, false, true],
};
const TO_THE_GATE = [
  "implement 1",
  "review 1",
  "implement 2",
  "review 2",
  "stuck 1",
];

describe("a review that asks again on the same commit", BESIDE, () => {
  it("takes the task to the gate, and `again` takes its text to the implementer", async () => {
    const s = await start(STUCK);
    expect(s.entered()).toEqual(TO_THE_GATE);
    expect(s.first.out).toContain("gate stuck");

    // The edge says what it saw: the value, the earlier visit and the commit of both.
    const events = s.events();
    const edge = events.findLast((e) => e.type === "edge.chosen");
    const ended = events.flatMap((e) =>
      e.type === "stage.ended" && e.stage === "review"
        ? [e.payload.headCommit]
        : [],
    );
    expect(ended[1]).toBe(ended[0]);
    expect(edge?.payload).toMatchObject({
      from: "review",
      to: "stuck",
      how: "output",
      choice: 1,
      condition: {
        of: "review",
        output: "verdict",
        value: "changes_requested",
        workUnchanged: { visit: 1, commit: ended[0] },
      },
    });
    expect((await s.run(["log", s.taskId])).out).toContain(
      'edge review -> stuck (by output review.verdict = "changes_requested", the work unchanged since visit 1)',
    );

    const text = "It takes 420 ms.";
    const done = await s.run([
      "answer",
      gateIdFrom(s.first.out),
      "again",
      "--text",
      text,
    ]);
    expect(done.out, done.err).toMatch(saysOf(s.taskId, "completed"));
    expect(s.prompt("implement", 3)).toContain(text);
    expect(s.entered().slice(TO_THE_GATE.length)).toEqual([
      "implement 3",
      "review 3",
      "deliver 1",
    ]);
    const verified = await s.run(["verify", s.taskId]);
    expect(verified.code, verified.out + verified.err).toBe(0);
  });

  it.each([
    { answer: "accept", after: ["deliver 1"] },
    { answer: "stop", after: [] },
  ])("`$answer` at the gate goes on to: $after", async ({ answer, after }) => {
    const s = await start(STUCK);
    const done = await s.run(["answer", gateIdFrom(s.first.out), answer]);
    expect(done.out, done.err).toMatch(saysOf(s.taskId, "completed"));
    expect(s.entered()).toEqual([...TO_THE_GATE, ...after]);
  });
});

describe("a round that is no deadlock", BESIDE, () => {
  it("goes on when nothing changed and the review then approves", async () => {
    const s = await start({ changes: [true, false], approves: [false, true] });
    expect(s.first.out).toMatch(saysOf(s.taskId, "completed"));
    expect(s.entered()).toEqual([
      "implement 1",
      "review 1",
      "implement 2",
      "review 2",
      "deliver 1",
    ]);
    expect(s.events().some((e) => e.type === "gate.opened")).toBe(false);
  });

  it("goes back to implement when a commit lies between the two reviews", async () => {
    const s = await start({
      changes: [true, true, true],
      approves: [false, false, true],
    });
    expect(s.first.out).toMatch(saysOf(s.taskId, "completed"));
    expect(s.entered()).toEqual([
      "implement 1",
      "review 1",
      "implement 2",
      "review 2",
      "implement 3",
      "review 3",
      "deliver 1",
    ]);
    expect(s.events().some((e) => e.type === "gate.opened")).toBe(false);
  });
});

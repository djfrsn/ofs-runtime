/**
 * New acceptance criteria given with a rework (`ofs answer <gate> <choice> --criteria <file>`,
 * docs/cli.md): what is recorded, what the implementer and the reviewer are then told, what is
 * refused with nothing logged, and a task answered without the flag, which is as it always was.
 */
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { stringify } from "yaml";
import { z } from "zod";
import { criteriaInForce } from "../../src/exec/answerer.js";
import { reply, type FakeRule } from "../../src/exec/fake-agent.js";
import type { JsonObject } from "../../src/model/types.js";
import { updateConfig } from "../../src/registry/config.js";
import {
  logOf,
  registered,
  reviewResult,
  reviewRules,
} from "../review/helpers.js";
import { ANTHROPIC_ONLY } from "../review/machines.js";
import {
  cli,
  fakeDrivers,
  gateIdFrom,
  parseJson,
  personEnv,
  present,
  taskIdFrom,
  useTemp,
  type CliRun,
} from "./helpers.js";

const temp = useTemp();

const OLD = "Given a name, then the greeting is formal.";
const NEW = "Given a name, then the greeting is short.";
const NEWER = "Given a name, then the greeting is loud.";
const REWORK = "Formal was wrong: make it short.";

/** implement -> review -> ship, whose answer `rework` goes back to implement and `ship` ends. */
function writeShipFactory(
  dir: string,
  ship: JsonObject,
  x: JsonObject,
  more: JsonObject = {},
): void {
  const factory = {
    schemaVersion: "0.2.0",
    name: "review-test",
    repositories: [{ owner: "example-test", name: "app" }],
    workerDefaults: { model: "test-model" },
    "x-ofs": { risk: { default: "medium" } },
    blueprint: {
      worker: "foreman",
      start: { to: "implement" },
      stages: {
        implement: {
          worker: "implementer",
          prompt: "Make the change.",
          outputs: "A summary.",
          "x-ofs": x,
          to: "review",
        },
        review: {
          worker: "reviewer",
          prompt: "Review it.",
          "x-ofs": { review: true },
          to: [
            {
              stage: "implement",
              when: "Changes were requested.",
              "x-ofs": {
                when: { output: "verdict", equals: "changes_requested" },
              },
            },
            { stage: "ship", when: "Otherwise." },
          ],
        },
        ship: { worker: "foreman", prompt: "Write a note.", ...ship },
        ...more,
      },
    },
  };
  writeFileSync(join(dir, "factory.yaml"), stringify(factory));
}

const SHIP: JsonObject = {
  gates: {
    ship: {
      prompt: "Ship it?",
      outputs: "ship or rework",
      "x-ofs": { answers: ["ship", "rework"] },
    },
  },
  to: [
    {
      stage: "implement",
      when: "Answered rework.",
      "x-ofs": { when: { gate: "ship", equals: "rework" } },
    },
    { stage: "end", when: "Otherwise." },
  ],
};

/** The same gate, asked by the worker in the middle of its turn. */
const SHIP_ASKS: FakeRule = {
  kind: "stage",
  stage: "ship",
  reply: reply.needsGate("ship", "Ship?"),
};

/** Reviews answer the criteria their own prompt lists; the first `reject` of them find one unmet. */
function rules(reject: number, extra: FakeRule[]): FakeRule[] {
  let reviews = 0;
  return reviewRules({
    extra: [
      ...extra,
      {
        kind: "stage",
        stage: "review",
        reply: (turn) => {
          reviews += 1;
          const ids = [...turn.prompt.matchAll(/^- `(AC\d+)` /gm)].map((m) =>
            present(m[1], "a criterion's id"),
          );
          const finding = {
            file: "src/greet.js",
            line: 1,
            severity: "high",
            description: "not there",
          };
          const outputs = reviewResult(
            reviews <= reject ? [finding] : [],
            ids.length > 0 ? ids : ["request"],
          );
          return { result: { status: "done", outputs } };
        },
      },
      {
        kind: "stage",
        stage: "ship",
        reply: { result: { status: "done", outputs: { note: "ready" } } },
      },
    ],
  });
}

interface Waiting {
  home: string;
  taskId: string;
  gateId: string;
  run: (args: string[], env?: NodeJS.ProcessEnv) => Promise<CliRun>;
  /** The prompts of the stage's turns so far, oldest first. */
  prompts: (stage: string) => string[];
}

function criteriaFile(...texts: string[]): string {
  const file = join(temp("criteria"), "criteria.txt");
  writeFileSync(file, texts.map((text, i) => `${i + 1}. ${text}\n`).join(""));
  return file;
}

/** A task that waits at the first gate the factory opens. */
async function waiting(
  spec: {
    given?: string[];
    ship?: JsonObject;
    implement?: JsonObject;
    /** More stages of the blueprint, by name. */
    stages?: JsonObject;
    reject?: number;
    extra?: FakeRule[];
  } = {},
): Promise<Waiting> {
  const { home, repo, factory } = await registered(temp, ANTHROPIC_ONLY);
  writeShipFactory(
    factory,
    spec.ship ?? SHIP,
    spec.implement ?? {},
    spec.stages,
  );
  const drivers = fakeDrivers(rules(spec.reject ?? 0, spec.extra ?? []));
  const run: Waiting["run"] = (args, env = {}) =>
    cli(args, { home, cwd: repo, driverFactory: drivers.factory, env });
  const given = spec.given ?? [OLD];
  const flags =
    given.length === 0 ? [] : ["--criteria", criteriaFile(...given)];
  const started = await run(["run", "Add a greeting.", ...flags]);
  expect(started.code, started.err).toBe(0);
  return {
    home,
    taskId: taskIdFrom(started.out),
    gateId: gateIdFrom(started.out),
    run,
    prompts: (stage) =>
      drivers
        .calls()
        .filter((c) => c.kind === "stage" && c.meta.stage === stage)
        .map((c) => c.prompt),
  };
}

const Shown = z.looseObject({
  factory: z.object({ id: z.string() }),
  factoryDigest: z.string(),
  criteria: z.array(z.object({ id: z.string(), text: z.string() })).optional(),
  criteriaChange: z
    .object({ gate: z.string(), by: z.string(), at: z.string() })
    .optional(),
});

const shown = async (w: Waiting) =>
  parseJson(Shown, (await w.run(["show", w.taskId, "--json"])).out);

/** `ofs answer <gate> rework --criteria <file with the texts>` and more arguments. */
const rework = (gateId: string, texts: string[], ...more: string[]) => [
  "answer",
  gateId,
  "rework",
  "--criteria",
  criteriaFile(...texts),
  ...more,
];

/** Runs an answer that must be refused with `reason`, and checks that the log did not change. */
async function refused(
  w: Waiting,
  args: string[],
  reason: string,
): Promise<void> {
  const before = await logOf(w.home, w.taskId);
  const answer = await w.run(["answer", w.gateId, ...args]);
  expect(answer.code).toBe(2);
  expect(answer.err).toContain(reason);
  expect(await logOf(w.home, w.taskId)).toEqual(before);
}

describe("a rework with --criteria", () => {
  it("records them with who answered, and tells the implementer and the reviewer the new ones", async () => {
    const w = await waiting();
    const answer = await w.run(
      rework(w.gateId, [NEW, "Second."], "--text", REWORK),
    );
    expect(answer.code, answer.err).toBe(0);

    const log = await logOf(w.home, w.taskId);
    const criteria = [
      { id: "AC1", text: NEW },
      { id: "AC2", text: "Second." },
    ];
    const at = log.findIndex((e) => e.type === "gate.answered");
    expect(log[at]?.payload).toMatchObject({
      choice: "rework",
      text: REWORK,
      by: "human",
      criteria,
    });
    // The criteria in force at any point are read from the log up to that point.
    expect(criteriaInForce(log.slice(0, at)).criteria).toEqual([
      { id: "AC1", text: OLD },
    ]);
    expect(criteriaInForce(log.slice(0, at + 1)).criteria).toEqual(criteria);

    const implement = present(w.prompts("implement")[1], "the rework's prompt");
    expect(implement).toContain(REWORK);
    expect(implement).toContain(`- \`AC1\` ${NEW}\n- \`AC2\` Second.`);
    expect(implement).toMatch(
      /The criteria were changed at gate ship by human at \d{4}-.*Z; these replace every one given before\. The change is done/,
    );
    expect(implement).not.toContain(OLD);

    const review = present(w.prompts("review")[1], "the second review");
    expect(review).toContain(`- \`AC1\` ${NEW}\n- \`AC2\` Second.`);
    expect(review).toMatch(
      /The criteria were changed at gate ship by human at \d{4}-.*Z; these replace/,
    );
    expect(review).not.toContain(OLD);
    expect(review).not.toContain("Given with the task's request:");
    // What the first review answered was about the old AC1, and the brief says so.
    expect(review).toContain(
      "approved, 0 finding(s); made against criteria replaced since",
    );

    const now = await shown(w);
    expect(now.criteria).toEqual(criteria);
    expect(now.criteriaChange).toMatchObject({ gate: "ship", by: "human" });
    expect((await w.run(["show", w.taskId])).out).toMatch(
      / {2}acceptance criteria \(changed at gate ship by human at .*Z\):\n {4}AC1: /,
    );
    expect((await w.run(["log", w.taskId])).out).toContain(
      "acceptance criteria replaced (2)",
    );
    const verified = await w.run(["verify", w.taskId]);
    expect(verified.code, verified.out + verified.err).toBe(0);
  });

  it("a second one replaces the first, and a delegate that may answer rework may give them", async () => {
    const w = await waiting();
    const first = await w.run(rework(w.gateId, [NEW]));
    expect(first.code, first.err).toBe(0);
    updateConfig(personEnv({ OFS_HOME: w.home }), (config) => {
      config.delegates = {
        "foreman-bot": {
          gates: [
            { factory: "review-test", gate: "ship", answers: ["rework"] },
          ],
        },
      };
    });
    const second = await w.run(
      rework(gateIdFrom(first.out), [NEWER], "--as", "foreman-bot"),
      { CLAUDECODE: "1" },
    );
    expect(second.code, second.err).toBe(0);

    const now = await shown(w);
    expect(now.criteria).toEqual([{ id: "AC1", text: NEWER }]);
    expect(now.criteriaChange?.by).toBe("foreman-bot (delegate)");
    for (const stage of ["implement", "review"]) {
      const prompt = w.prompts(stage)[2];
      expect(prompt).toContain(`- \`AC1\` ${NEWER}`);
      expect(prompt).toContain("by foreman-bot (delegate) at ");
      expect(prompt).not.toContain(NEW);
    }
  });

  it("gives criteria to a task that was started without any", async () => {
    const w = await waiting({ given: [] });
    const answer = await w.run(rework(w.gateId, [NEW]));
    expect(answer.code, answer.err).toBe(0);
    expect(w.prompts("review")[1]).toContain(`- \`AC1\` ${NEW}`);
  });
});

describe("--criteria refused, with nothing logged", () => {
  it("with a choice that does not send the task back, and with none", async () => {
    const w = await waiting();
    const file = criteriaFile(NEW);
    await refused(
      w,
      ["ship", "--criteria", file],
      `criteria can be given only with a choice that sends the task back to work, and the choice "ship" at gate ${w.gateId} (ship) does not: only rework does`,
    );
    await refused(
      w,
      ["--text", "hm", "--criteria", file],
      "an answer without a choice",
    );
    // The gate is still open: the right answer is accepted afterwards.
    const right = await w.run(rework(w.gateId, [NEW], "--no-run"));
    expect(right.code, right.err).toBe(0);
  });

  it("with a file that is missing or not valid", async () => {
    const w = await waiting();
    await refused(
      w,
      ["rework", "--criteria", "nowhere.txt"],
      "error: --criteria nowhere.txt: no such file",
    );
    const empty = join(temp("criteria"), "empty.txt");
    writeFileSync(empty, "# Only a heading\n");
    await refused(
      w,
      ["rework", "--criteria", empty],
      `error: --criteria ${empty} holds no criterion`,
    );
  });

  it("at a visit-limit gate", async () => {
    const w = await waiting({
      implement: {
        maxVisits: 1,
        atVisitLimit: { gate: true, accept: "review" },
      },
      reject: 1,
    });
    for (const choice of ["again", "accept"])
      await refused(
        w,
        [choice, "--criteria", criteriaFile(NEW)],
        "it is the gate at a stage's visit limit",
      );
  });

  it("at a gate the worker asked for in the middle of its work", async () => {
    const w = await waiting({ extra: [SHIP_ASKS] });
    await refused(
      w,
      ["rework", "--criteria", criteriaFile(NEW)],
      "asked for it in the middle of its work",
    );
  });

  it("when the runtime holds no copy of the factory the task runs under", async () => {
    const w = await waiting();
    const task = await shown(w);
    const state = join(w.home, "factories", task.factory.id);
    rmSync(join(state, "blobs", task.factoryDigest));
    await refused(
      w,
      ["rework", "--criteria", criteriaFile(NEW)],
      "the runtime holds no copy of the factory this task runs under",
    );
  });

  it("at a gate after which a worker chooses the edge", async () => {
    const w = await waiting({
      ship: {
        ...SHIP,
        to: [
          { stage: "implement", when: "Answered rework." },
          { stage: "end", when: "Answered ship." },
        ],
      },
    });
    await refused(
      w,
      ["rework", "--criteria", criteriaFile(NEW)],
      "no declared answer of this gate does, by an edge the runtime follows itself",
    );
  });
});

/** An edge the runtime follows when gate `ship` was answered with `choice`. */
const edge = (stage: string, choice: string) => ({
  stage,
  when: `Answered ${choice}.`,
  "x-ofs": { when: { gate: "ship", equals: choice } },
});
/** The part of a refusal that names the stage the choice leads to. */
const unvisited = (stage: string) =>
  `does not (it leads to stage ${stage}, which the task has not been in yet, and only a stage it has been in counts as back)`;

describe("an edge into a stage the task has not been in", () => {
  it("takes no criteria, and the refusal names the stage; a rework takes them from its second use", async () => {
    // `rework` goes to `fix` and `ship` to `deliver`: the task enters each only from this gate.
    const next = {
      worker: "implementer",
      prompt: "Go on.",
      outputs: "A note.",
    };
    const w = await waiting({
      ship: { ...SHIP, to: [edge("fix", "rework"), edge("deliver", "ship")] },
      stages: {
        fix: { ...next, to: "review" },
        deliver: { ...next, to: "end" },
      },
      extra: [
        { kind: "stage", stage: "fix", reply: reply.done({ note: "x" }) },
      ],
    });
    const file = criteriaFile(NEW);
    await refused(
      w,
      ["rework", "--criteria", file],
      `${unvisited("fix")}: no declared answer of this gate does yet`,
    );
    const plain = await w.run(["answer", w.gateId, "rework", "--text", REWORK]);
    expect(plain.code, plain.err).toBe(0);
    w.gateId = gateIdFrom(plain.out);
    // A step forward into a stage of its own is still told which answer leads back.
    await refused(
      w,
      ["ship", "--criteria", file],
      `${unvisited("deliver")}: only rework does`,
    );
    const second = await w.run(rework(w.gateId, [NEW]));
    expect(second.code, second.err).toBe(0);
    expect(w.prompts("fix")[1]).toContain(`- \`AC1\` ${NEW}`);
  });
});

describe("a rework without --criteria", () => {
  it("leaves the criteria, the prompts and the record as they were", async () => {
    const w = await waiting();
    const answer = await w.run(["answer", w.gateId, "rework", "--text", "Go."]);
    expect(answer.code, answer.err).toBe(0);
    const answered = (await logOf(w.home, w.taskId)).find(
      (e) => e.type === "gate.answered",
    );
    expect(answered?.payload).not.toHaveProperty("criteria");
    const now = await shown(w);
    expect(now.criteria).toEqual([{ id: "AC1", text: OLD }]);
    expect(now).not.toHaveProperty("criteriaChange");
    expect(w.prompts("implement")[1]).toContain(
      `## Acceptance criteria\nGiven with the task's request. The change is done when every one of them holds; build and test against this list, and a review checks each of them by its id:\n\n- \`AC1\` ${OLD}`,
    );
    const review = w.prompts("review")[1];
    expect(review).toContain(
      `## Acceptance criteria\nGiven with the task's request:\n- \`AC1\` ${OLD}`,
    );
    expect(review).toContain("approved, 0 finding(s); every criterion met");
    expect(review).toContain(
      "The runtime collected no proof evidence for this task.",
    );
  });
});

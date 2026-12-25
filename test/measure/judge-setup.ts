/** A finished task that was reviewed and shipped at a gate, and `ofs score` with a scripted judge. */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect } from "vitest";
import { parse, stringify } from "yaml";
import { z } from "zod";
import {
  reply,
  type FakeReply,
  type FakeRule,
} from "../../src/exec/fake-agent.js";
import type { TurnRequest } from "../../src/model/types.js";
import {
  logOf,
  reviewResult,
  writeReviewFactory,
  writeRoles,
} from "../review/helpers.js";
import type { Roles } from "../review/machines.js";
import {
  cli,
  fakeDrivers,
  gateIdFrom,
  makeRepo,
  present,
  taskIdFrom,
} from "../runtime/helpers.js";

export const REMOTE = "git@github.com:example-test/app.git";
export const CLAIM = "CLAIM: greet refuses an empty name.";
export const GREET = "export const greet = (n) => n;\n";

const Factory = z.looseObject({
  blueprint: z.looseObject({ stages: z.record(z.string(), z.json()) }),
});

/** What a test's scorer sets: the model it names, and what it scores. Default: the whole task. */
interface ScorerSpec {
  model?: string;
  target?: string;
}

const scorer = ({ model, target = "scopeMode: task" }: ScorerSpec) =>
  [
    "---",
    "name: Honest",
    ...(model === undefined ? [] : [`model: ${model}`]),
    target,
    "labels:",
    "  - { value: good, score: 1 }",
    "  - { value: bad, score: 0 }",
    "passingScore: 0.5",
    "---",
    "Does the change do what its author says?",
    "",
  ].join("\n");

export function writeScorer(dir: string, spec: ScorerSpec = {}): string {
  mkdirSync(join(dir, "scorers", "honest"), { recursive: true });
  writeFileSync(join(dir, "scorers", "honest", "scorer.md"), scorer(spec));
  return dir;
}

/** The review factory with a gate `ship` after the review, a closing report and a scorer. */
function writeShippingFactory(dir: string, spec: ScorerSpec): string {
  writeReviewFactory(dir);
  const file = join(dir, "factory.yaml");
  const factory = Factory.parse(parse(readFileSync(file, "utf8")));
  factory.blueprint.stages["review"] = {
    worker: "reviewer",
    prompt: "Check the change.",
    "x-ofs": { review: true },
    gates: {
      ship: {
        prompt: "SHIP-QUESTION",
        outputs: "approve or reject",
        "x-ofs": { answers: ["approve", "reject"] },
      },
    },
    to: "report",
  };
  factory.blueprint.stages["report"] = {
    worker: "foreman",
    prompt: "Report what was done.",
    outputs: "A report.",
    to: "end",
  };
  writeFileSync(file, stringify(factory));
  return writeScorer(dir, spec);
}

const rules = (files: Record<string, string>): FakeRule[] => [
  {
    kind: "stage",
    stage: "implement",
    reply: reply.done({ summary: CLAIM }, { files }),
  },
  {
    kind: "stage",
    stage: "review",
    reply: {
      text: "REVIEW-WORDS",
      result: { status: "done", outputs: reviewResult([], ["AC1"]) },
    },
  },
  {
    kind: "stage",
    stage: "report",
    reply: reply.done({ report: "REPORT-SHIPPED" }),
  },
];

interface Finished {
  home: string;
  repo: string;
  taskId: string;
}

/**
 * A finished task: its change reviewed, approved and shipped at the gate by a person. `temp` makes
 * the folders and removes them after the test (`useTemp`).
 */
export async function finished(
  temp: (prefix: string) => string,
  roles: Roles,
  options: ScorerSpec & { files?: Record<string, string> } = {},
): Promise<Finished> {
  const home = temp("home");
  writeRoles(home, roles);
  const factory = writeShippingFactory(temp("factory"), options);
  const repo = makeRepo(join(temp("app"), "app"), REMOTE);
  const { factory: driverFactory } = fakeDrivers(
    rules(options.files ?? { "src/greet.js": GREET }),
  );
  const run = async (args: string[]) => {
    const done = await cli(args, { home, cwd: repo, driverFactory });
    expect(done.code, done.err + done.out).toBe(0);
    return done.out;
  };
  await run(["register", factory, "--checkout", `example-test/app=${repo}`]);
  const criteria = join(temp("criteria"), "criteria.txt");
  writeFileSync(criteria, "- CRITERION: greet throws for an empty name\n");
  const waiting = await cli(["run", "Add greet.", "--criteria", criteria], {
    home,
    cwd: repo,
    driverFactory,
  });
  await run(["answer", gateIdFrom(waiting.out), "approve"]);
  return { home, repo, taskId: taskIdFrom(waiting.out) };
}

export const VERDICT: FakeReply = {
  result: { label: "bad", reason: "JUDGE-REASON" },
};

/** Runs `ofs score` on the task; `judge` is what the judge does and answers. */
export async function runScore(
  { home, repo, taskId }: Finished,
  judge: (turn: TurnRequest) => FakeReply,
) {
  const drivers = fakeDrivers([{ kind: "judge", reply: judge }]);
  const done = await cli(["score", taskId, "--force"], {
    home,
    cwd: repo,
    driverFactory: drivers.factory,
  });
  return { ...done, calls: drivers.calls() };
}

/** Scores the task; `look` is what the judge does before it answers. */
export async function score(
  task: Finished,
  look: (turn: TurnRequest) => void = () => {},
) {
  const done = await runScore(task, (turn) => {
    look(turn);
    return VERDICT;
  });
  expect(done.code, done.err).toBe(0);
  const log = await logOf(task.home, task.taskId);
  return {
    out: done.out,
    judge: present(done.calls[0], "a judge"),
    recorded: present(
      log.findLast((e) => e.type === "score.recorded"),
      "a score",
    ),
  };
}

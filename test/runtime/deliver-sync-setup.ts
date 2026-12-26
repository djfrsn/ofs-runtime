/**
 * The setup of the `x-ofs.deliver.sync` tests (docs/delivery.md): a factory that implements,
 * reviews, delivers with a sync and may deliver again; a check that records the commit it ran on
 * and the base it was given; a local bare repository as the remote, and a way for "another
 * person" to merge into its `main` while the task runs. The scripted agent and a fake `gh`.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { expect } from "vitest";
import { z } from "zod";
import type { DeliverSyncedPayload } from "../../src/deliver/sync-types.js";
import type { OfsEvent } from "../../src/exec/events.js";
import { reply, type FakeRule } from "../../src/exec/fake-agent.js";
import { readTaskLog } from "../../src/exec/log.js";
import { Store } from "../../src/exec/store.js";
import {
  makeDeliveryRepos,
  mapRoles,
  otherClone,
  setupGh,
} from "../helpers/delivery.js";
import {
  createsPr,
  editsPr,
  noPrThen,
  type FakeGh,
} from "../helpers/fake-gh.js";
import { putOn, refOf } from "../helpers/repo-again.js";
import { cli, fakeDrivers, parseJson, present, taskIdFrom } from "./helpers.js";

const PR_URL = "https://github.com/example/demo-app/pull/9";
const NAME = "sync-factory";

/** The factory: implement, review, deliver (with sync), and `verify` that may deliver again. */
function factoryYaml(check: string, limits: Limits): string {
  return `schemaVersion: "0.2.0"
name: ${NAME}
codeForges:
  - github
repositories:
  - owner: example
    name: demo-app
workerDefaults:
  model: test-model
x-ofs:
  risk:
    default: medium
    rules:
      - tier: high
        paths: ["vendor/**"]
blueprint:
  worker: foreman
  start:
    to: implement
  stages:
    implement:
      worker: implementer
      prompt: Make the change.
      outputs: A summary of the change.
      x-ofs: ${limits.implement ?? "{}"}
      to: review
    review:
      worker: reviewer
      prompt: Review the change.
      x-ofs:
        review: true
        maxVisits: ${limits.review ?? 5}
      to:
        - stage: implement
          when: changes requested
          x-ofs:
            when: { output: verdict, equals: changes_requested }
        - stage: deliver
          when: approved
          x-ofs:
            when: { output: verdict, equals: approved }
    deliver:
      worker: implementer
      prompt: Write the pull request's description.
      outputs: The parts of the description the runtime asks for.
      x-ofs:
        maxVisits: ${limits.deliver ?? 5}
${limits.unchecked === true ? "" : `        checks:\n          - name: check\n            run: node ${JSON.stringify(check)}\n`}        deliver:
${limits.plain === true ? "" : "          rework: implement\n          sync: true\n"}          base: main
      to: verify
    verify:
      worker: foreman
      prompt: Say whether the pull request has to be delivered again.
      outputs: '{ "status": "again" or "done" }'
      x-ofs:
        outputSchema:
          type: object
          required: [status]
          properties:
            status: { enum: [again, done] }
      to:
        - stage: deliver
          when: again
          x-ofs:
            when: { output: status, equals: again }
        - stage: end
          when: done
          x-ofs:
            when: { output: status, equals: done }
`;
}

function write(file: string, text: string): void {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
}

/** One line the check wrote: the commit it ran on and the base it was given. */
const CheckLine = z.object({ head: z.string(), base: z.string().nullable() });

/** What a scripted turn does beside its reply: per stage and visit, in the task's worktree. */
type Hook = (cwd: string, prompt: string) => void;

/** The visit limits of the factory's stages. */
interface Limits {
  /** `x-ofs` of `implement`, as a YAML flow mapping. */
  implement?: string;
  /** `x-ofs.maxVisits` of the stage. */
  review?: number;
  deliver?: number;
  /** The delivery neither syncs nor sends a failed check to `implement`. */
  plain?: boolean;
  /** The delivery has no check of its own. */
  unchecked?: boolean;
}

export interface Script {
  /** The files the implementer writes on each visit. */
  files: (visit: number) => Record<string, string>;
  limits?: Limits;
  /** The runs of the delivery check that fail, counted from 1. */
  failingChecks?: readonly number[];
  /** The visits of `review` that ask for changes. */
  changesAt?: readonly number[];
  implement?: Record<number, Hook>;
  /** `verify`'s answer per visit: deliver again, or done. */
  again?: (visit: number) => boolean;
  verify?: Record<number, Hook>;
}

/** A review that asks for changes. */
const CHANGES = {
  verdict: "changes_requested",
  criteria: [{ id: "request", met: false, evidence: "scripted" }],
  findings: [
    {
      file: "shared.txt",
      line: 1,
      severity: "high",
      description: "Not what was asked.",
      blocks: "criterion",
    },
  ],
};

function rules(script: Script): FakeRule[] {
  return [
    {
      kind: "stage",
      stage: "implement",
      reply: (turn) => {
        const visit = turn.meta.visit ?? 1;
        script.implement?.[visit]?.(turn.cwd, turn.prompt);
        return reply.done(
          { summary: "made the change" },
          { files: script.files(visit) },
        );
      },
    },
    {
      kind: "stage",
      stage: "review",
      reply: (turn) =>
        script.changesAt?.includes(turn.meta.visit ?? 1)
          ? reply.done(CHANGES)
          : reply.done({
              verdict: "approved",
              criteria: [{ id: "request", met: true, evidence: "scripted" }],
              findings: [],
            }),
    },
    {
      kind: "stage",
      stage: "deliver",
      reply: reply.done({
        title: "Add the feature",
        summary: "Adds the feature.",
        approach: "One file.",
        keyFunctions: [],
      }),
    },
    {
      kind: "stage",
      stage: "verify",
      reply: (turn) => {
        const visit = turn.meta.visit ?? 1;
        script.verify?.[visit]?.(turn.cwd, turn.prompt);
        return reply.done({
          status: script.again?.(visit) === true ? "again" : "done",
        });
      },
    },
  ];
}

/**
 * The check: one line per run, with the commit it ran on and `OFS_TASK_BASE`. When `move` names
 * a clone, the run pushes that clone's `main` once: another pull request merging while the
 * checks run.
 */
function checkScript(
  dir: string,
  log: string,
  move: string,
  failing: readonly number[],
): string {
  const file = join(dir, "check.mjs");
  write(
    file,
    // The commit is read from the worktree's files, without a git of its own.
    `import { appendFileSync, existsSync, readFileSync, rmSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
const read = (...path) => readFileSync(resolve(...path), "utf8").trim();
const own = resolve(read(".git").slice("gitdir: ".length));
const at = read(own, "HEAD");
const head = at.startsWith("ref: ") ? read(own, read(own, "commondir"), at.slice(5)) : at;
appendFileSync(${JSON.stringify(log)}, JSON.stringify({ head, base: process.env.OFS_TASK_BASE ?? null }) + "\\n");
if (existsSync(${JSON.stringify(move)})) {
  const work = readFileSync(${JSON.stringify(move)}, "utf8");
  rmSync(${JSON.stringify(move)});
  execFileSync("git", ["-C", work, "push", "-q", "origin", "main"]);
}
const run = readFileSync(${JSON.stringify(log)}, "utf8").trim().split("\\n").length;
if (${JSON.stringify(failing)}.includes(run)) {
  console.log("test 7 of the suite is red");
  process.exit(1);
}
`,
  );
  return file;
}

function writeFactory(dir: string, check: string, limits: Limits): void {
  write(join(dir, "factory.yaml"), factoryYaml(check, limits));
  write(
    join(dir, "workers/foreman/worker.md"),
    "---\nworkerRole: foreman\n---\nYou run the factory.\n",
  );
  write(
    join(dir, "workers/implementer/worker.md"),
    "---\ndescription: Implements changes.\n---\nYou implement changes.\n",
  );
  write(
    join(dir, "workers/reviewer/worker.md"),
    "---\ndescription: Reviews changes.\nx-role: reviewer\n---\nYou review changes.\n",
  );
}

type Drivers = ReturnType<typeof fakeDrivers>;

/** A registered factory, its remote and checkout, the fake `gh` and the scripted agent. */
export interface Setup {
  home: string;
  factory: string;
  remote: string;
  checkout: string;
  gh: FakeGh;
  drivers: Drivers;
  /** Another person's pull request merging into `main` of the remote. */
  moveMain: (files: Record<string, string>) => string;
  /** The same, merged while the next delivery check runs; the commit it will be. */
  moveDuringCheck: (files: Record<string, string>) => string;
  /** What the delivery check recorded, one entry per run. */
  checks: () => z.infer<typeof CheckLine>[];
  opts: {
    home: string;
    cwd: string;
    driverFactory: Drivers["factory"];
    env: NodeJS.ProcessEnv;
  };
}

/** What the remote holds before anybody works. */
const SEED = { "README.md": "# demo\n", "shared.txt": "base\n" };

/** Another person's change to `main`, committed in a clone of the remote and not pushed yet. */
function otherChange(
  temp: (prefix: string) => string,
  remote: string,
  files: Record<string, string>,
): string {
  return otherClone(temp("other"), remote, SEED, files);
}

export async function setup(
  temp: (prefix: string) => string,
  script: Script,
): Promise<Setup> {
  const home = temp("home");
  const log = join(temp("checks"), "checks.jsonl");
  writeFileSync(log, "");
  const move = join(temp("move"), "clone.txt");
  const factory = temp("factory");
  const check = checkScript(
    temp("script"),
    log,
    move,
    script.failingChecks ?? [],
  );
  writeFactory(factory, check, script.limits ?? {});
  const { remote, checkout } = makeDeliveryRepos(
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
  const gh = setupGh(temp("gh"), home, [
    ...noPrThen(9, PR_URL),
    createsPr(PR_URL),
    editsPr(PR_URL),
  ]);
  const drivers = fakeDrivers(rules(script));
  return {
    home,
    factory,
    remote,
    checkout,
    gh,
    drivers,
    moveMain: (files) => putOn(remote, otherChange(temp, remote, files)),
    moveDuringCheck: (files) => {
      const work = otherChange(temp, remote, files);
      writeFileSync(move, work);
      return refOf(work);
    },
    checks: () =>
      readFileSync(log, "utf8")
        .split("\n")
        .filter((l) => l.trim() !== "")
        .map((l) => parseJson(CheckLine, l)),
    opts: {
      home,
      cwd: checkout,
      driverFactory: drivers.factory,
      env: gh.env,
    },
  };
}

export function logOf(s: Setup, taskId: string): OfsEvent[] {
  const store = Store.open(
    { name: NAME, root: s.factory },
    { env: { OFS_HOME: s.home } },
  );
  try {
    return readTaskLog(store, taskId);
  } finally {
    store.close();
  }
}

export function syncs(events: readonly OfsEvent[]): DeliverSyncedPayload[] {
  return events.flatMap((e) =>
    e.type === "deliver.synced" ? [e.payload] : [],
  );
}

export function pushed(events: readonly OfsEvent[]): string[] {
  return events.flatMap((e) =>
    e.type === "deliver.pushed" ? [e.payload.commit] : [],
  );
}

/** The commits the delivery checks ran on (`check.ran.checkedCommit`). */
export function checked(events: readonly OfsEvent[]): (string | undefined)[] {
  return events.flatMap((e) =>
    e.type === "check.ran" && e.stage === "deliver"
      ? [e.payload.checkedCommit]
      : [],
  );
}

export function baseOf(events: readonly OfsEvent[]): string {
  const prepared = present(
    events.find((e) => e.type === "workspace.prepared"),
    "workspace.prepared",
  );
  return prepared.type === "workspace.prepared"
    ? (prepared.payload.baseCommit ?? "")
    : "";
}

export async function runTask(s: Setup): Promise<string> {
  const run = await cli(["run", "Add the feature."], s.opts);
  expect(run.code, run.out + run.err).toBe(0);
  return taskIdFrom(run.out);
}

/** The implementer's change on each visit: one file of its own. */
export const FEATURE = (visit: number) => ({
  [`feature${visit}.txt`]: `feature ${visit}\n`,
});

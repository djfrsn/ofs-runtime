/**
 * The setup of the landing tests (docs/delivery.md, "Landing"): a factory shaped like this
 * repository's own — implement, review, deliver (with `sync` and `reuse`), a `ship` gate, and the
 * command stage `land` that runs `factory/land/queue.mjs` — with a local bare repository as the
 * remote, the scripted agent, a fake `gh` that plays the forge, and a clock the test moves.
 *
 * Every `run` of a task opens a runtime of its own and closes it again, so each step of a test
 * is a process that starts in the middle of the landing and reads where it is from the log. That is
 * also why a test can take up a task another call brought to its answered `ship` gate (`shipped`).
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { expect } from "vitest";
import type { OfsEvent } from "../../src/exec/events.js";
import { reply, type FakeRule } from "../../src/exec/fake-agent.js";
import { readTaskLog } from "../../src/exec/log.js";
import { Store } from "../../src/exec/store.js";
import { openRuntime } from "../../src/runtime/runtime.js";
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
  type GhReply,
} from "../helpers/fake-gh.js";
import { putOn } from "../helpers/repo-again.js";
import { QUEUE_SCRIPT } from "../factory/queue-forge.js";
import {
  cli,
  fakeDrivers,
  gateIdFrom,
  personEnv,
  taskIdFrom,
  type CliRun,
} from "./helpers.js";

/** The pull request the fake forge opens; `queue-forge.ts` answers the script's reads for it. */
const PR_URL = "https://github.com/example/demo-app/pull/7";
const NAME = "landing-factory";
export const MINUTE = 60_000;

export interface Landing {
  /** Leave the landing out: `ship` ends the task, as a factory without one does. */
  none?: boolean;
  /** `LAND_COMPLETE` of the stage: what ends the task as completed. */
  complete?: "merged" | "delivered";
  /** `x-ofs.maxVisits` of `land`, with the gate at the limit. */
  maxVisits?: number;
  /** The way back to `deliver` says that the target moved (`x-ofs.targetMoved`). */
  targetMoved?: true;
}

const LAND = (landing: Landing) => `
    land:
      worker: foreman
      prompt: The runtime lands the pull request and asks every minute what became of it.
      outputs: The result of the landing.
      x-ofs:
        maxVisits: ${landing.maxVisits ?? 4}
        atVisitLimit:
          gate: true
          accept: end
        run:
          shell: sh
          command: node "$SCRIPT"
          rerun: true
          env:
            SCRIPT: ${JSON.stringify(QUEUE_SCRIPT)}
            PULL_REQUEST: "{{outputs.deliver.pullRequest}}"
            LAND_COMPLETE: ${landing.complete ?? "merged"}
          exitCodes: { 0: success, 75: retry }
          retry:
            intervalSeconds: 60
            timeoutSeconds: 14400
      to:
        - stage: deliver
          when: The pull request conflicts with main.
          x-ofs:
            when: { output: result, equals: behind }${landing.targetMoved ? "\n            targetMoved: true" : ""}
        - stage: ship
          when: The landing failed.
          x-ofs:
            when: { output: result, equals: failed }
        - stage: end
          when: The pull request has merged.
          x-ofs:
            when: { output: result, in: [merged, delivered] }
`;

function factoryYaml(landing: Landing): string {
  const landed = landing.none !== true;
  return `schemaVersion: "0.2.0"
name: ${NAME}
codeForges:
  - github
repositories:
  - owner: example
    name: demo-app
workerDefaults:
  model: test-model
blueprint:
  worker: foreman
  start:
    to: implement
  stages:
    implement:
      worker: implementer
      prompt: Make the change.
      outputs: A summary of the change.
      to: review
    review:
      worker: reviewer
      prompt: Review the change.
      x-ofs:
        review: true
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
        checks:
          - name: check
            run: exit 0
        deliver:
          rework: implement
          sync: true
          reuse: true
          base: main
      to:${
        landed
          ? `
        - stage: land
          when: The landing sent the task here to take in main.
          x-ofs:
            when: { output: result, of: land, equals: behind }`
          : ""
      }
        - stage: ship
          when: Any other delivery.
    ship:
      worker: foreman
      prompt: Write a note for the person who decides.
      outputs: A note.
      gates:
        ship:
          prompt: Merge this change?
          outputs: "'ship' or 'rework'"
          x-ofs:
            answers: [ship, rework]
      to:
        - stage: implement
          when: The gate was answered 'rework'.
          x-ofs:
            when: { gate: ship, equals: rework }
        - stage: ${landed ? "land" : "end"}
          when: The gate was answered 'ship'.
          x-ofs:
            when: { gate: ship, equals: ship }
${landed ? LAND(landing) : ""}`;
}

function write(file: string, text: string): void {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
}

/** What the implementer does on a visit, in the task's worktree, beside writing its files. */
type Hook = (cwd: string, prompt: string) => void;

export interface Script {
  /** The files the implementer writes on each visit. */
  files: (visit: number) => Record<string, string>;
  implement?: Record<number, Hook>;
}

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
      reply: reply.done({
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
      stage: "ship",
      reply: reply.done({ note: "the pull request is ready" }),
    },
  ];
}

export interface Setup {
  /** Where this is now, for a `takeUp` with a script of its own. */
  now: () => Begun;
  home: string;
  remote: string;
  gh: FakeGh;
  clock: { now: number };
  /** Starts the task and runs it to its first stop; the task's id. */
  start: () => Promise<string>;
  /** One process: runs the task until it stops (a gate, a wait, an end), then closes. */
  run: (
    taskId: string,
  ) => Promise<{ status: string; failureReason?: string | undefined }>;
  /** A person answers the one open gate; the task is not run. */
  answer: (choice: string) => Promise<void>;
  /** The forge's answers to the landing's calls from now on, after the delivery's own. */
  forge: (replies: readonly GhReply[]) => void;
  /** Another person's pull request merging into `main` of the remote. */
  moveMain: (files: Record<string, string>) => string;
  events: (taskId: string) => OfsEvent[];
  /** The stages the agents were asked for a turn of, in order. */
  turns: () => string[];
  /** A person's `ofs retry`, then one process as `run` is. */
  retry: Setup["run"];
  /** `ofs show <task> --json`: the task's record, which the control room's API serves too. */
  record: (taskId: string) => Promise<string>;
  /** `ofs show <task>` and `ofs tasks`, as a person reads them. */
  show: (taskId: string) => Promise<string>;
  tasks: () => Promise<string>;
}

/** What the remote holds before anybody works. */
const SEED = { "README.md": "# demo\n", "shared.txt": "base\n" };

/** The folders of one factory, and what was done in them so far. */
export interface Begun {
  home: string;
  factory: string;
  remote: string;
  checkout: string;
  gh: FakeGh;
  /** The commands that set it up: a test expects of each that it succeeded. */
  commands: CliRun[];
  /** The stages the agents were asked for a turn of before a test took it up. */
  turns: string[];
}

/** The forge's answers to the delivery's calls. */
const DELIVERY = [...noPrThen(7, PR_URL), createsPr(PR_URL), editsPr(PR_URL)];

/** A registered factory with this landing, its remote and checkout, and the fake `gh`. */
async function begin(
  temp: (prefix: string) => string,
  landing: Landing,
): Promise<Begun> {
  const home = temp("home");
  const factory = temp("factory");
  write(join(factory, "factory.yaml"), factoryYaml(landing));
  write(
    join(factory, "workers/foreman/worker.md"),
    "---\nworkerRole: foreman\n---\nYou run the factory.\n",
  );
  write(
    join(factory, "workers/implementer/worker.md"),
    "---\ndescription: Implements changes.\n---\nYou implement changes.\n",
  );
  write(
    join(factory, "workers/reviewer/worker.md"),
    "---\ndescription: Reviews changes.\nx-role: reviewer\n---\nYou review changes.\n",
  );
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
  const gh = setupGh(temp("gh"), home, DELIVERY);
  const commands = [registered];
  return { home, factory, remote, checkout, gh, commands, turns: [] };
}

/**
 * What a test does with a factory that was set up, played by `script`: right after `begin`, or
 * from where another `Setup` was when it was asked for `now`.
 */
export function takeUp(
  temp: (prefix: string) => string,
  begun: Begun,
  script: Script,
): Setup {
  const { home, factory, remote, checkout, gh } = begun;
  for (const done of begun.commands)
    expect(done.code, done.out + done.err).toBe(0);
  const ran = [...begun.commands];
  const drivers = fakeDrivers(rules(script));
  const clock = { now: Date.parse("2026-12-23T12:00:00Z") };
  const options = {
    env: personEnv({ ...gh.env, OFS_HOME: home }),
    driverFactory: drivers.factory,
    now: () => clock.now,
    cwd: checkout,
    pollMs: 2,
  };
  const opts = {
    home,
    cwd: checkout,
    driverFactory: drivers.factory,
    env: gh.env,
    runtime: { now: () => clock.now, pollMs: 2 },
  };
  const within = async <T>(
    work: (
      used: Awaited<ReturnType<ReturnType<typeof openRuntime>["use"]>>,
    ) => Promise<T>,
  ): Promise<T> => {
    const runtime = openRuntime(options);
    try {
      const used = await runtime.use(runtime.factory(NAME));
      try {
        return await work(used);
      } finally {
        await used.done();
      }
    } finally {
      await runtime.close();
    }
  };
  const run: Setup["run"] = (taskId) =>
    within(async (used) => {
      const result = await used.build.executor.run(taskId);
      return { status: result.status, failureReason: result.failureReason };
    });
  const turns = () => [
    ...begun.turns,
    ...drivers.calls().map((c) => c.meta.stage ?? ""),
  ];
  return {
    now: () => ({ ...begun, commands: [...ran], turns: turns() }),
    home,
    remote,
    gh,
    clock,
    run,
    start: async () => {
      const queued = await cli(["run", "Add the feature.", "--detach"], opts);
      expect(queued.code, queued.out + queued.err).toBe(0);
      ran.push(queued);
      const taskId = taskIdFrom(queued.out);
      await run(taskId);
      return taskId;
    },
    answer: async (choice) => {
      const gates = await cli(["gates"], opts);
      const answered = await cli(
        ["answer", gateIdFrom(gates.out), choice, "--no-run"],
        opts,
      );
      expect(answered.code, answered.out + answered.err).toBe(0);
      ran.push(answered);
    },
    forge: (replies) => gh.script([...DELIVERY.slice(1), ...replies]),
    moveMain: (files) =>
      putOn(remote, otherClone(temp("other"), remote, SEED, files)),
    events: (taskId) => {
      const store = Store.open(
        { name: NAME, root: factory },
        { env: { OFS_HOME: home } },
      );
      try {
        return readTaskLog(store, taskId);
      } finally {
        store.close();
      }
    },
    turns,
    retry: async (taskId) => {
      const retried = await cli(["retry", taskId, "--no-run"], opts);
      expect(retried.code, retried.out + retried.err).toBe(0);
      return run(taskId);
    },
    record: async (taskId) => (await cli(["show", taskId, "--json"], opts)).out,
    show: async (taskId) => (await cli(["show", taskId], opts)).out,
    tasks: async () => (await cli(["tasks"], opts)).out,
  };
}

/** A registered factory with this landing, played by `script`. */
export async function setup(
  temp: (prefix: string) => string,
  script: Script,
  landing: Landing = {},
): Promise<Setup> {
  return takeUp(temp, await begin(temp, landing), script);
}

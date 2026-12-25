/**
 * Where the hold "the files of the factory changed" ends (docs/execution.md, "When only closing
 * work is left"): a task whose last deciding stage is behind it goes on under the files it
 * started with, and a task with anything ahead that is still to be decided is held.
 *
 * Every `ofs` call opens its own runtime, so each builds the factory from its files again.
 */
import {
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { SimulatedCrash } from "../../src/exec/errors.js";
import type { OfsEvent } from "../../src/exec/events.js";
import { factoryState } from "../../src/exec/factory-digest.js";
import { reply, type FakeRule } from "../../src/exec/fake-agent.js";
import { taskWorkspacePath } from "../../src/exec/home.js";
import { Store } from "../../src/exec/store.js";
import type { RegisteredFactory } from "../../src/registry/config.js";
import { registerFactory } from "../../src/registry/registry.js";
import { openRuntime } from "../../src/runtime/runtime.js";
import {
  cli,
  fakeDrivers,
  gateIdFrom,
  personEnv,
  present,
  taskIdFrom,
  useTemp,
  type CliRun,
  saysOf,
} from "./helpers.js";

const temp = useTemp();

/** The stages of a factory whose last one, `ship`, has the gate a person answers. */
const SHIP_GATE = `        ship:
          prompt: Ship it?
          outputs: ship or rework
          x-ofs: { answers: [ship, rework] }
`;
const TO_END = "      to: end\n";
/** The edges after a person's answer, followed in code. */
const BY_ANSWER = `      to:
        - stage: work
          when: The gate was answered 'rework'.
          x-ofs: { when: { gate: ship, equals: rework } }
        - stage: end
          when: The gate was answered 'ship'.
`;

const ship = (edges: string, gates = SHIP_GATE, extra = ""): string =>
  `    ship:
      worker: foreman
      prompt: Say what changed.
      outputs: A note.
${extra}      gates:
${gates}${edges}`;

const WORK = `    work:
      worker: foreman
      prompt: Do the work.
      outputs: A summary.
      to: ship
`;

/** A factory whose one `finally` step writes which version of the files it came from. */
const yaml = (stages: string): string => `schemaVersion: "0.2.0"
name: closing-factory
repositories: []
workerDefaults:
  model: test-model
blueprint:
  worker: foreman
  x-ofs:
    finally:
      - name: tidy
        shell: sh
        command: printf 'old\\n' >> tidied
  start:
    to: work
  stages:
${stages}`;

const done = (stage: string): FakeRule => ({
  kind: "stage",
  stage,
  reply: reply.done({ summary: `${stage} is done` }),
});
const RULES: FakeRule[] = [
  ...["work", "ship", "inner", "after"].map(done),
  { kind: "edge", reply: reply.edge(1, "the only sensible one") },
];

interface Home {
  env: NodeJS.ProcessEnv;
  entry: RegisteredFactory;
  run: (...args: string[]) => Promise<CliRun>;
  /** Changes the factory's files: the `finally` step and a prompt. */
  edit: () => void;
  read: <T>(look: (store: Store) => T) => T;
}

async function withFactory(stages: string): Promise<Home> {
  const home = temp("closing-home");
  const dir = temp("closing");
  mkdirSync(join(dir, "workers/foreman"), { recursive: true });
  mkdirSync(join(dir, "workers/builder"), { recursive: true });
  writeFileSync(
    join(dir, "workers/builder/worker.md"),
    "---\ndescription: Builds.\n---\nYou build.\n",
  );
  writeFileSync(
    join(dir, "workers/foreman/worker.md"),
    "---\nworkerRole: foreman\n---\nYou run the factory.\n",
  );
  const file = join(dir, "factory.yaml");
  writeFileSync(file, yaml(stages));
  const env = personEnv({ OFS_HOME: home });
  const { factory: entry } = await registerFactory(dir, { env });
  return {
    env,
    entry,
    run: (...args) =>
      cli(args, {
        home,
        cwd: home,
        driverFactory: fakeDrivers(RULES).factory,
      }),
    edit: () =>
      writeFileSync(
        file,
        readFileSync(file, "utf8")
          .replace("printf 'old", "printf 'new")
          .replace("Do the work.", "Do the work well."),
      ),
    read: (look) => {
      const store = Store.open({ name: entry.name, root: entry.path }, { env });
      try {
        return look(store);
      } finally {
        store.close();
      }
    },
  };
}

interface AtGate extends Home {
  taskId: string;
  gateId: string;
}

/** A task that waits at the first gate of the factory with these stages. */
async function atGate(stages: string): Promise<AtGate> {
  const home = await withFactory(stages);
  const started = await home.run(
    "run",
    "change it",
    "--factory",
    home.entry.name,
  );
  expect(started.code, started.out + started.err).toBe(0);
  return {
    ...home,
    taskId: taskIdFrom(started.out),
    gateId: gateIdFrom(started.out),
  };
}

const eventsOf = (h: Home, taskId: string): OfsEvent[] =>
  h.read((store) => store.events(taskId));
const types = (h: Home, taskId: string): string[] =>
  eventsOf(h, taskId).map((e) => e.type);
/** What the `finally` step wrote: once per run of it, and from which version of the files. */
const tidied = (h: Home, taskId: string): string =>
  h.read((store) =>
    readFileSync(
      join(taskWorkspacePath(store.paths, taskId), "tidied"),
      "utf8",
    ),
  );

/** The task was held as ever: the change is logged, nothing went on, and a person is asked. */
function expectHeld(h: Home, taskId: string, run: CliRun): void {
  expect(run.code, run.out + run.err).toBe(1);
  expect(run.err).toContain("it does not continue until a person accepts");
  const seen = types(h, taskId);
  expect(seen).toContain("factory.changed");
  expect(seen).not.toContain("factory.continued");
  expect(seen).not.toContain("task.completed");
}

describe("a changed factory, when only closing work is left", () => {
  it.each([
    ["the one edge after the gate goes to the end", TO_END],
    ["the answer decides the edge, in code", BY_ANSWER],
  ])("does not hold the task when %s", async (_name, edges) => {
    const h = await atGate(WORK + ship(edges));
    const own = h.read((store) => factoryState(store, h.taskId).digest);
    h.edit();

    const answered = await h.run("answer", h.gateId, "ship");
    expect(answered.code, answered.err).toBe(0);
    expect(answered.out).toMatch(saysOf(h.taskId, "completed"));

    const events = eventsOf(h, h.taskId);
    expect(events.filter((e) => e.type === "factory.changed")).toEqual([]);
    const went = events.filter((e) => e.type === "factory.continued");
    expect(went).toHaveLength(1);
    const { from, to, reason } = present(went[0], "the event").payload;
    expect(from).toBe(own);
    expect(to).toMatch(/^[0-9a-f]{64}$/);
    expect(to).not.toBe(own);
    expect(reason).toContain(
      "the task went on under the files it started with",
    );
    // The step of the files it started with, not of the changed ones.
    expect(tidied(h, h.taskId)).toBe("old\n");
    const log = await h.run("log", h.taskId);
    expect(log.out).toContain("only closing work was left");
    const verified = await h.run("verify", h.taskId);
    expect(verified.code, verified.out).toBe(0);
  });

  it("does not hold a task at the end of a nested scope", async () => {
    const h = await atGate(
      `    work:
      worker: builder
      start:
        to: inner
      stages:
        inner:
          worker: builder
          prompt: Do the work.
          outputs: A note.
          gates:
            ship:
              prompt: Ship it?
              outputs: ship or rework
              x-ofs: { answers: [ship, rework] }
          to: end
      to: end
`,
    );
    h.edit();
    const answered = await h.run("answer", h.gateId, "ship");
    expect(answered.code, answered.err).toBe(0);
    expect(types(h, h.taskId)).toContain("factory.continued");
    expect(tidied(h, h.taskId)).toBe("old\n");
  });

  it.each([
    ["accept", "completed", "factory.continued"],
    ["stop", "failed", "factory.continued"],
    ["again", "waiting_gate", "factory.changed"],
  ])(
    "follows the answer %s at a visit limit",
    async (answer, status, event) => {
      const limit =
        "{ maxVisits: 1, atVisitLimit: { gate: true, accept: end } }";
      const work = WORK.replace(
        "      to: ship",
        `      x-ofs: ${limit}\n      to: ship`,
      );
      const h = await atGate(work + ship(BY_ANSWER));
      // The rework would enter `work` a second time: the runtime's own gate opens instead.
      const limited = await h.run("answer", h.gateId, "rework");
      expect(limited.code, limited.err).toBe(0);
      h.edit();
      await h.run("answer", gateIdFrom(limited.out), answer);
      expect(h.read((store) => store.getTask(h.taskId)?.status)).toBe(status);
      const seen = types(h, h.taskId).filter((t) => t.startsWith("factory."));
      expect(seen).toEqual([event]);
      if (event === "factory.continued")
        expect(tidied(h, h.taskId)).toBe("old\n");
    },
  );

  it("runs the closing work once when a process dies in the middle of it", async () => {
    const h = await atGate(WORK + ship(TO_END));
    h.edit();
    await h.run("answer", h.gateId, "ship", "--no-run");

    // One process dies right after the gate was left, the next right after the task's end.
    for (const last of ["gate.resumed", "task.completed"]) {
      const rt = openRuntime({
        env: h.env,
        driverFactory: fakeDrivers(RULES).factory,
      });
      try {
        const prepared = await rt.prepare(h.entry);
        prepared.onStep(({ step }) => {
          if (step === last) throw new SimulatedCrash();
        });
        await expect(prepared.executor.run(h.taskId)).rejects.toThrow(
          SimulatedCrash,
        );
        // A dead process holds its lease until it runs out; this one gives it back at once.
        const lease = present(prepared.store.leaseOwner(h.taskId), "its lease");
        prepared.store.releaseLease(h.taskId, lease.owner);
      } finally {
        await rt.close();
      }
    }
    expect(types(h, h.taskId)).not.toContain("finally.started");

    for (let i = 0; i < 2; i += 1)
      expect((await h.run("start", "--drain")).code).toBe(0);
    expect(tidied(h, h.taskId)).toBe("old\n");
    const seen = types(h, h.taskId);
    for (const once of ["factory.continued", "gate.resumed", "task.completed"])
      expect(seen.filter((t) => t === once)).toEqual([once]);
  });

  it("holds the task when the runtime has no copy of the files it started with", async () => {
    const h = await atGate(WORK + ship(TO_END));
    h.read((store) => {
      const { digest } = factoryState(store, h.taskId);
      expect(readdirSync(store.blobDir)).toContain(digest);
      rmSync(join(store.blobDir, present(digest, "the digest")));
    });
    h.edit();
    expectHeld(h, h.taskId, await h.run("answer", h.gateId, "ship"));
  });
});

const AFTER = (extra: string): string => `    after:
      worker: foreman
      prompt: Finish.
      outputs: A note.
${extra}      to: end
`;
const SECOND_GATE = `        second:
          prompt: And this?
          outputs: yes or no
          x-ofs: { answers: ["yes", "no"] }
`;

describe("a changed factory, when something is still to be decided", () => {
  it.each([
    ["a stage", ship("      to: after\n") + AFTER(""), "ship"],
    [
      "a stage with a check",
      ship("      to: after\n") +
        AFTER("      x-ofs: { checks: [{ name: ready, run: 'exit 0' }] }\n"),
      "ship",
    ],
    [
      "a command stage",
      ship("      to: after\n") +
        AFTER("      x-ofs: { run: { shell: sh, command: 'exit 0' } }\n"),
      "ship",
    ],
    ["another gate", ship(TO_END, SHIP_GATE + SECOND_GATE), "ship"],
    ["the rework a person asked for", ship(BY_ANSWER), "rework"],
    [
      "an edge a worker has to choose",
      `${ship(`      to:
        - stage: end
          when: All is well.
        - stage: after
          when: Something is left.
`)}${AFTER("")}`,
      "ship",
    ],
  ])("holds the task with %s ahead", async (_name, stages, answer) => {
    const h = await atGate(WORK + stages);
    h.edit();
    expectHeld(h, h.taskId, await h.run("answer", h.gateId, answer));
  });

  it("holds a task whose stage has its check still to run", async () => {
    const h = await withFactory(
      `    work:
      worker: foreman
      prompt: Do the work.
      outputs: A summary.
      x-ofs: { checks: [{ name: ready, run: 'exit 0' }] }
      to: end
`,
    );
    const rt = openRuntime({
      env: h.env,
      driverFactory: fakeDrivers(RULES).factory,
    });
    let taskId: string;
    try {
      const prepared = await rt.prepare(h.entry);
      taskId = prepared.executor.createTask("change it").id;
      const stop = new AbortController();
      prepared.onStep(() => {
        const at = prepared.store.getPosition(taskId).phase.kind;
        if (at === "checks") stop.abort();
      });
      await prepared.executor.run(taskId, { stop: stop.signal });
      expect(prepared.store.getPosition(taskId).phase.kind).toBe("checks");
    } finally {
      await rt.close();
    }
    h.edit();
    expectHeld(h, taskId, await h.run("resume", taskId));
  });
});

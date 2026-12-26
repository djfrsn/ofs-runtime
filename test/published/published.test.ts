/**
 * The published events of real tasks (docs/published-events.md): one that is delivered twice to
 * the same pull request with its gate answered by a delegate, read whole, in pieces, from another
 * process and by the command; and every task of the control room's fixture home. The agent and
 * `gh` are scripted, and nothing reaches the network.
 */
import { spawnSync } from "node:child_process";
import { cpSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";
import { reply, type FakeRule } from "../../src/exec/fake-agent.js";
import {
  PUBLISHED_TYPES,
  publishedEventSchema,
} from "../../src/published/events.js";
import { CursorError, readPublished } from "../../src/published/read.js";
import {
  readConfig,
  updateConfig,
  type RegisteredFactory,
} from "../../src/registry/config.js";
import { useBuiltCli } from "../helpers/built-cli.js";
import {
  makeDeliveryRepos,
  setupGh,
  writeDeliverFactory,
} from "../helpers/delivery.js";
import { createsPr, editsPr, noPrThen } from "../helpers/fake-gh.js";
import {
  cli,
  fakeDrivers,
  gateIdFrom,
  parseJson,
  present,
  taskIdFrom,
  useTemp,
  type CliRun,
} from "../runtime/helpers.js";
import { FIXTURE_HOOK_MS, makeFixture } from "../ui/helpers.js";

const temp = useTemp("file");
const { entry } = useBuiltCli("bundle", 180_000);
const FACTORY = "published-events";
const PR_URL = "https://github.com/example/demo-app/pull/11";

/** What must never be published, put where a request, a prompt and a model's words are. */
const PRIVATE = "PRIVATE-WORDS";

const RULES: FakeRule[] = [
  {
    kind: "stage",
    stage: "implement",
    reply: reply.done(
      { summary: `${PRIVATE} of the model` },
      { files: { "greet.js": "export const greet = () => 'hi';\n" } },
    ),
  },
  {
    kind: "stage",
    stage: "deliver",
    reply: reply.done({
      title: "Add the greeting",
      summary: `${PRIVATE} of the model`,
      approach: "Start at greet.js.",
      keyFunctions: [
        { path: "greet.js", name: "greet", why: "the greeting itself" },
      ],
    }),
  },
  {
    kind: "stage",
    stage: "verify",
    visit: 1,
    reply: reply.done({ status: "again" }),
  },
  { kind: "stage", stage: "verify", reply: reply.done({ status: "done" }) },
];

/** The delivering factory with a gate on `verify`, so it opens after each of the two deliveries. */
function writeGatedFactory(): string {
  const dir = writeDeliverFactory(join(temp("factory"), FACTORY), {
    name: FACTORY,
  });
  const file = join(dir, "factory.yaml");
  const text = readFileSync(file, "utf8");
  const verify = "    verify:\n      worker: foreman\n";
  writeFileSync(
    file,
    text.replace(
      verify,
      `${verify}      gates:
        accept:
          prompt: ${PRIVATE} of the prompt
          outputs: approve or reject
          x-ofs:
            answers: [approve, reject]
`,
    ),
  );
  return dir;
}

/** A command the setup ran, and what came of it. */
interface Step {
  command: string;
  ran: CliRun;
}

/** What a test reads of a home: its published events, the command, and how it was made. */
interface Home {
  home: string;
  env: { OFS_HOME: string };
  factory: RegisteredFactory;
  taskId: string;
  db: string;
  /** Every command that made the home as it is, in order. */
  steps: readonly Step[];
  run: (...args: string[]) => Promise<CliRun>;
  read: (options?: {
    after?: string;
    types?: string[];
    limit?: number;
  }) => ReturnType<typeof readPublished>;
}

/**
 * The story of one task, told once for the tests that read it: a home with the factory registered
 * and one task that is delivered, waits at the gate, is approved by a delegate, is delivered
 * again, is approved again and ends. `waiting` is a copy of the home as it was at the first gate;
 * `before` and `nothing` were read there, from the home that then went on.
 */
async function tellStory() {
  const home = temp("home");
  const dir = writeGatedFactory();
  const { checkout } = makeDeliveryRepos(temp("remote"), temp("checkout"), {
    "README.md": "# demo app\n",
  });
  const steps: Step[] = [];
  const step = async (command: string, ran: Promise<CliRun>) => {
    steps.push({ command, ran: await ran });
    return await ran;
  };
  await step(
    "register",
    cli(["register", dir, "--checkout", `example/demo-app=${checkout}`], {
      home,
    }),
  );
  const gh = setupGh(temp("gh"), home, [
    ...noPrThen(11, PR_URL),
    createsPr(PR_URL),
    editsPr(PR_URL),
  ]);
  updateConfig({ OFS_HOME: home }, (config) => {
    config.delegates = {
      "foreman-bot": { gates: [{ factory: FACTORY, gate: "accept" }] },
    };
  });
  const { factory: driverFactory } = fakeDrivers(RULES);
  const runIn =
    (at: string) =>
    (...args: string[]) =>
      cli(args, { home: at, cwd: checkout, driverFactory, env: gh.env });
  const run = runIn(home);
  const started = await step(
    "run",
    run(
      "run",
      `${PRIVATE} of the request`,
      "--ticket=ABC-1",
      "--name=Greeting",
    ),
  );
  const approve = (from: CliRun) =>
    step(
      "answer",
      run(
        "answer",
        gateIdFrom(from.out),
        "approve",
        "--as=foreman-bot",
        `--text=${PRIVATE} of the answer`,
      ),
    );
  const factory = present(readConfig({ OFS_HOME: home }).factories[0], "one");
  const opened = (at: string): Home => {
    const env = { OFS_HOME: at };
    return {
      home: at,
      env,
      factory,
      taskId: taskIdFrom(started.out),
      db: join(at, "factories", factory.id, "state.db"),
      steps: [...steps],
      run: runIn(at),
      read: (options = {}) =>
        readPublished(factory, { limit: 100, env, ...options }),
    };
  };

  const copy = temp("home");
  cpSync(home, copy, { recursive: true });
  const waiting = opened(copy);
  const before = opened(home).read();
  const cursor = present(before.at(-1), "the last entry").cursor;
  const nothing = opened(home).read({ after: cursor });
  // Gone on to its end: the second delivery, the second answer, completed.
  await approve(await approve(started));
  return { ended: opened(home), waiting, before, cursor, nothing };
}

let story: Awaited<ReturnType<typeof tellStory>>;

/** Holds that the factory has its gate and that each command which made the home succeeded. */
function madeWell({ factory, steps }: Home): void {
  const yaml = readFileSync(join(factory.path, "factory.yaml"), "utf8");
  expect(yaml).toContain("        accept:\n");
  for (const { command, ran } of steps)
    expect(ran.code, `${command}: ${ran.out}${ran.err}`).toBe(0);
}

/** The home whose task went on to its end. */
function endedHome(): Home {
  const { ended } = story;
  madeWell(ended);
  expect(ended.steps.at(-1)?.ran.out).toContain("completed");
  return ended;
}

/** The home whose task waits at the gate after its first delivery. */
function waitingHome(): Home {
  madeWell(story.waiting);
  return story.waiting;
}

const EVERY = ["factory", "id", "task", "time", "type", "version"];
const KEYS = {
  "task.created": [...EVERY, "started"],
  "task.delivered": [
    ...EVERY,
    "delivery",
    "headCommit",
    "pullRequest",
    "repository",
    "targetBranch",
  ],
  "task.ended": [...EVERY, "outcome", "resolved"],
  "gate.answered": [...EVERY, "answeredBy", "choice", "gate", "stage"],
  "gate.opened": [...EVERY, "gate", "stage"],
  "task.paused": [...EVERY, "how"],
  "task.resumed": EVERY,
};

const Line = z.strictObject({ cursor: z.string(), event: z.unknown() });
const linesOf = (out: string) =>
  out
    .trim()
    .split("\n")
    .map((text) => parseJson(Line, text));

describe("one task, created, delivered twice, its gate answered by a delegate, ended", () => {
  beforeAll(async () => {
    story = await tellStory();
  });

  it("is published in log order, in this form, with nothing private", () => {
    const home = endedHome();
    const events = home.read().map((e) => e.event);

    for (const event of events) {
      expect(publishedEventSchema.parse(event)).toEqual(event);
      expect(Object.keys(event).toSorted()).toEqual(
        KEYS[event.type].toSorted(),
      );
    }
    const text = JSON.stringify(events);
    for (const hidden of [PRIVATE, home.home, home.factory.path, "ofs-m5-"])
      expect(text).not.toContain(hidden);

    // Ids, the commit and the times differ between runs; which of them are equal does not.
    const names = new Map<string, string>();
    const stable = text
      .replaceAll(home.taskId, "<task>")
      .replaceAll(home.factory.id, "<factory>")
      .replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, "<time>")
      .replace(/\b[0-9a-f]{40}\b/g, "<commit>")
      .replace(/\be-[a-z0-9]{10}\b/g, (id) => {
        const name = names.get(id) ?? `<event ${names.size + 1}>`;
        names.set(id, name);
        return name;
      });
    expect(JSON.parse(stable)).toMatchSnapshot();
  });

  it("goes on from a cursor, with events appended since and in another process", () => {
    const home = endedHome();
    // Both read while the task waited at its first gate, before the rest of its events were.
    const { before, cursor, nothing } = story;
    expect(before.map((e) => e.event.type)).toEqual([
      "task.created",
      "task.delivered",
    ]);
    expect(nothing).toEqual([]);

    const all = home.read();
    const since = home.read({ after: cursor });
    expect(since.map((e) => e.event.type)).toEqual([
      "gate.answered",
      "task.delivered",
      "gate.answered",
      "task.ended",
    ]);
    // What was read before did not change, and nothing is missing or there twice.
    expect([...before, ...since]).toEqual(all);

    // One at a time, each read from the cursor of the one before.
    const single: typeof all = [];
    for (;;) {
      const after = single.at(-1)?.cursor;
      const next = home.read(
        after === undefined ? { limit: 1 } : { limit: 1, after },
      );
      if (next.length === 0) break;
      expect(next).toHaveLength(1);
      single.push(...next);
    }
    expect(single).toEqual(all);

    // A process of its own, inside an agent session, that writes nothing to the store.
    const bytes = readFileSync(home.db);
    const other = spawnSync(
      process.execPath,
      [
        entry(),
        "events",
        "published",
        `--factory=${FACTORY}`,
        `--after=${cursor}`,
        "--json",
      ],
      {
        encoding: "utf8",
        env: { ...process.env, ...home.env, OFS_AGENT_SESSION: "1" },
      },
    );
    expect(other.status, other.stderr).toBe(0);
    expect(other.stderr).toBe("");
    expect(linesOf(other.stdout)).toEqual(since);
    expect(readFileSync(home.db).equals(bytes)).toBe(true);
  });

  it("is filtered by type, with the same events and cursors", () => {
    const home = endedHome();
    const types = ["task.delivered", "task.ended"];
    expect(home.read({ types })).toEqual(
      home.read().filter((e) => types.includes(e.event.type)),
    );
    // An experimental type is for a reader who names it.
    expect(home.read().map((e) => e.event.type)).not.toContain("gate.opened");
    const gates = home.read({ types: ["gate.opened", "gate.answered"] });
    expect(gates.map((e) => [e.event.type, e.event.version])).toEqual([
      ["gate.opened", 0],
      ["gate.answered", 1],
      ["gate.opened", 0],
      ["gate.answered", 1],
    ]);
    expect(home.read({ types: ["plugin.unknown"] })).toEqual([]);
    expect(home.read({ types: [] })).toEqual([]);
  });

  it("is printed by the command, which refuses what it cannot take", async () => {
    const home = waitingHome();
    const published = (...args: string[]) =>
      home.run("events", "published", "--factory", FACTORY, ...args);
    const all = home.read();

    const text = await published();
    expect(text.code, text.err).toBe(0);
    const lines = text.out.trim().split("\n");
    expect(lines).toHaveLength(2);
    expect(lines[0]).toContain(`task ${home.taskId} "Greeting" (ticket ABC-1)`);
    expect(lines[1]).toContain(`${PR_URL} revision 1`);

    const first = await published("--json", "--limit", "1");
    expect(linesOf(first.out)).toEqual(all.slice(0, 1));
    expect(first.err).toBe(
      `stopped at the limit of 1; go on with: --after ${all[0]?.cursor}\n`,
    );
    const typed = await published(
      "--json",
      "--type=task.delivered",
      "--type=task.ended",
    );
    expect(linesOf(typed.out)).toEqual(all.slice(1));

    const usage = async (args: string[], message: string) => {
      const refused = await published(...args);
      expect(refused).toMatchObject({ code: 2, out: "" });
      expect(refused.err).toContain(message);
    };
    await usage(["--type", "turn.completed"], "is not a published type");
    await usage(["--limit", "0"], "--limit takes a whole number");
    await usage(["--after", "nonsense"], "is not a cursor of this factory");
  });
});

describe("the fixture home", () => {
  it(
    "publishes a valid event for each one of its log that has a published type",
    async () => {
      const fixture = await makeFixture();
      try {
        const { env, manifest } = fixture;
        const factories = readConfig(env).factories;
        const read = factories.map((factory) =>
          // Every type, the experimental ones too: a read that names none gets the stable ones.
          readPublished(factory, {
            limit: 10_000,
            env,
            types: PUBLISHED_TYPES,
          }),
        );
        const events = read.flat().map((e) => e.event);
        for (const event of events)
          expect(publishedEventSchema.parse(event)).toEqual(event);
        // It delivers nothing; the task above does. Nobody paused a task of it (`project.test.ts`).
        const absent = ["task.delivered", "task.paused", "task.resumed"];
        expect(new Set(events.map((e) => e.type))).toEqual(
          new Set(PUBLISHED_TYPES.filter((type) => !absent.includes(type))),
        );
        expect(
          new Set(
            events.flatMap((e) => (e.type === "task.ended" ? [e.outcome] : [])),
          ),
        ).toEqual(new Set(["completed", "failed", "cancelled"]));
        const text = JSON.stringify(events);
        expect(text).not.toContain(fixture.dir);
        // Its log holds an event of a type no version of the runtime knows.
        expect(text).not.toContain(manifest.injected.unknownType);

        // A factory that never ran has no events, and no cursor of another one is taken for its own.
        const places = factories.map((factory, i) => ({
          factory,
          entries: present(read[i], "the factory's events"),
        }));
        const ran = present(
          places.find((p) => p.entries.length > 0),
          "a factory that ran",
        );
        const after = present(ran.entries[0], "an entry").cursor;
        expect(places.some((p) => p.entries.length === 0)).toBe(true);
        for (const { factory } of places.filter((p) => p !== ran))
          expect(() =>
            readPublished(factory, { limit: 1, after, env }),
          ).toThrow(CursorError);
      } finally {
        fixture.cleanup();
      }
    },
    FIXTURE_HOOK_MS,
  );
});

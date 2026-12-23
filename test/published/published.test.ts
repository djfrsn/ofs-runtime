/**
 * The published events of real tasks (docs/published-events.md): one that is delivered twice to
 * the same pull request with its gate answered by a delegate, read whole, in pieces, from another
 * process and by the command; and every task of the control room's fixture home. The agent and
 * `gh` are scripted, and nothing reaches the network.
 */
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { reply, type FakeRule } from "../../src/exec/fake-agent.js";
import {
  PUBLISHED_TYPES,
  publishedEventSchema,
} from "../../src/published/events.js";
import { CursorError, readPublished } from "../../src/published/read.js";
import { readConfig, updateConfig } from "../../src/registry/config.js";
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
} from "../runtime/helpers.js";
import { FIXTURE_HOOK_MS, makeFixture } from "../ui/helpers.js";

const temp = useTemp();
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
  expect(text).toContain(verify);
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

/** A home with the factory registered and one task waiting at the gate after its first delivery. */
async function atFirstGate() {
  const home = temp("home");
  const dir = writeGatedFactory();
  const { checkout } = makeDeliveryRepos(temp("remote"), temp("checkout"), {
    "README.md": "# demo app\n",
  });
  const registered = await cli(
    ["register", dir, "--checkout", `example/demo-app=${checkout}`],
    { home },
  );
  expect(registered.code, registered.out + registered.err).toBe(0);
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
  const env = { OFS_HOME: home };
  const factory = present(readConfig(env).factories[0], "the factory");
  const { factory: driverFactory } = fakeDrivers(RULES);
  const run = (...args: string[]) =>
    cli(args, { home, cwd: checkout, driverFactory, env: gh.env });
  const started = await run(
    "run",
    `${PRIVATE} of the request`,
    "--ticket=ABC-1",
    "--name=Greeting",
  );
  expect(started.code, started.err).toBe(0);
  const approve = async (from: { out: string }) => {
    const answered = await run(
      "answer",
      gateIdFrom(from.out),
      "approve",
      "--as=foreman-bot",
      `--text=${PRIVATE} of the answer`,
    );
    expect(answered.code, answered.out + answered.err).toBe(0);
    return answered;
  };
  return {
    home,
    env,
    factory,
    run,
    approve,
    started,
    taskId: taskIdFrom(started.out),
    db: join(home, "factories", factory.id, "state.db"),
    read: (
      options: { after?: string; types?: string[]; limit?: number } = {},
    ) => readPublished(factory, { limit: 100, env, ...options }),
  };
}

type Home = Awaited<ReturnType<typeof atFirstGate>>;

/** The task gone on to its end: the second delivery, the second answer, completed. */
async function finish(home: Home): Promise<void> {
  const last = await home.approve(await home.approve(home.started));
  expect(last.out).toContain("completed");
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
};

const Line = z.strictObject({ cursor: z.string(), event: z.unknown() });
const linesOf = (out: string) =>
  out
    .trim()
    .split("\n")
    .map((text) => parseJson(Line, text));

describe("one task, created, delivered twice, its gate answered by a delegate, ended", () => {
  it("is published in log order, in this form, with nothing private", async () => {
    const home = await atFirstGate();
    await finish(home);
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

  it("goes on from a cursor, with events appended since and in another process", async () => {
    const home = await atFirstGate();
    const before = home.read();
    expect(before.map((e) => e.event.type)).toEqual([
      "task.created",
      "task.delivered",
    ]);
    const cursor = present(before.at(-1), "the last entry").cursor;
    expect(home.read({ after: cursor })).toEqual([]);

    await finish(home);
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

  it("is filtered by type, with the same events and cursors", async () => {
    const home = await atFirstGate();
    await finish(home);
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
    const home = await atFirstGate();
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
        // It delivers nothing; the task above does.
        expect(new Set(events.map((e) => e.type))).toEqual(
          new Set(PUBLISHED_TYPES.filter((type) => type !== "task.delivered")),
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

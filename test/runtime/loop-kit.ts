/**
 * A registered factory with automations that watch its log, for the tests of loops
 * (docs/improve.md, "Loops that start tasks"). The finished tasks they find are written through
 * the runtime's own store, on a clock the test moves; the agent is the scripted one.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { expect } from "vitest";
import type { NewEvent, OfsEvent } from "../../src/exec/events.js";
import type { FakeRule } from "../../src/exec/fake-agent.js";
import { rootRunId } from "../../src/exec/ids.js";
import { Store } from "../../src/exec/store.js";
import { registerFactory } from "../../src/registry/registry.js";
import { openRuntime, type Runtime } from "../../src/runtime/runtime.js";
import { homeEnv } from "../mcp/helpers.js";
import {
  cli,
  fakeDrivers,
  makeRepo,
  present,
  writeFactory,
} from "./helpers.js";

/** Text of a log that must never leave the machine. */
export const SECRET =
  "AssertionError: the warehouse ledger of customer Norling is out by four crates";

export const WATCH =
  "    watch: { problems: check-failed, at: implement, min: 3, tasks: 2, days: 14 }\n";

/** An automation every five minutes, whose `x-ofs` and other keys are given. */
export const loopFile = (poll = WATCH, head = "enabled: true\n") =>
  `---\n${head}triggers:\n  - provider: schedule\n    event: cron_fired\n    schedule:\n      cron: "*/5 * * * *"\nx-ofs:\n  loop: self-improvement\n  poll:\n${poll}---\nFind the cause and fix it.\n`;

/** A failed check of the stage `implement`, as the executor writes it. */
export const failedCheck = (
  store: Store,
  name: string,
  attempt: number,
  said = SECRET,
): NewEvent => ({
  type: "check.ran",
  payload: {
    name,
    visit: 1,
    attempt,
    command: `npm run ${name}`,
    exitCode: 1,
    passed: false,
    timedOut: false,
    durationMs: 5,
    output: store.putText(`${said}\n`),
  },
});

interface Options {
  automations: Record<string, string>;
  /** More files of the factory, by path. */
  files?: Record<string, string>;
  rules?: FakeRule[];
  /** The folder of a factory written already, its checkout and the environment of its commands. */
  made?: { dir: string; checkout: string; env?: NodeJS.ProcessEnv };
  home?: string;
}

type Temp = (name: string) => string;
const DAY = 86_400_000;

export async function loopFactory(temp: Temp, options: Options) {
  const home = options.home ?? temp("home");
  const env = homeEnv(home);
  const dir =
    options.made?.dir ??
    writeFactory(temp("factory"), {
      name: "loop-factory",
      repositories: [{ owner: "example", name: "demo-app" }],
    });
  const checkout =
    options.made?.checkout ??
    makeRepo(
      join(temp("app"), "demo-app"),
      "git@github.com:example/demo-app.git",
    );
  const write = (path: string, text: string) => {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  };
  for (const [path, text] of Object.entries(options.files ?? {}))
    write(path, text);
  for (const [name, text] of Object.entries(options.automations))
    write(`automations/${name}/automation.md`, text);
  const { factory } = await registerFactory(dir, {
    env,
    checkouts: { "example/demo-app": checkout },
  });
  const drivers = fakeDrivers(options.rules);
  let at = Date.parse("2026-03-04T10:00:30Z");
  const now = () => at;

  const command = (...args: string[]) =>
    cli(args, {
      home,
      cwd: checkout,
      driverFactory: drivers.factory,
      runtime: { now, pollMs: 1 },
      ...(options.made?.env !== undefined && { env: options.made.env }),
    });
  const start = async () => {
    const r = await command("start", "--drain");
    expect(r.code, r.out + r.err).toBe(0);
    return r.out;
  };
  const inRuntime = async <T>(
    act: (prepared: Awaited<ReturnType<Runtime["prepare"]>>) => T,
  ): Promise<T> => {
    const runtime = openRuntime({ env, now });
    try {
      return act(await runtime.prepare(factory));
    } finally {
      await runtime.close();
    }
  };
  const read = <T>(fn: (s: Store) => T): T => {
    const store = Store.open({ name: factory.name, root: dir }, { env });
    try {
      return fn(store);
    } finally {
      store.close();
    }
  };
  /** Writes events of one task, each a second after the other, and ends it as `status`. */
  const wrote = (
    events: (store: Store) => NewEvent[],
    status?: "completed" | "failed" | "cancelled",
  ): Promise<{ taskId: string; events: OfsEvent[] }> =>
    inRuntime(({ executor, store }) => {
      const { id } = executor.createTask("A task of its own");
      const context = {
        runId: rootRunId(id),
        stage: "implement",
        worker: "implementer",
      };
      const written = events(store).flatMap((event) => {
        at += 1000;
        return store.append(id, [event], context);
      });
      if (status !== undefined)
        store.append(
          id,
          [
            {
              type: "step.committed",
              payload: {
                step: `task.${status}`,
                status,
                position: { stack: [], phase: { kind: "done" } },
              },
            },
          ],
          context,
        );
      return { taskId: id, events: written };
    });
  /** A finished task in which the check `name` failed `times` times. */
  const failed = (times: number, name = "unit", said = SECRET) =>
    wrote(
      (store) =>
        Array.from({ length: times }, (_, i) =>
          failedCheck(store, name, i + 1, said),
        ),
      "completed",
    );
  // The first look arms the triggers: nothing is due before 10:05.
  await start();
  return {
    home,
    env,
    dir,
    factory,
    command,
    read,
    wrote,
    failed,
    now,
    /** The next time the schedule comes, or that many days on. */
    look: (days = 0) => {
      at += 5 * 60_000 + days * DAY;
      return start();
    },
    /** The tasks the automations started, oldest first, with what each was created with. */
    started: () =>
      read((store) =>
        [...store.rawEvents({ types: ["task.created"] })].flatMap((row) => {
          const event: OfsEvent = JSON.parse(row.body);
          if (event.type !== "task.created") return [];
          const { trigger, request } = event.payload;
          return trigger === undefined
            ? []
            : [{ taskId: event.taskId, trigger, request }];
        }),
      ),
    lastPoll: (automation: string) =>
      read((store) =>
        present(store.recentPolls(automation, 1).polls[0], "a poll"),
      ),
  };
}

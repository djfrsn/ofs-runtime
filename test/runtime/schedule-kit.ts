/**
 * A factory with one scheduled automation, for the tests of its times (`schedule-starts.test.ts`)
 * and of running it now (`run-now.test.ts`). The clock is the runtime's, fixed and moved by hand.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect } from "vitest";
import type { EventOf } from "../../src/exec/events.js";
import { reply } from "../../src/exec/fake-agent.js";
import { Store } from "../../src/exec/store.js";
import { registerFactory } from "../../src/registry/registry.js";
import { openRuntime } from "../../src/runtime/runtime.js";
import { PollScheduler } from "../../src/runtime/triggers.js";
import { homeEnv } from "../mcp/helpers.js";
import {
  cli,
  closeBeforeRemoval,
  fakeDrivers,
  personEnv,
  present,
  sampleRules,
  writeFactory,
} from "./helpers.js";

export const HOUR = 3_600_000;
export const NAME = "schedule-factory";

export interface Written {
  cron?: string;
  enabled?: false;
  body?: string;
  /** More frontmatter, each line ended. */
  extra?: string;
}

/** The automation `nightly` as its file has it: by default at every full hour. */
const file = ({
  cron = "0 * * * *",
  enabled,
  body = "Tidy the shelves.\n\nLeave the labels.",
  extra = "",
}: Written = {}) =>
  [
    "---",
    ...(enabled === false ? ["enabled: false"] : []),
    "triggers:",
    "  - provider: schedule",
    "    event: cron_fired",
    "    schedule:",
    `      cron: "${cron}"`,
    `${extra}---`,
    body,
    "",
  ].join("\n");

/** What a factory asks of a request, and the stage that proposes criteria. */
export const REQUIRED = "x-ofs:\n  request:\n    criteria: required\n";
export const PROPOSED = "x-ofs:\n  request:\n    criteria: proposed\n";
const PROPOSING = `  stages:
    criteria:
      worker: foreman
      prompt: Propose the criteria.
      outputs: The acceptance criteria.
      x-ofs:
        proposeCriteria: { approval: none }
      to: implement
`;

/** A registered factory with one scheduled automation, and a runner that has seen it at 10:00:30. */
export async function scheduleFactory(
  temp: (prefix: string) => string,
  first: Written = {},
  factoryExtra = "",
) {
  const home = temp("home");
  const dir = writeFactory(temp("factory"), {
    name: NAME,
    repositories: [],
    factoryExtra,
  });
  if (factoryExtra === PROPOSED) {
    const yaml = join(dir, "factory.yaml");
    writeFileSync(
      yaml,
      readFileSync(yaml, "utf8").replace("  stages:\n", PROPOSING),
    );
  }
  const folder = join(dir, "automations", "nightly");
  mkdirSync(folder, { recursive: true });
  const write = (written: Written = {}) =>
    writeFileSync(join(folder, "automation.md"), file(written));
  write(first);
  await registerFactory(dir, { env: homeEnv(home) });
  const drivers = fakeDrivers(
    sampleRules([
      {
        kind: "stage",
        stage: "criteria",
        reply: reply.done({ criteria: ["The shelves are tidy."] }),
      },
    ]),
  );
  let now = Date.parse("2026-03-04T10:00:30Z");
  const runtime = { now: () => now, pollMs: 1 };
  const ofs = (args: string[], env?: NodeJS.ProcessEnv) =>
    cli(args, {
      home,
      cwd: dir,
      driverFactory: drivers.factory,
      runtime,
      ...(env !== undefined && { env }),
    });
  /** A runner that is started, does what there is to do, and ends. */
  const runner = async () => {
    const r = await ofs(["start", "--drain"]);
    expect(r.code, r.out + r.err).toBe(0);
    return r.out;
  };
  const read = <T>(fn: (store: Store) => T): T => {
    const store = Store.open(
      { name: NAME, root: dir },
      { env: { OFS_HOME: home } },
    );
    try {
      return fn(store);
    } finally {
      store.close();
    }
  };
  /** The `task.created` of every task, oldest first. */
  const created = (): EventOf<"task.created">[] =>
    read((store) =>
      store
        .listTasks()
        .map((task) =>
          store.events(task.id).find((e) => e.type === "task.created"),
        )
        .map((event) => present(event, "a task.created")),
    );
  /** The scheduler of a runner that stays on, and the lines it logs. */
  const scheduler = () => {
    const one = openRuntime({
      env: personEnv({ OFS_HOME: home }),
      now: () => now,
      onNotice: () => {},
    });
    closeBeforeRemoval(() => one.close());
    const entry = present(one.config().factories[0], "the factory");
    const lines: string[] = [];
    const polls = new PollScheduler(
      one,
      (line) => lines.push(line),
      () => {},
    );
    const look = async () => {
      await polls.look(entry, one.store(entry));
      await polls.settle();
    };
    return { lines, look };
  };
  await runner();
  return {
    home,
    dir,
    ofs,
    runner,
    scheduler,
    read,
    created,
    write,
    pass: (ms: number) => {
      now += ms;
    },
    clock: () => now,
    records: () => read((s) => s.recentPolls("nightly", 20).polls),
  };
}

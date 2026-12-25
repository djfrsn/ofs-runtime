/**
 * A registered factory with poll triggers for the tests of `ofs triggers`. The polls are made by
 * `ofs start --drain` on the runtime's clock, fixed and moved by hand. Importing this module
 * registers a scratch folder per test and an `afterAll` that releases the `ofs start` locks.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, expect } from "vitest";
import { registerFactory } from "../../src/registry/registry.js";
import { MachineState } from "../../src/runtime/machine.js";
import { homeEnv } from "../mcp/helpers.js";
import {
  cli,
  fakeDrivers,
  makeRepo,
  useTemp,
  writeFactory,
} from "../runtime/helpers.js";

// A file's tests may run beside each other, so what they made is kept to its end.
const temp = useTemp("file");

/** Prints `items.jsonl`, notes each run in `polled.txt`, and exits with `exit.txt` when there is one. */
const LIST = `import { appendFileSync, existsSync, readFileSync } from "node:fs";
const here = (name) => new URL(name, import.meta.url);
appendFileSync(here("polled.txt"), "x");
process.stdout.write(readFileSync(here("items.jsonl"), "utf8"));
if (existsSync(here("exit.txt"))) process.exitCode = Number(readFileSync(here("exit.txt"), "utf8"));
`;

const AUTOMATION = `---\ntriggers:\n  - provider: schedule\n    event: cron_fired\n    schedule:\n      cron: "*/5 * * * *"\nx-ofs:\n  poll:\n    run: node list.mjs\n    maxItems: 2\n---\nWork on an item of the inbox.\n`;

export const item = (key: string, extra: { ticket?: string } = {}) =>
  JSON.stringify({ key, request: `Do ${key}.`, ...extra });

/** Makes the next polls of the `list.mjs` triggers fail (exit code 3) or succeed. */
export const failing = (dir: string, fail: boolean) =>
  writeFileSync(join(dir, "exit.txt"), fail ? "3" : "0");

const releases: Array<() => void> = [];
afterAll(() => {
  for (const release of releases.splice(0)) release();
});

/**
 * A registered factory with one poll trigger every five minutes, armed at 10:00:30 (`inbox`, or
 * the `automations` named). `quiet` adds a trigger whose command lists nothing and never fails.
 */
export async function setup(
  options: { trigger?: boolean; automations?: string[]; quiet?: boolean } = {},
) {
  const home = temp("home");
  const repo = makeRepo(
    join(temp("app"), "demo-app"),
    "git@github.com:example/demo-app.git",
  );
  const dir = writeFactory(temp("factory"), {
    name: "trigger-factory",
    repositories: [{ owner: "example", name: "demo-app" }],
  });
  if (options.trigger !== false) {
    writeFileSync(join(dir, "list.mjs"), LIST);
    for (const name of options.automations ?? ["inbox"]) {
      mkdirSync(join(dir, "automations", name), { recursive: true });
      writeFileSync(
        join(dir, "automations", name, "automation.md"),
        AUTOMATION,
      );
    }
  }
  if (options.quiet === true) {
    writeFileSync(join(dir, "quiet.mjs"), "");
    mkdirSync(join(dir, "automations", "quiet"), { recursive: true });
    writeFileSync(
      join(dir, "automations", "quiet", "automation.md"),
      AUTOMATION.replace("node list.mjs", "node quiet.mjs"),
    );
  }
  await registerFactory(dir, {
    env: homeEnv(home),
    checkouts: { "example/demo-app": repo },
  });
  const drivers = fakeDrivers();
  let now = Date.parse("2026-03-04T10:00:30Z");
  const clock = () => now;
  const start = async () => {
    const r = await cli(["start", "--drain"], {
      home,
      driverFactory: drivers.factory,
      runtime: { now: clock, pollMs: 1 },
    });
    expect(r.code, r.out + r.err).toBe(0);
  };
  const poll = async () => {
    now += 5 * 60_000;
    await start();
  };
  /** Moves the clock a day on, past every due time. */
  const later = () => {
    now += 86_400_000;
  };
  const items = (...lines: string[]) =>
    writeFileSync(join(dir, "items.jsonl"), `${lines.join("\n")}\n`);
  const triggers = (...args: string[]) =>
    cli(["triggers", ...args], {
      home,
      // The machine's own clock too, which says whether the runner is alive.
      runtime: { now: clock, timing: { now: clock } },
    });
  /** An `ofs start` process holding this home, alive on the test's clock. */
  const running = () => {
    const machine = MachineState.open(homeEnv(home), { now: clock });
    const lock = machine.acquireRuntimeLock();
    expect(lock.held).toBeDefined();
    releases.push(() => {
      lock.held?.release();
      machine.close();
    });
  };
  const runs = () =>
    existsSync(join(dir, "polled.txt"))
      ? readFileSync(join(dir, "polled.txt"), "utf8").length
      : 0;
  await start();
  return { home, dir, poll, later, items, triggers, running, runs };
}

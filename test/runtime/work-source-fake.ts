/**
 * The fake work source of the claim tests: a tracker that is a folder two runtimes reach, the two
 * commands of the source, and two runtimes (alex and sam), each with its own home, checkout and
 * copy of the factory's files.
 */
import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { expect } from "vitest";
import { z } from "zod";
import type { FakeRule } from "../../src/exec/fake-agent.js";
import { Store } from "../../src/exec/store.js";
import { registerFactory } from "../../src/registry/registry.js";
import { homeEnv } from "../mcp/helpers.js";
import {
  cli,
  fakeDrivers,
  makeRepo,
  sampleRules,
  writeFactory,
} from "./helpers.js";

/**
 * What both commands of the fake start with: the tracker's folder, who asks (the person's part of
 * `OFS_CLAIMANT`), and the waits. `plan.json` of the tracker names, per step and person, the
 * steps of others that must be done first; each step leaves `done/<step>-<person>` when it ends.
 */
const COMMON = `import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
const tracker = readFileSync(new URL("tracker.txt", import.meta.url), "utf8").trim();
const claimant = process.env.OFS_CLAIMANT ?? "";
const person = claimant.split("/")[0];
const plan = existsSync(join(tracker, "plan.json"))
  ? JSON.parse(readFileSync(join(tracker, "plan.json"), "utf8"))
  : {};
function waitFor(step) {
  const until = Date.now() + 60_000;
  for (const name of plan[step + ":" + person] ?? [])
    while (!existsSync(join(tracker, "done", name))) {
      if (Date.now() > until) process.exit(9);
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10);
    }
}
function done(step) {
  mkdirSync(join(tracker, "done"), { recursive: true });
  writeFileSync(join(tracker, "done", step + "-" + person), "");
}
`;

/** Lists the tracker's items, and notes whether the runtime said who asks. */
const LIST = `${COMMON}
waitFor("list");
writeFileSync(new URL("list-claimant.txt", import.meta.url), claimant === "" ? "none" : claimant);
process.stdout.write(readFileSync(join(tracker, "items.jsonl"), "utf8"));
done("list");
`;

/**
 * The claim command. `claim`: the file `claims/<key>` is linked to one written before, which works
 * only if it is not there, so one of two makes it and the other never reads half of it; the holder
 * is answered `claimed` again and its lease runs on from the tracker's time (`now.txt`); a claim
 * whose lease ran out is moved away by one taker, who then holds the item `after` its holder.
 * `end`: a cancelled task's claim is removed, a completed or resolved one's is marked done, and a
 * failed one's is left to run out.
 */
const CLAIM = `${COMMON}
import { appendFileSync, linkSync, renameSync, rmSync } from "node:fs";
const env = process.env;
const key = env.OFS_ITEM_KEY;
const action = env.OFS_CLAIM_ACTION;
if (action === "claim") waitFor("claim");
appendFileSync(new URL("claim-calls.txt", import.meta.url), (action === "claim" ? "" : action + " " + env.OFS_TASK_STATUS + " ") + key + " " + env.OFS_ITEM_TICKET + " " + env.OFS_ITEM_BRANCH + "\\n");
if (existsSync(join(tracker, "claim-exit.txt"))) process.exit(Number(readFileSync(join(tracker, "claim-exit.txt"), "utf8")));
mkdirSync(join(tracker, "claims"), { recursive: true });
const file = join(tracker, "claims", key);
const read = () => (existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : undefined);
const now = existsSync(join(tracker, "now.txt"))
  ? Date.parse(readFileSync(join(tracker, "now.txt"), "utf8"))
  : Date.parse("2026-03-04T10:05:00Z");
const until = now + Number(env.OFS_CLAIM_LEASE_SECONDS) * 1000;
let held = read();
if (action === "end") {
  appendFileSync(join(tracker, "outcomes.jsonl"), JSON.stringify({ key, by: claimant, task: env.OFS_TASK_ID, status: env.OFS_TASK_STATUS, reason: env.OFS_TASK_REASON, pullRequest: env.OFS_TASK_PULL_REQUEST }) + "\\n");
  if (held?.by === claimant) {
    if (env.OFS_TASK_STATUS === "cancelled") rmSync(file);
    else if (env.OFS_TASK_STATUS !== "failed") writeFileSync(file, JSON.stringify({ by: held.by, since: held.since, done: true }));
  }
  process.exit(0);
}
let after;
if (held && held.by !== claimant && held.until !== undefined && held.until <= now) {
  try {
    renameSync(file, file + ".ran-out-" + process.pid);
    after = { by: held.by, expired: new Date(held.until).toISOString() };
  } catch {}
  held = read();
}
if (!held) {
  const whole = join(tracker, "claim-" + process.pid + ".json");
  writeFileSync(whole, JSON.stringify({ by: claimant, since: new Date(now).toISOString().replace(".000Z", "Z"), until, after }));
  try {
    linkSync(whole, file);
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
  } finally {
    rmSync(whole);
  }
  held = read();
}
let answer;
if (held.by === claimant) {
  if (!held.done && held.until !== until) writeFileSync(file, JSON.stringify({ ...held, until }));
  answer = { claimed: true, after: held.after };
} else answer = { claimed: false, by: held.by, since: held.since };
process.stdout.write(JSON.stringify(answer) + "\\n");
done("claim");
`;

type Waits = Record<string, string[]>;

/** A claim as the fake tracker keeps it. */
const TrackerClaim = z.object({
  by: z.string(),
  until: z.number().optional(),
  done: z.boolean().optional(),
});

/** An end as the fake tracker was told it. */
const Outcome = z.object({
  key: z.string(),
  by: z.string(),
  status: z.string(),
  reason: z.string(),
  pullRequest: z.string(),
});

/** One runtime: a person, a home, a checkout and a copy of the factory's files. */
async function runtimeOf(
  temp: (prefix: string) => string,
  person: string,
  tracker: string,
  options: { claim?: boolean; leaseSeconds?: number; rules?: FakeRule[] },
) {
  const claim =
    options.claim === false
      ? ""
      : options.leaseSeconds === undefined
        ? "    claim: node claim.mjs\n"
        : `    claim:\n      run: node claim.mjs\n      leaseSeconds: ${options.leaseSeconds}\n`;
  const home = temp(`home-${person}`);
  const repo = makeRepo(
    join(temp(`app-${person}`), "demo-app"),
    "git@github.com:example/demo-app.git",
  );
  const dir = writeFactory(temp(`factory-${person}`), {
    name: "claim-factory",
    repositories: [{ owner: "example", name: "demo-app" }],
  });
  writeFileSync(join(dir, "tracker.txt"), tracker);
  writeFileSync(join(dir, "list.mjs"), LIST);
  writeFileSync(join(dir, "claim.mjs"), CLAIM);
  mkdirSync(join(dir, "automations", "inbox"), { recursive: true });
  writeFileSync(
    join(dir, "automations", "inbox", "automation.md"),
    `---\ntriggers:\n  - provider: schedule\n    event: cron_fired\n    schedule:\n      cron: "*/5 * * * *"\nx-ofs:\n  poll:\n    run: node list.mjs\n${claim}---\nWork on an item of the inbox.\n`,
  );
  await registerFactory(dir, {
    env: homeEnv(home),
    checkouts: { "example/demo-app": repo },
  });
  const drivers = fakeDrivers(sampleRules(options.rules));
  let now = Date.parse("2026-03-04T10:00:30Z");
  const start = async () => {
    const r = await cli(["start", "--drain"], {
      home,
      env: { OFS_ACTOR: person },
      driverFactory: drivers.factory,
      runtime: { now: () => now, pollMs: 1 },
    });
    expect(r.code, r.out + r.err).toBe(0);
    return r.out;
  };
  const read = <T>(fn: (s: Store) => T): T => {
    const opened = Store.open(
      { name: "claim-factory", root: dir },
      { env: { OFS_HOME: home } },
    );
    try {
      return fn(opened);
    } finally {
      opened.close();
    }
  };
  // The first look arms the trigger: nothing is due before 10:05.
  await start();
  return {
    person,
    home,
    dir,
    read,
    /** Moves this runtime's clock to the next due time and runs `ofs start --drain`. */
    poll: async () => {
      now += 5 * 60_000;
      return start();
    },
    claimant: () => `${person}/${read((s) => s.claimantId())}`,
    tasks: () => read((s) => s.listTasks()),
    lastPoll: () => read((s) => s.polls()).at(-1),
    claimCalls: () =>
      existsSync(join(dir, "claim-calls.txt"))
        ? readFileSync(join(dir, "claim-calls.txt"), "utf8").trim().split("\n")
        : [],
  };
}

/** Two runtimes on one tracker: alex and sam. */
export async function two(
  temp: (prefix: string) => string,
  options: { claim?: boolean; leaseSeconds?: number; rules?: FakeRule[] } = {},
) {
  const tracker = temp("tracker");
  const alex = await runtimeOf(temp, "alex", tracker, options);
  const sam = await runtimeOf(temp, "sam", tracker, options);
  const claimFile = (key: string) =>
    TrackerClaim.parse(
      JSON.parse(readFileSync(join(tracker, "claims", key), "utf8")),
    );
  return {
    tracker,
    alex,
    sam,
    /** Sets the tracker's clock, the one a lease is counted on: `10:05` of the test's day. */
    at: (time: string) =>
      writeFileSync(join(tracker, "now.txt"), `2026-03-04T${time}:00Z`),
    claimFile,
    /** What the source was told of the ends of tasks, in order. */
    outcomes: () =>
      existsSync(join(tracker, "outcomes.jsonl"))
        ? readFileSync(join(tracker, "outcomes.jsonl"), "utf8")
            .trim()
            .split("\n")
            .map((line) => Outcome.parse(JSON.parse(line)))
        : [],
    items: (...keys: string[]) =>
      writeFileSync(
        join(tracker, "items.jsonl"),
        keys
          .map((key) =>
            JSON.stringify({
              key,
              ticket: key.toUpperCase(),
              request: `Do ${key}.`,
            }),
          )
          .join("\n"),
      ),
    /** The order of the race for the next polls; the steps done so far are forgotten. */
    plan: (waits: Waits) => {
      rmSync(join(tracker, "done"), { recursive: true, force: true });
      writeFileSync(join(tracker, "plan.json"), JSON.stringify(waits));
    },
    holder: (key: string): string | undefined =>
      existsSync(join(tracker, "claims", key))
        ? String(
            JSON.parse(readFileSync(join(tracker, "claims", key), "utf8")).by,
          )
        : undefined,
    seedClaim: (key: string, by: string) => {
      mkdirSync(join(tracker, "claims"), { recursive: true });
      writeFileSync(
        join(tracker, "claims", key),
        JSON.stringify({ by, since: "2026-03-04T09:00:00Z" }),
      );
    },
  };
}

/**
 * The setup of the stacked-pull-request tests (docs/delivery.md): the delivery setup of
 * `delivery.ts` with a factory whose delivering stage names no base, so the target branch is the
 * remote's default one — or, for a task started on top of another, the parent's branch.
 *
 * Every task of a test writes a file of its own, so a child's diff is its own change and not its
 * parent's.
 */
import { join } from "node:path";
import { expect } from "vitest";
import { reply, type FakeRule } from "../../src/exec/fake-agent.js";
import type { OfsEvent } from "../../src/exec/events.js";
import { readTaskLog } from "../../src/exec/log.js";
import { Store } from "../../src/exec/store.js";
import {
  cloneCheckout,
  makeRemote,
  setupGh,
  writeDeliverFactory,
} from "./delivery.js";
import type { FakeGh, GhReply } from "./fake-gh.js";
import { cli, fakeDrivers, type CliRun } from "../runtime/helpers.js";

/** The `verify` stage: `again` once, then `done`, so the delivering stage is visited twice. */
const AGAIN_ONCE: FakeRule[] = [
  {
    kind: "stage",
    stage: "verify",
    visit: 1,
    reply: reply.done({ status: "again" }),
  },
  { kind: "stage", stage: "verify", reply: reply.done({ status: "done" }) },
];

/** What one task's fake agent does: write `file`, then describe it for the pull request. */
export function stackRules(
  file: string,
  options: { deliverTwice?: boolean } = {},
): FakeRule[] {
  return [
    {
      kind: "stage",
      stage: "implement",
      reply: reply.done(
        { summary: `added ${file}` },
        {
          files: { [file]: `export const greet = () => 'hi from ${file}';\n` },
        },
      ),
    },
    {
      kind: "stage",
      stage: "deliver",
      reply: reply.done({
        title: `Add ${file}`,
        summary: `Adds ${file}.`,
        approach: `Start at ${file}; nothing else calls it yet.`,
        keyFunctions: [
          { path: file, name: "greet", why: "the greeting itself" },
        ],
      }),
    },
    ...(options.deliverTwice === true
      ? AGAIN_ONCE
      : [
          {
            kind: "stage" as const,
            stage: "verify",
            reply: reply.done({ status: "done" }),
          },
        ]),
  ];
}

export interface StackSetup {
  home: string;
  factory: string;
  name: string;
  remote: string;
  remoteDir: string;
  checkout: string;
  gh: FakeGh;
  opts: { home: string; cwd: string; env: NodeJS.ProcessEnv };
}

/** A factory that delivers without a declared base, its checkout, its remote and a fake `gh`. */
export async function setupStack(
  temp: (prefix: string) => string,
  options: {
    name: string;
    replies: readonly GhReply[];
    /** A gate before the delivery, so a task can stop without delivering. */
    gate?: boolean;
    maxAttempts?: number;
    /** Let the delivering stage declare `x-ofs.deliver.base: main`, which wins over a parent. */
    declaredBase?: boolean;
  },
): Promise<StackSetup> {
  const home = temp("home");
  const spec: Parameters<typeof writeDeliverFactory>[1] = {
    name: options.name,
    noBase: options.declaredBase !== true,
  };
  if (options.gate === true) spec.gate = true;
  if (options.maxAttempts !== undefined) spec.maxAttempts = options.maxAttempts;
  const factory = writeDeliverFactory(
    join(temp("factory"), options.name),
    spec,
  );
  const remoteDir = temp("remote");
  const remote = makeRemote(remoteDir, { "README.md": "# demo app\n" });
  const checkout = cloneCheckout(temp("checkout"), remote);
  const registered = await cli(
    ["register", factory, "--checkout", `example/demo-app=${checkout}`],
    { home },
  );
  expect(registered.code, registered.out + registered.err).toBe(0);
  const gh = setupGh(temp("gh"), home, options.replies);
  return {
    home,
    factory,
    name: options.name,
    remote,
    remoteDir,
    checkout,
    gh,
    opts: { home, cwd: checkout, env: gh.env },
  };
}

/** One `ofs` command of a test, with a fake agent that writes `file` in the implement stage. */
export function runStack(
  s: StackSetup,
  args: string[],
  file: string,
  options: { deliverTwice?: boolean } = {},
): Promise<CliRun> {
  const drivers = fakeDrivers(stackRules(file, options));
  return cli(args, { ...s.opts, driverFactory: drivers.factory });
}

/** The events of one task of the factory. */
export function stackLog(s: StackSetup, taskId: string): OfsEvent[] {
  const store = Store.open(
    { name: s.name, root: s.factory },
    { env: { OFS_HOME: s.home } },
  );
  try {
    return readTaskLog(store, taskId);
  } finally {
    store.close();
  }
}

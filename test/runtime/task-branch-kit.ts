/**
 * A registered factory that delivers and lands, for tests of the branch a task starts from and
 * lands on: a local bare repository as the remote, the scripted agent, a fake `gh` and this
 * repository's own landing script.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { expect } from "vitest";
import type { OfsEvent } from "../../src/exec/events.js";
import { reply, type FakeRule } from "../../src/exec/fake-agent.js";
import { readTaskLog } from "../../src/exec/log.js";
import { Store } from "../../src/exec/store.js";
import type { TurnRequest } from "../../src/model/types.js";
import { git, makeDeliveryRepos, setupGh } from "../helpers/delivery.js";
import { createsPr, editsPr } from "../helpers/fake-gh.js";
import { cli, fakeDrivers, parseJson, type useTemp } from "./helpers.js";

const NAME = "branch-factory";
export const PR = "https://github.com/example/demo-app/pull/7";
const SEED = { "README.md": "# demo\n" };
const LAND = fileURLToPath(
  new URL("../../factory/land/direct.mjs", import.meta.url),
);

/** implement -> deliver (with a sync) -> a gate -> a landing with git alone on `{{task.target}}`. */
const factoryYaml = (base: string | undefined) => `schemaVersion: "0.2.0"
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
      to: deliver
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
${base === undefined ? "" : `          base: ${base}\n`}      to: ship
    ship:
      worker: foreman
      prompt: Write a note for the person who decides.
      outputs: A note.
      gates:
        ship:
          prompt: Merge this change?
          outputs: ship
          x-ofs:
            answers: [ship]
      to: land
    land:
      worker: foreman
      prompt: The runtime lands the change.
      outputs: The result of the landing.
      x-ofs:
        run:
          shell: sh
          command: node "$SCRIPT"
          rerun: true
          env:
            SCRIPT: ${JSON.stringify(LAND)}
            LAND_BASE: "{{task.target}}"
          exitCodes: { 0: success, 75: retry }
          retry:
            intervalSeconds: 1
            timeoutSeconds: 60
      to: end
`;

const rules: FakeRule[] = [
  {
    kind: "stage",
    stage: "implement",
    // A file of its own for each task, named in its request.
    reply: (turn) => {
      const file = /Add file (\w+)/.exec(turn.prompt)?.[1] ?? "none";
      return reply.done(
        { summary: "made it" },
        { files: { [`${file}.txt`]: `${file}\n` } },
      );
    },
  },
  {
    kind: "stage",
    stage: "deliver",
    reply: reply.done({
      title: "Add a file",
      summary: "Adds a file.",
      approach: "One file.",
      keyFunctions: [],
    }),
  },
  { kind: "stage", stage: "ship", reply: reply.done({ note: "ready" }) },
];

/** A registered factory whose remote got `epic` and `develop` after the checkout was cloned. */
export async function branchSetup(
  temp: ReturnType<typeof useTemp>,
  base?: string,
  extra: FakeRule[] = [],
) {
  const home = temp("home");
  const factory = temp("factory");
  const write = (path: string, text: string) => {
    const file = join(factory, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text);
  };
  write("factory.yaml", factoryYaml(base));
  write(
    "workers/foreman/worker.md",
    "---\nworkerRole: foreman\n---\nYou run the factory.\n",
  );
  write(
    "workers/implementer/worker.md",
    "---\ndescription: Implements changes.\n---\nYou implement changes.\n",
  );
  const { remote, checkout } = makeDeliveryRepos(
    temp("remote"),
    temp("checkout"),
    SEED,
  );
  // The landing writes the commit as whoever the checkout names. Without this git guesses a name
  // from the machine's account, which not every machine has.
  git(checkout, "config", "user.useConfigOnly", "true");
  git(checkout, "config", "user.name", "ofs-test");
  git(checkout, "config", "user.email", "ofs-test@example.invalid");
  const registered = await cli(
    ["register", factory, "--checkout", `example/demo-app=${checkout}`],
    { home },
  );
  expect(registered.code, registered.out + registered.err).toBe(0);
  const other = join(temp("other"), "work");
  git(remote, "clone", "-q", remote, other);
  /** Another person's commit on a branch of the remote; its id. */
  const push = (branch: string, file: string): string => {
    git(other, "checkout", "-q", "-B", branch);
    writeFileSync(join(other, file), `${file}\n`);
    git(other, "add", "-A");
    git(other, "commit", "-q", "-m", `add ${file}`);
    git(other, "push", "-q", "origin", branch);
    return git(other, "rev-parse", "HEAD");
  };
  const develop = push("develop", "develop.md");
  git(other, "checkout", "-q", "main");
  push("epic", "first.md");
  const epic = push("epic", "second.md");
  const gh = setupGh(temp("gh"), home, [
    { match: ["pr", "list"], stdout: "[]\n" },
    createsPr(PR),
    editsPr(PR),
  ]);
  const drivers = fakeDrivers([...extra, ...rules]);
  const opts = {
    home,
    cwd: checkout,
    driverFactory: drivers.factory,
    env: gh.env,
  };
  const events = (task: string): OfsEvent[] => {
    const store = Store.open(
      { name: NAME, root: factory },
      { env: { OFS_HOME: home } },
    );
    try {
      return readTaskLog(store, task);
    } finally {
      store.close();
    }
  };
  return {
    home,
    factory,
    /** The turns the agent was asked for. */
    turns: (): TurnRequest[] => drivers.calls(),
    env: gh.env,
    remote,
    checkout,
    gh,
    epic,
    develop,
    push,
    events,
    run: (...args: string[]) => cli(["run", ...args], opts),
    ofs: (...args: string[]) => cli(args, opts),
    show: async (task: string) => (await cli(["show", task], opts)).out,
    tasks: async () =>
      parseJson(
        z.array(z.looseObject({ id: z.string() })),
        (await cli(["tasks", "--json"], opts)).out,
      ),
    files: (branch: string) =>
      git(remote, "ls-tree", "--name-only", branch).split("\n"),
  };
}

export const payloadOf = (
  events: readonly OfsEvent[],
  type: OfsEvent["type"],
): object | undefined => events.find((e) => e.type === type)?.payload;

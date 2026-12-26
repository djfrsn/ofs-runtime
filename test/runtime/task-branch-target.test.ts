/**
 * The branch a task starts from and lands on (docs/delivery.md, "The branch of a task"): from
 * `ofs run --branch` to the landing, with a local bare repository as the remote, the scripted agent,
 * a fake `gh` and this repository's own landing script.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { z } from "zod";
import type { OfsEvent } from "../../src/exec/events.js";
import { reply, type FakeRule } from "../../src/exec/fake-agent.js";
import { readTaskLog } from "../../src/exec/log.js";
import { Store } from "../../src/exec/store.js";
import { closeNames } from "../../src/registry/remote-branch.js";
import { namedBase } from "../../src/runtime/target-branch.js";
import { git, makeDeliveryRepos, setupGh } from "../helpers/delivery.js";
import { createsPr, editsPr, openPr } from "../helpers/fake-gh.js";
import {
  cli,
  fakeDrivers,
  gateIdFrom,
  parseJson,
  taskIdFrom,
  useTemp,
} from "./helpers.js";

const temp = useTemp();
const NAME = "branch-factory";
const PR = "https://github.com/example/demo-app/pull/7";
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
async function setup(base?: string) {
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
  const opts = {
    home,
    cwd: checkout,
    driverFactory: fakeDrivers(rules).factory,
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

const payloadOf = (events: readonly OfsEvent[], type: OfsEvent["type"]) =>
  events.find((e) => e.type === type)?.payload;

it("AC1, AC2, AC4, AC6, AC7: a task lands on the branch it started from, beside one on the default branch", async () => {
  const at = await setup();
  const main = git(at.remote, "rev-parse", "main");
  const first = await at.run("Add file one", "--branch", "epic");
  const second = await at.run("Add file two");
  const [one, two] = [taskIdFrom(first.out), taskIdFrom(second.out)];

  const own = at.events(one);
  expect(payloadOf(own, "workspace.prepared")).toMatchObject({
    baseCommit: at.epic,
  });
  expect(payloadOf(own, "task.created")).toMatchObject({
    targetBranch: "epic",
  });
  expect(payloadOf(own, "deliver.synced")).toMatchObject({ base: "epic" });
  expect(await at.show(one)).toContain(
    "target branch: epic (starts from it and lands on it)",
  );
  // The other names nothing: nothing is recorded, and all of it is on the default branch.
  const others = at.events(two);
  expect(payloadOf(others, "workspace.prepared")).toMatchObject({
    baseCommit: main,
  });
  expect(payloadOf(others, "task.created")).not.toHaveProperty("targetBranch");
  expect(await at.show(two)).not.toContain("target branch");
  const bases = at.gh
    .calls()
    .filter(({ args }) => args[1] === "create")
    .map(({ args }) => args[args.indexOf("--base") + 1]);
  expect(bases).toEqual(["epic", "main"]);

  // Both are ready before either lands.
  const landed = await at.ofs("answer", gateIdFrom(first.out), "ship");
  expect(landed.code, landed.out + landed.err).toBe(0);
  expect(at.files("epic")).toEqual([
    "README.md",
    "first.md",
    "one.txt",
    "second.md",
  ]);
  expect(git(at.remote, "rev-parse", "main")).toBe(main);
  const beside = await at.ofs("answer", gateIdFrom(second.out), "ship");
  expect(beside.code, beside.out + beside.err).toBe(0);
  expect(at.files("main")).toEqual(["README.md", "two.txt"]);
  expect(at.files("epic")).not.toContain("two.txt");
}, 60_000);

it("AC3: the branch the factory declares is where a task starts, and one named for it wins", async () => {
  const at = await setup("develop");
  const declared = taskIdFrom((await at.run("Add file one")).out);
  expect(payloadOf(at.events(declared), "workspace.prepared")).toMatchObject({
    baseCommit: at.develop,
  });
  expect(await at.show(declared)).toContain("target branch: develop");
  const named = taskIdFrom(
    (await at.run("Add file two", "--branch", "epic")).out,
  );
  expect(payloadOf(at.events(named), "workspace.prepared")).toMatchObject({
    baseCommit: at.epic,
  });
  expect(payloadOf(at.events(named), "deliver.pull_request")).toMatchObject({
    base: "epic",
  });
}, 60_000);

it("AC5: a branch that does not exist makes no task, and the close names are given", async () => {
  const at = await setup();
  const typo = await at.run("Add file one", "--branch", "epci");
  expect(typo.code).toBe(2);
  expect(typo.err).toContain('has no branch "epci"');
  expect(typo.err).toContain("close to it: epic");
  const far = await at.run("Add file one", "--branch", "zzzzzz");
  expect(far.err).toContain("no branch there has a name like it");
  expect(await at.tasks()).toEqual([]);
});

it("refuses a branch the factory declares and the repository does not have", async () => {
  const at = await setup("develpo");
  const refused = await at.run("Add file one");
  expect(refused.code).toBe(2);
  expect(refused.err).toContain("close to it: develop");
  expect(refused.err).toContain("x-ofs.deliver.base");
  expect(await at.tasks()).toEqual([]);
});

it("takes the newest commit when the work starts, and says when the branch is gone by then", async () => {
  const at = await setup();
  const queued = await at.run("Add file one", "--branch", "epic", "--detach");
  const late = at.push("epic", "late.md");
  const task = taskIdFrom(queued.out);
  await at.ofs("resume", task);
  expect(payloadOf(at.events(task), "workspace.prepared")).toMatchObject({
    baseCommit: late,
  });

  const other = await at.run("Add file two", "--branch", "develop", "--detach");
  git(at.remote, "branch", "-D", "develop");
  const gone = await at.ofs("resume", taskIdFrom(other.out));
  expect(gone.code).not.toBe(0);
  expect(gone.out + gone.err).toContain("origin has no such branch any more");
}, 60_000);

it("two tasks that start together from one branch both get its newest commit", async () => {
  const at = await setup();
  const started = await Promise.all([
    at.run("Add file one", "--branch", "epic"),
    at.run("Add file two", "--branch", "epic"),
  ]);
  for (const { out } of started)
    expect(
      payloadOf(at.events(taskIdFrom(out)), "workspace.prepared"),
    ).toMatchObject({ baseCommit: at.epic });
}, 60_000);

it("a remote that does not answer leaves the branches the checkout knows, and never an older commit", async () => {
  const at = await setup();
  git(at.checkout, "fetch", "-q", "origin");
  git(at.checkout, "remote", "set-url", "origin", join(at.checkout, "nowhere"));
  const known = await at.run("Add file one", "--branch", "epic", "--detach");
  expect(known.code, known.err).toBe(0);
  const typo = await at.run("Add file one", "--branch", "epix", "--detach");
  expect(typo.code).toBe(2);
  expect(typo.err).toContain("which did not answer now");
  expect(typo.err).toContain("close to it: epic");
  const ran = await at.ofs("resume", taskIdFrom(known.out));
  expect(ran.out + ran.err).toContain("could not be fetched");
}, 60_000);

it("a task on top of another names no branch, and lands where its parent does", async () => {
  const at = await setup();
  const parent = taskIdFrom(
    (await at.run("Add file one", "--branch", "epic")).out,
  );
  const both = await at.run(
    "Add file two",
    "--onto",
    parent,
    "--branch",
    "main",
  );
  expect(both.code).toBe(2);
  expect(both.err).toContain("cannot be given together");
  expect(await at.tasks()).toHaveLength(1);

  // The parent has merged: its child goes where it went.
  at.gh.script([
    {
      match: ["pr", "view"],
      stdout: `${JSON.stringify({ number: 7, state: "MERGED", url: PR })}\n`,
    },
    openPr(8, PR),
    editsPr(PR),
  ]);
  await at.run("Add file two", "--onto", parent);
  const child =
    (await at.tasks()).map(({ id }) => id).find((id) => id !== parent) ?? "";
  const events = at.events(child);
  expect(payloadOf(events, "deliver.pull_request")).toMatchObject({
    base: "epic",
  });
  expect(await at.show(child)).toContain(
    "target branch: epic (lands on it after that task)",
  );
  // What asks whether the work reached its target looks at the same branch.
  expect(namedBase(undefined, events)).toBe("epic");
}, 60_000);

it("a child in a factory that declares a base says which branch its pull request went against", async () => {
  const at = await setup("develop");
  const parent = taskIdFrom(
    (await at.run("Add file one", "--branch", "epic")).out,
  );
  await at.run("Add file two", "--onto", parent);
  const child =
    (await at.tasks()).map(({ id }) => id).find((id) => id !== parent) ?? "";
  expect(payloadOf(at.events(child), "deliver.stack_skipped")).toMatchObject({
    base: "epic",
    reason: `the stage declares x-ofs.deliver.base, which keeps a pull request off the branch of task ${parent}, so this pull request was opened against epic as an ordinary pull request and nothing was linked`,
  });
}, 60_000);

it("close names are slips and names that hold the other, the closest first", () => {
  const names = ["main", "epic", "epic-2", "team/epic/gifts", "release"];
  expect(closeNames("Epic", names)).toEqual([
    "epic",
    "epic-2",
    "team/epic/gifts",
  ]);
  expect(closeNames("origin/epic", names)).toContain("epic");
  expect(closeNames("relaese", names)).toEqual(["release"]);
});

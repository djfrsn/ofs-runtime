// @module-tag protection
/**
 * The branch a task starts from and lands on (docs/delivery.md, "The branch of a task"): from
 * `ofs run --branch` to the landing.
 */
import { join } from "node:path";
import { expect, it } from "vitest";
import { closeNames } from "../../src/registry/remote-branch.js";
import { namedBase } from "../../src/runtime/target-branch.js";
import { git } from "../helpers/delivery.js";
import { editsPr, openPr } from "../helpers/fake-gh.js";
import { gateIdFrom, taskIdFrom, useTemp } from "./helpers.js";
import { branchSetup, payloadOf, PR } from "./task-branch-kit.js";

const temp = useTemp();
const setup = (base?: string) => branchSetup(temp, base);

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

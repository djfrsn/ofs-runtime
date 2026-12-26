// @module-tag data
/**
 * What the page of a task is told beside its stages, over tasks the scripted agent ran: the summary
 * a completed one ended with, what slowed its agents down, the output of an attempt whose check
 * failed, the place of a queued one, and the factory's files that changed under one that goes on.
 */
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { type FakeRule, reply } from "../../src/exec/fake-agent.js";
import { registerFactory } from "../../src/registry/registry.js";
import type { TaskResponse } from "../../src/ui/server/api-types.js";
import type { TaskFactoryChangeResponse } from "../../src/ui/server/api/factory-change-types.js";
import { PERSON, room } from "../app/act-helpers.js";
import {
  cli,
  fakeDrivers,
  gateIdFrom,
  personEnv,
  taskIdFrom,
  useTemp,
  writeFactory,
} from "../runtime/helpers.js";

const temp = useTemp();

const COMPLAINT = {
  what: "The install failed twice",
  how: "npm ci in a new worktree",
  cost: "9 minutes",
};
/** Longer than the 240 characters an attempt keeps of it. */
const SUMMARY = `The index is built at night.\n\n- ${"A long reason. ".repeat(30).trim()}`;

const report = (complaints?: (typeof COMPLAINT)[]): FakeRule => ({
  kind: "stage",
  stage: "report",
  reply: {
    result: {
      status: "done",
      outputs: { summary: SUMMARY },
      ...(complaints && { complaints }),
    },
  },
});

/** The first attempt writes no `change.txt`, so its check fails. */
const implement: FakeRule = {
  kind: "stage",
  stage: "implement",
  reply: (turn) =>
    reply.done(
      { summary: "The index is written." },
      (turn.meta.attempt ?? 1) > 1 ? { files: { "change.txt": "x\n" } } : {},
    ),
};

const WORKER = "workers/implementer/worker.md";

function edit(dir: string, path: string, from: string, to: string) {
  const file = join(dir, path);
  writeFileSync(file, readFileSync(file, "utf8").replace(from, to));
}

async function shop(
  rules: FakeRule[] = [implement, report()],
  prepare: (dir: string) => void = () => {},
) {
  const home = temp("told-home");
  const dir = writeFactory(temp("told"), { name: "shop", repositories: [] });
  prepare(dir);
  await registerFactory(dir, { env: personEnv({ OFS_HOME: home }) });
  const { factory: driverFactory } = fakeDrivers(rules);
  const ofs = async (...args: string[]) => {
    const ran = await cli(args, { home, env: PERSON, driverFactory });
    expect(ran.code, ran.err).toBe(0);
    return ran.out;
  };
  const read = async <Answer>(path: string): Promise<Answer> => {
    const got = await (await room(home)).get(path);
    expect(got.status, got.body).toBe(200);
    return JSON.parse(got.body);
  };
  return {
    dir,
    ofs,
    read,
    run: (request: string, ...more: string[]) =>
      ofs("run", request, "--factory", "shop", ...more),
    task: async (id: string) =>
      (await read<TaskResponse>(`/api/task/${id}`)).task,
  };
}

it("a completed task has the whole summary of the last stage that wrote one, and its complaints", async () => {
  const s = await shop([implement, report([COMPLAINT])]);
  const out = await s.run("build the index");
  const id = taskIdFrom(out);
  // It goes on, so what its first stage wrote is not what it came to.
  expect(await s.task(id)).not.toHaveProperty("summary");
  await s.ofs("answer", gateIdFrom(out), "approve");
  const { summary, complaints } = await s.task(id);
  expect(summary).toMatchObject({ stage: "report", text: SUMMARY });
  expect(complaints).toEqual([
    { id: expect.any(String), stage: "report", ...COMPLAINT },
  ]);
});

it("a task whose agents had nothing to complain about has no list of complaints", async () => {
  const s = await shop();
  const id = taskIdFrom(await s.run("build the index"));
  expect(await s.task(id)).not.toHaveProperty("complaints");
});

it("an attempt whose check failed names the event that keeps what the check printed", async () => {
  const s = await shop();
  const id = taskIdFrom(await s.run("build the index"));
  const [first, second] =
    (await s.task(id)).stageVisits[0]?.attempts?.map(({ check }) => check) ??
    [];
  expect(first?.name).toBe("change-file");
  expect(second).toBeUndefined();
  const { event } = await s.read<{ event: { type: string } }>(
    `/api/task/${id}/event/${first?.event}`,
  );
  expect(event).toMatchObject({
    type: "check.ran",
    payload: { name: "change-file", passed: false, output: {} },
  });
});

it("a queued task has its place among the queued ones of its factory, and which goes first", async () => {
  const s = await shop();
  const first = taskIdFrom(await s.run("The first of them", "--detach"));
  const second = taskIdFrom(await s.run("The second of them", "--detach"));
  expect((await s.task(first)).queue).toEqual({ position: 1, of: 2 });
  expect((await s.task(second)).queue).toMatchObject({
    position: 2,
    of: 2,
    first: { id: first, title: "The first of them" },
  });
  const runs = taskIdFrom(await s.run("One that waits at its gate"));
  expect(await s.task(runs)).not.toHaveProperty("queue");
});

it("a queued task has no place while the lanes of the factory's queue decide whose turn it is", async () => {
  const s = await shop();
  const id = taskIdFrom(await s.run("Started by hand", "--detach"));
  const queue = (...args: string[]) =>
    s.ofs("queue", ...args, "--factory", "shop");
  await queue("lane", "add", "Pages");
  // A lane with nothing in it decides nothing.
  expect((await s.task(id)).queue).toEqual({ position: 1, of: 1 });
  await queue("add", "PAGE-1", "--title", "A page", "--lane", "Pages");
  expect(await s.task(id)).not.toHaveProperty("queue");
});

it("a task on older files is told which changed, with what they said and say, until it is moved", async () => {
  const s = await shop();
  const id = taskIdFrom(await s.run("build the index"));
  const change = () =>
    s.read<TaskFactoryChangeResponse>(`/api/task/${id}/factory-change`);
  expect(await change()).toEqual({ files: [] });

  edit(
    s.dir,
    "factory.yaml",
    "Report what was done.",
    "Report it in one line.",
  );
  edit(s.dir, WORKER, "You implement", "You carefully make");
  const { files } = await change();
  expect(files.map(({ path }) => path)).toEqual(["factory.yaml", WORKER]);
  const [factory, worker] = files;
  expect(factory?.before).toContain("prompt: Report what was done.");
  expect(factory?.after).toContain("prompt: Report it in one line.");
  expect(worker?.before).toContain("You implement changes.");
  expect(worker?.after).toContain("You carefully make changes.");
  expect(JSON.stringify(files)).not.toContain(s.dir);

  await s.ofs("accept", id, "--no-run");
  expect(await change()).toEqual({ files: [] });
});

it("a prompt in a file of its own is that file, and a script the commands run is only named", async () => {
  const script = "check.sh";
  const s = await shop([implement, report()], (dir) => {
    writeFileSync(join(dir, "report.md"), "Say what was done.\n");
    writeFileSync(join(dir, script), "test -f change.txt\n");
    const prompt = "prompt: Report what was done.";
    edit(dir, "factory.yaml", prompt, "prompt: { file: report.md }");
    const run = "run: test -f change.txt";
    edit(dir, "factory.yaml", run, `run: sh ${join(dir, script)}`);
    writeFileSync(join(dir, "old.sh"), "true\n");
  });
  const id = taskIdFrom(await s.run("build the index"));
  edit(s.dir, "report.md", "Say what", "Say in one line what");
  edit(s.dir, script, "test -f", "test -s");
  rmSync(join(s.dir, "old.sh"));
  writeFileSync(join(s.dir, "new.sh"), "true\n");
  const { files } = await s.read<TaskFactoryChangeResponse>(
    `/api/task/${id}/factory-change`,
  );
  expect(files).toEqual([
    { path: script, kind: "changed" },
    { path: "new.sh", kind: "added" },
    { path: "old.sh", kind: "removed" },
    {
      path: "report.md",
      kind: "changed",
      before: "Say what was done.\n",
      after: "Say in one line what was done.\n",
    },
  ]);
});

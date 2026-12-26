// @module-tag data
/**
 * How this repository's own factory puts a release of the runtime itself to work (docs/deploying.md, "This
 * repository's own factory"): the deploy stages, the automation and `factory/deploy/` as they are in the
 * repository, on a scratch home with builds that differ (`deploy-kit.ts`). The runner, the control room and
 * the process outside them are real processes, since that they are replaced is what is tested. Nothing waits
 * for a time but the last two tests, whose limits are the keeper's own.
 */
import { DatabaseSync } from "node:sqlite";
import {
  existsSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { http } from "../ui/helpers.js";
import { fileWritten } from "../harness/fixtures/mock-until.js";
import { git } from "../helpers/delivery.js";
import { machine } from "./deploy-kit.js";
import { present, useTemp } from "./helpers.js";

const temp = useTemp("file");
type Machine = Awaited<ReturnType<typeof machine>>;

/**
 * Asks the control room, each time on a connection of its own: one that was kept from before may lead to the
 * server that was replaced since.
 */
const page = (at: Machine) =>
  http(at.port, "/api/tasks", { headers: { Connection: "close" } });

/** One whole version: the link, the checkout, the runner and the page. */
async function runsWhole(at: Machine, release: string) {
  expect(at.runs()).toBe(release);
  expect(at.head()).toBe(release);
  const status: unknown = JSON.parse(at.ok("status", "--json"));
  expect(status).toMatchObject({ alive: true, version: release.slice(1) });
  expect((await page(at)).status).toBe(200);
}

/** The version of the store's form in a home, or in a copy of its saved data. */
function formOf(root: string): number {
  const [id] = readdirSync(join(root, "factories"));
  const file = join(root, "factories", present(id, "a factory"), "state.db");
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    const row = db.prepare("SELECT version FROM schema_version").get();
    return Number(present(row, "the version of the store")["version"]);
  } finally {
    db.close();
  }
}

/** Every turn of the task was asked for once, and ended. */
function turnedOnce(at: Machine, id: string) {
  const types = at.log(id).map(({ type }) => type);
  expect(types.filter((type) => type === "turn.started")).toHaveLength(1);
  expect(types.filter((type) => type === "turn.completed")).toHaveLength(1);
}

async function started(at: Machine) {
  const keep = at.keep("v0.1.0");
  await keep.up();
  const repository = `gigabrain-os/ofs-runtime=${at.checkout}`;
  at.ok("register", join(at.checkout, "factory"), "--checkout", repository);
  return keep;
}

// `keep.mjs` reads the processes of the machine with `ps` (docs/deploying.md).
const onPosix = describe.skipIf(process.platform === "win32");
// Beside each other, each on a machine of its own.
onPosix("the automation deploys", { concurrent: true }, () => {
  it("AC4, AC7: moves everything to a healthy release while a turn goes on, and new work does not wait for it", async () => {
    const at = await machine();
    const keep = await started(at);
    await runsWhole(at, "v0.1.0");
    const long = at.work("Long", true);
    await long.asked();

    at.release("v0.2.0", { swaps: true });
    // A person's own change in the factory's checkout is not lost: the move waits for it.
    const file = join(at.checkout, "package.json");
    const was = readFileSync(file, "utf8");
    writeFileSync(file, `${was}\n`);
    const deploy = await at.deploy("v0.2.0");
    const waits =
      "the factory's checkout has changes that are not committed (M package.json)";
    await at.until(() => at.ok("show", deploy).includes(waits) || undefined);
    expect(at.runs()).toBe("v0.1.0");
    // So does a file that git does not know, where the release adds a folder.
    const own = join(at.checkout, "new");
    writeFileSync(own, "a person's own");
    writeFileSync(file, was);
    const unknown = "the factory's checkout has a file new that git does not";
    await at.until(() => at.ok("show", deploy).includes(unknown) || undefined);
    expect(at.runs()).toBe("v0.1.0");
    expect(readFileSync(own, "utf8")).toBe("a person's own");
    rmSync(own);
    expect(await at.has(deploy), keep.out()).toBe("completed");
    await runsWhole(at, "v0.2.0");
    // What the release itself made of a file and of a folder is nobody's change.
    expect(readFileSync(join(at.checkout, "one", "in"), "utf8")).toBe(
      "in a folder",
    );
    expect(readFileSync(join(at.checkout, "two"), "utf8")).toBe("a file");
    expect(at.saved("checkout")).toEqual([]);
    const said = at.page(deploy);
    expect(said).toContain("# v0.2.0 replaced v0.1.0");
    expect(said).toContain(
      "The health check of v0.2.0 said: the runner is of v0.2.0",
    );
    expect(said).toContain("It did not go back.");

    // The long turn is still under way in the old version, and other work goes on in the new one.
    const other = at.work("Other");
    expect(await at.has(other.id)).toBe("completed");
    expect(await at.has(long.id, "running", "completed")).toBe("running");
    long.go();
    expect(await at.has(long.id)).toBe("completed");
    turnedOnce(at, long.id);

    // A runner that is killed is started again, of the same version.
    const pid = /"pid": *(\d+)/.exec(at.ok("status", "--json"))?.[1];
    process.kill(Number(present(pid, "the runner's process")), "SIGKILL");
    await keep.said(/the runner ended \(ended by SIGKILL\) and is started/);
    await at.until(
      () => at.ok("status", "--json").includes('"alive": true') || undefined,
    );
    await runsWhole(at, "v0.2.0");

    keep.end();
    expect(await keep.exited, keep.out()).toBe(0);
    expect(await page(at).catch(() => "gone")).toBe("gone");
  }, 180_000);

  it("AC2, AC3: goes back from a release that does not start and from one whose health check fails, with one repair each", async () => {
    const at = await machine();
    const keep = await started(at);
    for (const [release, differs, failed] of [
      ["v0.2.0", { broken: true }, "its runner did not start"],
      ["v0.3.0", { ill: true }, "failed: Error: this release is ill"],
    ] as const) {
      at.release(release, differs);
      const deploy = await at.deploy(release);
      expect(await at.has(deploy), keep.out()).toBe("completed");
      await runsWhole(at, "v0.1.0");
      const written = at.page(deploy);
      expect(written).toContain(`# ${release} failed, and v0.1.0 runs`);
      expect(written).toContain(failed);
      const repairs = at
        .tasks()
        .filter(({ ticket }) => ticket === `repair-${release}`);
      expect(repairs).toHaveLength(1);
      expect(repairs[0]?.name).toBe(`Repair ${release}`);
      const request = at.ok("show", present(repairs[0], "it").id, "--json");
      expect(request).toContain(failed);

      // The automation looks again, and starts nothing for it.
      const before = keep.out().length;
      at.ok("triggers", "run", "deploys");
      const seen = /poll ofs-runtime\/deploys.*: 1 item, 0 new/;
      await at.until(() => seen.test(keep.out().slice(before)) || undefined);
      const again = at.tasks().filter((t) => t.name === `Deploy ${release}`);
      expect(again).toHaveLength(1);
    }
  }, 180_000);

  // Beside the criteria: a commit that nothing names would be lost with the move.
  it("AC6: waits at the very first start while the checkout is on a commit that nothing holds", async () => {
    const at = await machine();
    git(at.checkout, "checkout", "-q", "--detach");
    git(at.checkout, "commit", "-q", "--allow-empty", "-m", "a person's own");
    const own = git(at.checkout, "rev-parse", "HEAD");
    const keep = at.keep("v0.1.0");
    await keep.said(
      /v0\.1\.0 waits: .* on a commit that no branch and no tag holds/,
    );
    expect(git(at.checkout, "rev-parse", "HEAD")).toBe(own);
    git(at.checkout, "branch", "kept");
    await keep.up();
    await runsWhole(at, "v0.1.0");
    expect(git(at.checkout, "rev-parse", "kept")).toBe(own);
  }, 180_000);

  // Beside the criteria: a person who stops the machine's keeper says nothing of the release.
  it("AC6: makes the move again after Ctrl-C while the release comes up, and does not go back", async () => {
    const at = await machine();
    const keep = await started(at);
    const slow = join(temp("slow"), "hold");
    writeFileSync(slow, "");
    at.release("v0.2.0", { slow });
    const deploy = await at.deploy("v0.2.0");
    await fileWritten(`${slow}.asked`);
    keep.end();
    await keep.said(/stopping after the running steps/);
    // In a terminal Ctrl-C reaches what comes up too.
    at.interrupt("v0.2.0");
    expect(await keep.exited, keep.out()).toBe(0);
    expect(keep.out()).toContain("the next start makes it again");
    expect(keep.out()).not.toContain("did not come up");
    expect(at.runs()).toBe("v0.2.0");

    rmSync(slow);
    const next = at.keep();
    await next.up();
    expect(await at.has(deploy), next.out()).toBe("completed");
    await runsWhole(at, "v0.2.0");
    expect(at.page(deploy)).toContain("# v0.2.0 replaced v0.1.0");
  }, 180_000);
});

onPosix("a release that changes the saved data", { concurrent: true }, () => {
  it("AC5: changes the saved data only after a person's yes and a copy, and puts the copy back with the version before", async () => {
    const at = await machine();
    const keep = await started(at);
    // A command that has ended left the whole store: the runner may be making it at this moment.
    at.tasks();
    const form = formOf(at.home);
    at.release("v0.2.0", { data: true, ill: true });
    const deploy = await at.deploy("v0.2.0");
    expect(await at.has(deploy, "waiting_gate")).toBe("waiting_gate");
    expect(at.ok("show", deploy)).toContain(
      `the state store goes from format ${form} to ${form + 1}`,
    );
    await runsWhole(at, "v0.1.0");
    expect(formOf(at.home)).toBe(form);
    expect(at.saved()).toEqual([]);

    at.ok("answer", at.gate(deploy), "yes");
    expect(await at.has(deploy), keep.out()).toBe("completed");
    // It ran, its health check failed, and the data is as it was before.
    expect(keep.out()).toContain("v0.2.0 runs in place of v0.1.0");
    await runsWhole(at, "v0.1.0");
    expect(at.page(deploy)).toContain("Its health check failed");
    expect(formOf(at.home)).toBe(form);
    const [copy, ...others] = at.saved();
    expect(others).toEqual([]);
    expect(formOf(present(copy, "the copy"))).toBe(form);
  }, 180_000);

  // Beside the criteria: a copy that is put back over newer work would lose it.
  it("AC5: does not put the copy back over work that was recorded since, and says so", async () => {
    const at = await machine();
    const keep = await started(at);
    at.release("v0.2.0", { data: true, ill: true, used: true });
    const deploy = await at.deploy("v0.2.0");
    await at.has(deploy, "waiting_gate");
    at.ok("answer", at.gate(deploy), "yes");
    expect(await at.has(deploy), keep.out()).toBe("failed");
    await runsWhole(at, "v0.2.0");
    expect(keep.out()).toContain("and work was recorded since the copy");
    // In the log of the task too: with the copy put back, it would know nothing of it.
    expect(at.ok("log", deploy, "--json")).toContain("work was recorded since");
    const work = at.tasks().find(({ name }) => name === "New");
    expect(await at.has(present(work, "the new task").id)).toBe("completed");
    const repairs = at.tasks().filter((t) => t.ticket === "repair-v0.2.0");
    expect(repairs).toHaveLength(1);
  }, 180_000);

  it("AC6: one whole version runs after the machine stopped before and in the middle of the move", async () => {
    const at = await machine();
    await started(at);
    const long = at.work("Long", true);
    await long.asked();
    at.release("v0.2.0", { data: true, swaps: true });
    const deploy = await at.deploy("v0.2.0");
    await at.has(deploy, "waiting_gate");
    at.ok("answer", at.gate(deploy), "yes");
    // No new step starts until the turn ended, and the task says so.
    const waits =
      "restart on v0.2.0: no new step starts until 1 running step of v0.1.0 ended";
    await at.until(() => at.ok("show", deploy).includes(waits) || undefined);
    await at.stopAll();
    expect(at.runs()).toBe("v0.1.0");
    expect(at.head()).toBe("v0.1.0");

    // The next start goes on with the move, and is stopped between the version and its files.
    long.go();
    at.hold.put();
    at.keep();
    await at.hold.asked();
    await at.stopAll();
    expect(at.runs()).toBe("v0.2.0");
    expect(at.head()).toBe("v0.1.0");
    // What a git that was cut off leaves.
    writeFileSync(join(at.checkout, ".git", "index.lock"), "");
    // What a person changed meanwhile is of neither version, and is not lost.
    const file = join(at.checkout, "package.json");
    writeFileSync(file, "a person's own");
    // Where the release adds a folder.
    writeFileSync(join(at.checkout, "new"), "a person's new");
    at.hold.away();

    const keep = at.keep();
    await keep.up();
    expect(await at.has(deploy), keep.out()).toBe("completed");
    await runsWhole(at, "v0.2.0");
    expect(existsSync(join(at.checkout, ".git", "index.lock"))).toBe(false);
    expect(at.page(deploy)).toContain("# v0.2.0 replaced v0.1.0");
    expect(await at.has(long.id)).toBe("completed");
    expect(readFileSync(file, "utf8")).toContain('"version":"0.2.0"');
    const [aside, ...others] = at.saved("checkout");
    expect(others).toEqual([]);
    const kept = (name: string) =>
      readFileSync(join(present(aside, "the files aside"), name), "utf8");
    expect(kept("package.json")).toBe("a person's own");
    expect(kept("new")).toBe("a person's new");
    expect(readFileSync(join(at.checkout, "new", "in"), "utf8")).toBe(
      "in a folder",
    );
    expect(at.ok("log", deploy, "--json")).toContain(
      "The checkout held files that are of neither version (package.json, new)",
    );
  }, 180_000);
});

onPosix("a long turn before a restart", { concurrent: true }, () => {
  it("AC4, AC5: lets work go on when a long turn holds up a restart, and tries again", async () => {
    const at = await machine({
      KEEP_STOP_SECONDS: "2",
      KEEP_AGAIN_SECONDS: "3",
    });
    const keep = await started(at);
    const long = at.work("Long", true);
    await long.asked();
    at.release("v0.2.0", { data: true });
    const deploy = await at.deploy("v0.2.0");
    await at.has(deploy, "waiting_gate");
    at.ok("answer", at.gate(deploy), "yes");
    await keep.said(/v0\.1\.0 goes on, and v0\.2\.0 is tried again at/);
    const other = at.work("Other");
    expect(await at.has(other.id), keep.out()).toBe("completed");
    expect(at.runs()).toBe("v0.1.0");

    // A person changes a file of the checkout while the move waits: it is not overwritten.
    const file = join(at.checkout, "package.json");
    const was = readFileSync(file, "utf8");
    writeFileSync(file, "a person's own");
    long.go();
    expect(await at.has(long.id)).toBe("completed");
    turnedOnce(at, long.id);
    const waits =
      "v0.2.0 waits: the factory's checkout has changes that are not committed (M package.json)";
    await at.until(() => at.ok("show", deploy).includes(waits) || undefined);
    expect(at.runs()).toBe("v0.1.0");
    expect(readFileSync(file, "utf8")).toBe("a person's own");

    writeFileSync(file, was);
    expect(await at.has(deploy), keep.out()).toBe("completed");
    await runsWhole(at, "v0.2.0");
    expect(at.saved("checkout")).toEqual([]);
  }, 180_000);

  it("AC4: ends the wait for a long turn when the deploy is cancelled, and the old version goes on", async () => {
    const at = await machine();
    const keep = await started(at);
    const long = at.work("Long", true);
    await long.asked();
    at.release("v0.2.0", { data: true });
    const deploy = await at.deploy("v0.2.0");
    await at.has(deploy, "waiting_gate");
    at.ok("answer", at.gate(deploy), "yes");
    const waits = "no new step starts until 1 running step of v0.1.0 ended";
    await at.until(() => at.ok("show", deploy).includes(waits) || undefined);
    at.ok("cancel", deploy);
    await keep.said(/has ended: v0\.2\.0 was not put to work/);
    const other = at.work("Other");
    expect(await at.has(other.id), keep.out()).toBe("completed");
    await runsWhole(at, "v0.1.0");
    expect(await at.has(long.id, "running", "completed")).toBe("running");
    long.go();
    expect(await at.has(long.id)).toBe("completed");
    turnedOnce(at, long.id);
  }, 180_000);
});

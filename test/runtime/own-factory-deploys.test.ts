// @module-tag data
/**
 * How this repository's own factory puts a release of the runtime itself to work (docs/deploying.md, "This
 * repository's own factory"): the deploy stages, the automation and `factory/deploy/` as they are in the
 * repository, on a scratch home with builds that differ (`deploy-kit.ts`). The runner, the control room and
 * the process outside them are real processes, since that they are replaced is what is tested. Nothing waits
 * for a time. A release that changes the saved data is in `own-factory-deploys-data.test.ts`, a long turn
 * before a restart in `own-factory-deploys-long.test.ts`: a file is what a runner of CI gets.
 */
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { fileWritten } from "../harness/fixtures/mock-until.js";
import { git } from "../helpers/delivery.js";
import { page, runsWhole, started, turnedOnce } from "./deploy-checks.js";
import { machine } from "./deploy-kit.js";
import { present, useTemp } from "./helpers.js";

const temp = useTemp("file");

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

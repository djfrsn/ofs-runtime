// @module-tag data
/**
 * A long turn that is under way when this repository's own factory restarts the runner on a new release
 * (docs/deploying.md, "This repository's own factory"), on the machine of `deploy-kit.ts`. The first test
 * waits for limits of the keeper's own. The other releases are in `own-factory-deploys.test.ts`.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { runsWhole, started, turnedOnce } from "./deploy-checks.js";
import { machine } from "./deploy-kit.js";

// `keep.mjs` reads the processes of the machine with `ps` (docs/deploying.md).
const onPosix = describe.skipIf(process.platform === "win32");
// Beside each other, each on a machine of its own.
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

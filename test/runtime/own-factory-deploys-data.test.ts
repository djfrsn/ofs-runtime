// @module-tag data
/**
 * A release of the runtime that changes the saved data, put to work by this repository's own factory
 * (docs/deploying.md, "This repository's own factory"), on the machine of `deploy-kit.ts`. The other
 * releases are in `own-factory-deploys.test.ts`.
 */
import { DatabaseSync } from "node:sqlite";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { runsWhole, started } from "./deploy-checks.js";
import { machine } from "./deploy-kit.js";
import { present } from "./helpers.js";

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

// `keep.mjs` reads the processes of the machine with `ps` (docs/deploying.md).
const onPosix = describe.skipIf(process.platform === "win32");
// Beside each other, each on a machine of its own.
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

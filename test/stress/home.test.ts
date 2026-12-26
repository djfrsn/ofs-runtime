// @module-tag ordinary
/**
 * How the scenarios talk to the runtime (stress/lib/home.mjs), against the real command: a warning
 * a command prints beside its answer does not end a scenario, and the scenarios' config causes none.
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { parse, stringify } from "yaml";
import { runCli } from "../../src/cli/program.js";
import {
  commandsOf,
  makeFactory,
  makeHome,
  queue,
  register,
} from "../../stress/lib/home.mjs";
import {
  eventsOf,
  listTasks,
  verifyProblems,
} from "../../stress/lib/tasks.mjs";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "ofs-stress-home-"));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

const plain = { name: "plain", ms: 1 };

/** The commands of a scenario on a new home with one factory. */
async function newHome() {
  const home = makeHome(dir, { parallelRuns: 1 });
  const env = {
    ...process.env,
    OFS_HOME: home,
    OFS_HUMAN_NON_INTERACTIVE: "1",
  };
  const ofs = commandsOf(runCli, { env, cwd: dir });
  await register(ofs, makeFactory(dir, plain));
  return { ofs, config: join(home, "config.yaml") };
}

describe("the home of a scenario", () => {
  it("causes no warning", async () => {
    const { ofs } = await newHome();
    const { code, err } = await ofs.run("tasks", "--json");
    expect({ code, err }).toEqual({ code: 0, err: "" });
  });
});

describe("a command that warns", () => {
  it("is still read, and its warning is quoted when it fails", async () => {
    const { ofs, config } = await newHome();
    const settings = parse(readFileSync(config, "utf8"));
    settings.adapters.mock.capabilities.hooks = [];
    writeFileSync(config, stringify(settings));
    const warning = "adapters.mock.capabilities.hooks does nothing now";
    expect((await ofs.run("tasks", "--json")).err).toContain(warning);

    const task = await queue(ofs, "plain", "a task");
    expect(await listTasks(ofs, [plain])).toMatchObject([{ id: task }]);
    expect(await eventsOf(ofs, task)).not.toEqual([]);
    expect(await verifyProblems(ofs, [plain])).toEqual([]);
    // A task that did not fail is not retried.
    await expect(ofs.must("retry", task)).rejects.toThrow(warning);
  });
});

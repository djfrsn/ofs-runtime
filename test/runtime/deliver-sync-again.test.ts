/**
 * `x-ofs.deliver.sync` end to end, beyond one delivery (docs/delivery.md): a pull request updated
 * a second time after the target moved again, a fetch that fails, and a restart after the sync's
 * step. The first delivery's cases are in `deliver-sync.test.ts`.
 */
import { mkdirSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { readConfig, writeConfig } from "../../src/registry/config.js";
import { openRuntime } from "../../src/runtime/runtime.js";
import { git } from "../helpers/delivery.js";
import {
  checked,
  FEATURE,
  logOf,
  pushed,
  runTask,
  setup,
  type Setup,
  syncs,
} from "./deliver-sync-setup.js";
import { cli, parseJson, present, useTemp } from "./helpers.js";

const temp = useTemp();

/** What git writes of a process it started (`GIT_TRACE2_EVENT`). */
const Traced = z.looseObject({
  event: z.string(),
  sid: z.string(),
  argv: z.array(z.string()).optional(),
});

/** Has every git of the runtime's commands write into a folder; reads how many were started. */
function countGit(s: Setup): (word?: string) => number {
  const trace = join(temp("trace"), "git");
  mkdirSync(trace);
  s.gh.env["GIT_TRACE2_EVENT"] = trace;
  const env = { OFS_HOME: s.home };
  const config = readConfig(env);
  config.commands.env.pass.push("GIT_TRACE2_EVENT");
  writeConfig(config, env);
  return (word) =>
    readdirSync(trace)
      .flatMap((file) => readFileSync(join(trace, file), "utf8").split("\n"))
      .filter((line) => line !== "")
      .map((line) => parseJson(Traced, line))
      // A process git itself started has the id of its parent before its own.
      .filter((e) => e.event === "start" && !e.sid.includes("/"))
      .filter((e) => word === undefined || e.argv?.includes(word)).length;
}

describe("a delivery that syncs, again", () => {
  it("updates the pull request a second time after the target moved again", async () => {
    let first = "";
    let second = "";
    const s = await setup(temp, {
      files: FEATURE,
      implement: { 1: () => (first = s.moveMain({ "a.txt": "a\n" })) },
      again: (visit) => visit === 1,
      verify: { 1: () => (second = s.moveMain({ "b.txt": "b\n" })) },
    });
    const started = countGit(s);
    const id = await runTask(s);
    const events = logOf(s, id);
    // Nobody intervened: nothing is noticed, and looking for it costs no call of gh and no process
    // of git. Of all launches, the count may fall and not rise; the other two were the same before
    // the runtime noticed anything.
    expect(events.some((e) => e.type === "task.intervened")).toBe(false);
    expect(s.gh.calls().map((c) => c.args[1])).toEqual([
      "list",
      "create",
      "list",
      "edit",
    ]);
    expect([started(), started("fetch"), started("rev-list")]).toEqual([
      47, 4, 0,
    ]);
    const all = syncs(events);
    expect(all.map((p) => [p.outcome, p.target])).toEqual([
      ["merged", first],
      ["merged", second],
    ]);
    // The second merge sits on the first: the commits delivered before keep their ids.
    expect(all[1]?.head).toBe(all[0]?.merged);
    expect(pushed(events)).toEqual([all[0]?.merged, all[1]?.merged]);
    expect(checked(events)).toEqual([all[0]?.merged, all[1]?.merged]);
    const actions = events.flatMap((e) =>
      e.type === "deliver.pull_request" ? [e.payload.action] : [],
    );
    expect(actions).toEqual(["opened", "updated"]);
  });

  it("delivers as before when the fetch fails, and says the sync did not happen", async () => {
    const s = await setup(temp, {
      files: FEATURE,
      implement: {
        1: () => {
          // Fetching from a path that is gone fails; the push still reaches the remote.
          git(s.checkout, "remote", "set-url", "--push", "origin", s.remote);
          const gone = join(temp("gone"), "nowhere.git");
          git(s.checkout, "remote", "set-url", "origin", gone);
        },
      },
    });
    const id = await runTask(s);
    const events = logOf(s, id);
    const [sync] = syncs(events);
    expect(sync?.outcome).toBe("failed");
    expect(sync?.reason).toContain(
      "the fetch of main from the remote origin failed",
    );
    expect(sync?.reason).not.toContain("nowhere");
    // The last look before the push failed too, and says so: the delivery went on without it.
    expect(syncs(events).map((p) => [p.outcome, p.recheck])).toEqual([
      ["failed", undefined],
      ["failed", true],
    ]);
    expect(pushed(events)).toEqual([sync?.head]);
    expect(checked(events)).toEqual([sync?.head]);
    const log = await cli(["log", id], s.opts);
    expect(log.out).toContain("target not synced:");
  });

  it("a restart after the sync's step repeats the check on the merge, and syncs no second time", async () => {
    let target = "";
    const s = await setup(temp, {
      files: FEATURE,
      implement: { 1: () => (target = s.moveMain({ "other.txt": "o\n" })) },
    });
    const env = { ...process.env, ...s.gh.env, OFS_HOME: s.home };
    const runtime = openRuntime({ env, driverFactory: s.drivers.factory });
    let id: string;
    try {
      const prepared = await runtime.prepare(
        present(readConfig(env).factories[0], "registered factory"),
      );
      id = prepared.executor.createTask("Add the feature.").id;
      prepared.onStep(({ step }) => {
        if (step === "deliver.synced")
          throw new Error("the runner died after the sync");
      });
      await expect(prepared.executor.run(id)).rejects.toThrow(
        "the runner died after the sync",
      );
    } finally {
      await runtime.close();
    }
    // The merge is made and recorded; the branch is not moved to it yet and no check has run.
    const [made] = syncs(logOf(s, id));
    expect(made).toMatchObject({ outcome: "merged", target });
    expect(git(s.checkout, "rev-parse", `refs/heads/ofs/${id}`)).toBe(
      made?.head,
    );
    expect(s.checks()).toEqual([]);
    // What is repeated: the move of the branch to the merge the event names, and the check.
    const resumed = await cli(["resume", id], s.opts);
    expect(resumed.code, resumed.err).toBe(0);
    const events = logOf(s, id);
    const all = syncs(events);
    expect(all).toEqual([made]);
    expect(checked(events)).toEqual([all[0]?.merged]);
    expect(pushed(events)).toEqual([all[0]?.merged]);
  });
});

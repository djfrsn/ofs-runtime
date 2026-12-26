// @module-tag protection
/**
 * What the agents of a benchmark may read: not the exam in the factory's folder, nor the later
 * history in the checkouts of the machine, nor what earlier trials kept.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { FakeAgent, reply } from "../../src/exec/fake-agent.js";
import { evaluatePermission } from "../../src/harness/permissions-decide.js";
import { commandPaths } from "../../src/harness/permissions-paths.js";
import type { PermissionPolicy } from "../../src/harness/permissions.js";
import { benchPaths, trialDir } from "../../src/measure/paths.js";
import { runtimeMeasureDeps } from "../../src/runtime/measure.js";
import { cli, personEnv, useTemp, writeFactory } from "../runtime/helpers.js";

const temp = useTemp();

it("refuses a trial's agent the exam, the checkouts and what trials kept, and a judge only as before", async () => {
  const home = temp("home");
  const checkout = temp("checkout");
  const root = writeFactory(temp("factory"), {
    name: "exam-factory",
    repositories: [],
  });
  expect((await cli(["register", root], { home })).code).toBe(0);
  const env = personEnv({ OFS_HOME: home });
  const policies: PermissionPolicy[] = [];
  const deps = runtimeMeasureDeps({
    env,
    driverFactory: (context) => {
      policies.push(context.policy);
      return new FakeAgent(() => reply.done({}));
    },
  });
  const config = join(home, "config.yaml");
  writeFileSync(
    config,
    `${readFileSync(config, "utf8").replace(/^checkouts:.*\n/m, "")}\ncheckouts:\n  example/shop: ${JSON.stringify(checkout)}\n`,
  );

  const factory = await deps.openFactory("exam-factory");
  try {
    policies.length = 0;
    const purpose = { kind: "trial", configuration: "a" } as const;
    factory.createDriver({ ...purpose, hiddenFiles: true });
    factory.createDriver({ ...purpose, hiddenFiles: false });
    factory.createDriver({ kind: "judge" });
    const [trial, open, judge] = policies;
    if (trial === undefined || open === undefined || judge === undefined)
      throw new Error("no policy");
    const bench = benchPaths(factory.factory, env);
    const workspace = join(trialDir(bench, "b-abcd", 2), "agent", "shop");
    mkdirSync(workspace, { recursive: true });
    const read = (policy: PermissionPolicy, path: string) =>
      evaluatePermission(policy, {
        kind: "read",
        title: "Read",
        paths: [path],
        workspace,
      }).action;
    const run = (policy: PermissionPolicy, command: string) =>
      evaluatePermission(policy, {
        kind: "execute",
        title: command,
        command,
        paths: commandPaths(command),
        workspace,
      }).action;

    const exam = join(root, "benchmarks", "core", "exam", "a.test.ts");
    expect(read(trial, exam)).toBe("deny");
    expect(run(trial, `cat ${exam}`)).toBe("deny");
    expect(run(trial, `git -C ${checkout} log --all`)).toBe("deny");
    expect(run(trial, `git fetch ${checkout}`)).toBe("deny");
    // What the trial before it kept, and a copy a killed runner left.
    expect(
      read(trial, join(bench.dir, "runs/b-abcd/trials/trial-1/exam.txt")),
    ).toBe("deny");
    expect(read(trial, join(trialDir(bench, "b-abcd", 1), "exam", "x"))).toBe(
      "deny",
    );
    // Without hidden files the factory's folder is as it was, and the later history is still kept.
    const tool = `node ${join(root, "tools", "lint.mjs")}`;
    expect(run(open, tool)).toBe(run(judge, tool));
    expect(read(open, exam)).toBe(read(judge, exam));
    expect(run(trial, tool)).toBe("deny");
    expect(run(open, `git -C ${checkout} log --all`)).toBe("deny");
    // Its own copy is its own.
    expect(read(trial, join(workspace, "a.ts"))).toBe("allow");
    expect(run(trial, "npm test")).toBe(run(judge, "npm test"));
    // The rule is for trials: a judge's policy is the factory's.
    expect(judge.rules).toHaveLength(trial.rules.length - 1);
  } finally {
    await factory.close();
  }
});

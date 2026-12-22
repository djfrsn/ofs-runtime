/**
 * The role that writes code is `implementer` in the machine config, and `worker` is its older
 * name (docs/config.md, D-names-1): either key maps it, whichever name a factory's worker
 * declares, and two different values are refused. The fake agent plays the agents.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { stringify } from "yaml";
import { MachineConfigError, readConfig } from "../../src/registry/config.js";
import { cli, fakeDrivers, useTemp } from "../runtime/helpers.js";
import { registered, reviewRules } from "./helpers.js";
import { ANTHROPIC_ONLY } from "./machines.js";

const temp = useTemp();

const { reviewer } = ANTHROPIC_ONLY;
const CODEX = { adapter: "codex", model: "gpt-6.1-sol" };

describe("the role of the implementer in the machine config", () => {
  it.each([
    ["implementer", "worker"],
    ["implementer", "implementer"],
    ["worker", "worker"],
    ["worker", "implementer"],
  ])(
    "roles.%s gives its adapter and model to a worker with x-role: %s",
    async (key, declared) => {
      const { home, repo } = await registered(
        temp,
        { reviewer, [key]: CODEX },
        { implementerRole: declared },
      );
      const drivers = fakeDrivers(reviewRules());
      const run = await cli(["run", "Add a greet function."], {
        home,
        cwd: repo,
        driverFactory: drivers.factory,
      });
      expect(run.code, run.err).toBe(0);
      const harnesses = drivers
        .calls()
        .filter((c) => c.meta.stage === "implement")
        .map((c) => c.worker.harness);
      expect(harnesses).toEqual([
        expect.objectContaining({ type: CODEX.adapter, model: CODEX.model }),
      ]);
      // `ofs register` wrote the file again: the person's key is the one it has.
      const other = key === "worker" ? "implementer" : "worker";
      const written = readFileSync(join(home, "config.yaml"), "utf8");
      expect(written).toContain(`  ${key}:\n`);
      expect(written).not.toContain(`  ${other}:\n`);
    },
  );

  it("refuses both keys with different values, naming both, and takes them when they are equal", () => {
    const home = temp("home");
    const write = (roles: Record<string, typeof CODEX>) =>
      writeFileSync(join(home, "config.yaml"), stringify({ roles }));
    const env = { OFS_HOME: home };

    write({ implementer: CODEX, worker: ANTHROPIC_ONLY.worker });
    expect(() => readConfig(env)).toThrow(MachineConfigError);
    expect(() => readConfig(env)).toThrow(
      /`roles\.implementer` and `roles\.worker`/,
    );

    write({ implementer: CODEX, worker: { ...CODEX } });
    expect(readConfig(env).roles).toEqual({
      implementer: CODEX,
      worker: CODEX,
    });
  });
});

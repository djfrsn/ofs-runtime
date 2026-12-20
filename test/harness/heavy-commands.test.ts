/**
 * `x-ofs.heavyCommands`: the commands a factory calls heavy for its own agents. The policy
 * refuses each one run bare and tells the agent to run it through `ofs check-slot`. What counts
 * as going through it is read strictly: each command of the line on its own, and only a call
 * that takes a slot of that entry's own queue. Anything the factory did not name is left alone
 * (docs/harness.md).
 */
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { factoryPermissionPolicy } from "../../src/harness/factory-policy.js";
import {
  commandPaths,
  evaluatePermission,
  type PermissionPolicy,
  type PermissionQuery,
} from "../../src/harness/permissions.js";
import { validateFactory } from "../../src/load/index.js";
import type { EffectiveFactory, JsonObject } from "../../src/model/types.js";
import { makeFactory } from "../exec/helpers.js";

const WORKSPACE = "/tmp/ofs-heavy-commands-workspace";

function policyOf(factory: EffectiveFactory): PermissionPolicy {
  const built = factoryPermissionPolicy({
    factory,
    machine: undefined,
    env: { OFS_HOME: "/tmp/ofs-heavy-commands-home" },
  });
  expect(built.diagnostics.filter((d) => d.severity === "error")).toEqual([]);
  return built.policy;
}

/** The policy's answer for one command line, and the reason it gives. */
interface Answer {
  action: string;
  reason: string;
}

function exec(policy: PermissionPolicy, command: string): Answer {
  const query: PermissionQuery = {
    kind: "execute",
    title: command,
    command,
    paths: commandPaths(command),
    workspace: WORKSPACE,
  };
  const decided = evaluatePermission(policy, query);
  return { action: decided.action, reason: decided.reason };
}

/** A factory whose only `x-ofs` is the one under test. */
function factoryWith(x: JsonObject): EffectiveFactory {
  return makeFactory({
    name: "heavy",
    root: "/tmp/heavy",
    workers: { foreman: { role: "foreman" } },
    blueprint: {
      worker: "foreman",
      start: "work",
      stages: { work: { worker: "foreman", to: "end" } },
    },
    x,
  });
}

describe("x-ofs.heavyCommands", () => {
  it("refuses the bare command and names the command to run instead", () => {
    const policy = policyOf(
      factoryWith({
        heavyCommands: [
          {
            commands: ["\\bnpm\\s+run\\s+check\\b"],
            reason: "the whole gate takes this machine's cores for minutes",
          },
        ],
      }),
    );
    const bare = exec(policy, "npm run check");
    expect(bare.action).toBe("deny");
    expect(bare.reason).toBe(
      "the whole gate takes this machine's cores for minutes: run it as `ofs check-slot -- <command>`, which waits for a slot of the heavy queue",
    );
    // Through `ofs check-slot` the same command is allowed.
    expect(exec(policy, "ofs check-slot -- npm run check").action).toBe(
      "allow",
    );
    expect(
      exec(policy, "npx ofs-runtime check-slot -- npm run check").action,
    ).toBe("allow");
    // Nothing the factory did not name is touched.
    expect(exec(policy, "npm run typecheck").action).toBe("allow");
  });

  it("names the queue in the command it tells the agent to run", () => {
    const policy = policyOf(
      factoryWith({
        heavyCommands: [
          { commands: ["\\bplaywright\\s+test\\b"], queue: "browser" },
        ],
      }),
    );
    const bare = exec(policy, "npx playwright test");
    expect(bare.action).toBe("deny");
    expect(bare.reason).toContain(
      "run it as `ofs check-slot --queue browser -- <command>`",
    );
    expect(
      exec(policy, "ofs check-slot --queue browser -- npx playwright test")
        .action,
    ).toBe("allow");
    expect(
      exec(policy, "ofs check-slot --queue=browser -- npx playwright test")
        .action,
    ).toBe("allow");
    // A slot of another queue is not this command's slot: the browser limit would be bypassed.
    const wrong = exec(policy, "ofs check-slot -- npx playwright test");
    expect(wrong.action).toBe("deny");
    expect(wrong.reason).toContain("--queue browser");
    expect(
      exec(policy, "ofs check-slot --queue heavy -- npx playwright test")
        .action,
    ).toBe("deny");
  });

  it("refuses a command of the default queue run in another queue's slot", () => {
    const policy = policyOf(
      factoryWith({ heavyCommands: [{ commands: ["\\bnpm\\s+test\\b"] }] }),
    );
    expect(exec(policy, "ofs check-slot -- npm test").action).toBe("allow");
    expect(
      exec(policy, "ofs check-slot --queue heavy -- npm test").action,
    ).toBe("allow");
    expect(
      exec(policy, "ofs check-slot --queue browser -- npm test").action,
    ).toBe("deny");
  });

  it("reads each command of a line on its own", () => {
    const policy = policyOf(
      factoryWith({ heavyCommands: [{ commands: ["\\bnpm\\s+test\\b"] }] }),
    );
    // The second command does not go through `ofs check-slot`, whatever the first one did.
    for (const line of [
      "ofs check-slot -- echo hi; npm test",
      "ofs check-slot -- npm test && npm test",
      "ofs check-slot -- echo hi | npm test",
    ]) {
      expect([line, exec(policy, line).action]).toEqual([line, "deny"]);
    }
    // A command that does go through it is allowed, whatever stands beside it.
    for (const line of [
      "echo hi && ofs check-slot -- npm test",
      "cd ui && ofs check-slot -- npm test",
    ]) {
      expect([line, exec(policy, line).action]).toEqual([line, "allow"]);
    }
  });

  it("reports a declaration that is not a list of command groups", () => {
    const built = factoryPermissionPolicy({
      factory: factoryWith({ heavyCommands: { commands: ["x"] } }),
      machine: undefined,
      env: {},
    });
    expect(built.diagnostics.map((d) => d.code)).toEqual([
      "x-ofs/heavy-commands-invalid",
    ]);
  });

  it("reports a pattern that is not a regular expression", () => {
    const built = factoryPermissionPolicy({
      factory: factoryWith({ heavyCommands: [{ commands: ["a(b"] }] }),
      machine: undefined,
      env: {},
    });
    expect(built.diagnostics.map((d) => d.code)).toEqual([
      "x-ofs/heavy-commands-invalid-pattern",
    ]);
    // The group with the bad pattern becomes no rule at all: nothing is half applied.
    expect(built.policy.rules.flatMap((r) => r.commands ?? [])).not.toContain(
      "a(b",
    );
  });
});

describe("this repository's own factory", () => {
  it("refuses a bare gate run and a bare full test run for its agents", async () => {
    const root = fileURLToPath(new URL("../../factory", import.meta.url));
    const { effective } = await validateFactory(root);
    expect(effective).toBeDefined();
    if (!effective) return;
    const policy = policyOf(effective);
    for (const command of [
      "npm run check",
      "cd ui && npm run check",
      "npm test",
      "npm run test",
      "npx vitest run",
      "npx vitest run --coverage",
      // The gate run goes through the queue; the test run beside it does not.
      "ofs check-slot -- npm run check && npx vitest run",
    ]) {
      expect([command, exec(policy, command).action]).toEqual([
        command,
        "deny",
      ]);
    }
    for (const command of [
      "ofs check-slot -- npm run check",
      "ofs check-slot -- npm test",
      "cd ui && ofs check-slot -- npm run check",
      "npx vitest run test/exec/store.test.ts",
      "npx vitest run --reporter=dot test/runtime/check-queue.test.ts",
      "npm run typecheck",
      "npm run pins",
    ]) {
      expect([command, exec(policy, command).action]).toEqual([
        command,
        "allow",
      ]);
    }
  });
});

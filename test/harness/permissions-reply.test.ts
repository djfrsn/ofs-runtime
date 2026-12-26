// @module-tag protection
/** What is recorded of an answered request: the reason, and the rule when one decided (AC1). */
import type { PermissionOption } from "@agentclientprotocol/sdk";
import { expect, it } from "vitest";
import { permissionAnswer } from "../../src/harness/permissions-answer.js";
import { evaluatePermission } from "../../src/harness/permissions-decide.js";
import {
  applyPolicyOverride,
  defaultPermissionPolicy,
  type PermissionQuery,
} from "../../src/harness/permissions.js";

const ONCE: PermissionOption = {
  optionId: "yes",
  name: "Allow",
  kind: "allow_once",
};
const ALWAYS: PermissionOption = {
  optionId: "always",
  name: "Always",
  kind: "allow_always",
};
const NO: PermissionOption = {
  optionId: "no",
  name: "Deny",
  kind: "reject_once",
};

it("names the rule that decided, counted from 1, and none when the default did", () => {
  expect(
    permissionAnswer({ action: "deny", reason: "no deploys", rule: 0 }, [
      ONCE,
      NO,
    ]),
  ).toEqual({
    decision: "denied",
    reason: "no deploys",
    rule: "policy:1",
    from: "runtime",
    response: { outcome: { outcome: "selected", optionId: "no" } },
  });
  expect(
    permissionAnswer({ action: "deny", reason: "nothing allows it" }, [ONCE]),
  ).toEqual({
    decision: "denied",
    reason: "nothing allows it",
    from: "runtime",
    response: { outcome: { outcome: "cancelled" } },
  });
});

it("refuses an allowed request without a one-time option, and blames no rule for it", () => {
  expect(
    permissionAnswer({ action: "allow", reason: "allowed", rule: 3 }, [
      ALWAYS,
      NO,
    ]),
  ).toEqual({
    decision: "denied",
    reason: "allowed; but the agent offered no one-time allow option",
    from: "runtime",
    response: { outcome: { outcome: "selected", optionId: "no" } },
  });
});

const deny = (command: string) => ({
  rules: [{ action: "deny", commands: [command], reason: "not here" }],
});

it("says whose rule decided: the runtime's, the machine's or the factory's", () => {
  const machine = applyPolicyOverride(
    defaultPermissionPolicy({ OFS_HOME: "/made-up/home" }),
    deny("\\bshipit\\b"),
    "config.yaml",
    "machine",
  );
  const { policy } = applyPolicyOverride(
    machine.policy,
    { default: "deny", ...deny("npm install") },
    "factory.yaml",
    "factory",
  );
  const from = (query: Pick<PermissionQuery, "kind" | "title" | "command">) =>
    permissionAnswer(
      evaluatePermission(policy, { ...query, paths: [], workspace: "/work" }),
      [ONCE, NO],
    ).from;
  const run = (command: string) =>
    from({ kind: "execute", title: command, command });
  expect(run("npm run shipit")).toBe("machine");
  expect(run("npm install left-pad")).toBe("factory");
  expect(run("git push --force")).toBe("runtime");
  // No rule matches: the default of the factory decides.
  expect(from({ kind: "unheard-of", title: "Something" })).toBe("factory");
});

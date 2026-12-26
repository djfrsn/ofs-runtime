// @module-tag protection
/** What is recorded of an answered request: the reason, and the rule when one decided (AC1). */
import type { PermissionOption } from "@agentclientprotocol/sdk";
import { expect, it } from "vitest";
import { permissionAnswer } from "../../src/harness/permissions-answer.js";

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
    response: { outcome: { outcome: "selected", optionId: "no" } },
  });
  expect(
    permissionAnswer({ action: "deny", reason: "nothing allows it" }, [ONCE]),
  ).toEqual({
    decision: "denied",
    reason: "nothing allows it",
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
    response: { outcome: { outcome: "selected", optionId: "no" } },
  });
});

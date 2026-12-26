// @module-tag protection
/**
 * The permission policy on the requests `permissions.test.ts` does not make: `/dev/null`, a tool
 * request without a tool name, and overrides that are not a mapping or carry a bad pattern in a
 * rule without commands.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  applyPolicyOverride,
  defaultPermissionPolicy,
  type PermissionPolicy,
} from "../../src/harness/permissions.js";
import { evaluatePermission } from "../../src/harness/permissions-decide.js";
import { tempDir } from "./helpers.js";

let ws: ReturnType<typeof tempDir>;
beforeEach(() => {
  ws = tempDir("policy-branches");
});
afterEach(() => ws.cleanup());

describe("where a request's paths are", () => {
  it("an edit of /dev/null counts as inside the workspace, so the default policy allows it", () => {
    expect(
      evaluatePermission(defaultPermissionPolicy(), {
        kind: "edit",
        title: "",
        paths: ["/dev/null"],
        workspace: ws.dir,
      }),
    ).toMatchObject({ action: "allow", reason: "change inside the workspace" });
  });

  it("an edit of another device file is outside the workspace and is not allowed", () => {
    expect(
      evaluatePermission(defaultPermissionPolicy(), {
        kind: "edit",
        title: "",
        paths: ["/dev/zero"],
        workspace: ws.dir,
      }).action,
    ).toBe("deny");
  });
});

describe("a rule that names tools", () => {
  const policy: PermissionPolicy = {
    default: "allow",
    rules: [{ action: "deny", tools: ["^WebFetch$"], reason: "no fetch" }],
  };

  it("a deny rule on a tool applies by the request's title when the agent gives no tool name", () => {
    expect(
      evaluatePermission(policy, {
        kind: "fetch",
        title: "WebFetch",
        paths: [],
        workspace: ws.dir,
      }),
    ).toEqual({ action: "deny", reason: "no fetch", rule: 0 });
  });

  it("the tool name wins over the title when the agent gives both", () => {
    expect(
      evaluatePermission(policy, {
        kind: "fetch",
        title: "WebFetch",
        toolName: "Read",
        paths: [],
        workspace: ws.dir,
      }).action,
    ).toBe("allow");
  });
});

describe("an override of the policy", () => {
  it("an override that is not a mapping is reported at its root and leaves the policy as it was", () => {
    const base = defaultPermissionPolicy();
    const result = applyPolicyOverride(
      base,
      "allow everything",
      "x-ofs.permissions",
    );
    expect(result.policy).toBe(base);
    expect(result.diagnostics).toHaveLength(1);
    expect(result.diagnostics[0]).toMatchObject({
      code: "permissions/invalid",
      severity: "error",
    });
    expect(result.diagnostics[0]?.message).toMatch(
      /^x-ofs\.permissions is invalid: \(root\): /,
    );
  });

  it("a bad pattern in a rule with only tools or paths is reported and leaves the policy as it was", () => {
    const base = defaultPermissionPolicy();
    const result = applyPolicyOverride(base, {
      rules: [
        { action: "deny", tools: ["("] },
        { action: "deny", paths: ["[a-"] },
      ],
    });
    expect(result.policy).toBe(base);
    expect(result.diagnostics.map((d) => d.message)).toEqual([
      "permissions rule 1 has an invalid regular expression: (",
      "permissions rule 2 has an invalid regular expression: [a-",
    ]);
  });
});

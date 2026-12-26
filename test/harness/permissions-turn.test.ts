// @module-tag protection
/**
 * The permission rules of a turn's kind (283, 284): an edge, gate or judge turn
 * reads and searches inside the workspace and nothing else; a review stage's turn does not edit,
 * delete or move; a stage's turn is left to the policy. Decided for each request by the turn in
 * flight, in front of the policy, so no override loosens them.
 */
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AcpAgentDriver } from "../../src/harness/driver.js";
import type { HarnessEvent } from "../../src/harness/events.js";
import {
  applyPolicyOverride,
  defaultPermissionPolicy,
  type PermissionPolicy,
  type PermissionQuery,
} from "../../src/harness/permissions.js";
import { decideTurnPermission } from "../../src/harness/permissions-turn.js";
import type { TurnKind } from "../../src/model/types.js";
import { mockAdapter, tempDir, turn } from "./helpers.js";

const WORKSPACE = path.resolve("/tmp/ofs-turn-kind-ws");

function query(
  kind: string,
  target: { path?: string; command?: string } = {},
): PermissionQuery {
  const q: PermissionQuery = {
    kind,
    title: `${kind} ${target.command ?? target.path ?? ""}`,
    paths: target.path !== undefined ? [target.path] : [],
    workspace: WORKSPACE,
  };
  if (target.command !== undefined) q.command = target.command;
  return q;
}

function decide(
  kind: TurnKind,
  q: PermissionQuery,
  options: { review?: boolean; policy?: PermissionPolicy } = {},
): string {
  const decision = decideTurnPermission(
    options.policy ?? defaultPermissionPolicy(),
    q,
    { kind, review: options.review },
  );
  return decision.action;
}

/** An override that tries to allow everything, the loosest one there is. */
const LOOSEST = applyPolicyOverride(defaultPermissionPolicy(), {
  mode: "replace",
  default: "allow",
  rules: [{ action: "allow" }],
}).policy;

describe("edge, gate and judge turns: read and search inside the workspace only", () => {
  for (const kind of ["edge", "gate", "judge"] as const) {
    it(`${kind}: reads and searches inside, refuses everything else`, () => {
      expect(decide(kind, query("read", { path: "src/a.ts" }))).toBe("allow");
      expect(decide(kind, query("search", { path: "src" }))).toBe("allow");
      expect(decide(kind, query("read", { path: "/etc/hosts" }))).toBe("deny");
      for (const k of ["edit", "delete", "move"])
        expect(decide(kind, query(k, { path: "src/a.ts" }))).toBe("deny");
      expect(decide(kind, query("execute", { command: "npm test" }))).toBe(
        "deny",
      );
      expect(decide(kind, query("execute", { command: "ls" }))).toBe("deny");
      expect(
        decide(kind, query("fetch", { path: "https://example.invalid" })),
      ).toBe("deny");
      expect(decide(kind, query("think"))).toBe("deny");
      expect(decide(kind, query("other", { command: "mcp__x__y" }))).toBe(
        "deny",
      );
    });

    it(`${kind}: no override loosens it`, () => {
      const policy = LOOSEST;
      expect(
        decide(kind, query("edit", { path: "src/a.ts" }), { policy }),
      ).toBe("deny");
      expect(
        decide(kind, query("execute", { command: "npm test" }), { policy }),
      ).toBe("deny");
      expect(
        decide(kind, query("read", { path: "src/a.ts" }), { policy }),
      ).toBe("allow");
    });
  }

  it.each(["title", "branch"] as const)(
    "%s: uses no tool at all, whatever an override says",
    (small) => {
      for (const kind of [
        "read",
        "search",
        "edit",
        "execute",
        "fetch",
        "other",
      ])
        expect(
          decide(small, query(kind, { path: "src/a.ts" }), { policy: LOOSEST }),
        ).toBe("deny");
    },
  );

  it("says why in one sentence", () => {
    const edge = decideTurnPermission(
      defaultPermissionPolicy(),
      query("edit", { path: "src/a.ts" }),
      { kind: "edge" },
    );
    expect(edge).toEqual({
      action: "deny",
      reason:
        "a turn that picks the next stage only reads: it does not change files, run commands or use other tools",
      by: "turn",
    });
  });

  it("a read the policy refuses stays refused", () => {
    const policy = applyPolicyOverride(defaultPermissionPolicy(), {
      rules: [{ action: "deny", kinds: ["read"], paths: ["^secrets/"] }],
    }).policy;
    expect(
      decide("edge", query("read", { path: "secrets/key.txt" }), { policy }),
    ).toBe("deny");
  });
});

describe("a review stage's turn: no edit, delete or move", () => {
  it("refuses changes, keeps reads and the command rules", () => {
    const review = { review: true };
    for (const k of ["edit", "delete", "move"])
      expect(decide("stage", query(k, { path: "src/a.ts" }), review)).toBe(
        "deny",
      );
    expect(decide("stage", query("read", { path: "src/a.ts" }), review)).toBe(
      "allow",
    );
    expect(
      decide("stage", query("execute", { command: "npm test" }), review),
    ).toBe("allow");
    expect(
      decide("stage", query("execute", { command: "git push" }), review),
    ).toBe("deny");
  });

  it("what the command rules still let a reviewer write (the guard by result catches it)", () => {
    const review = { review: true };
    for (const command of [
      "sed -i s/a/b/ src/a.ts",
      "echo x > src/a.ts",
      "git commit -am x",
      "git checkout -- src/a.ts",
    ])
      expect(decide("stage", query("execute", { command }), review)).toBe(
        "allow",
      );
  });

  it("no override loosens it", () => {
    expect(
      decide("stage", query("edit", { path: "src/a.ts" }), {
        review: true,
        policy: LOOSEST,
      }),
    ).toBe("deny");
  });
});

describe("a stage's turn: the policy decides", () => {
  it("edits inside the workspace are allowed", () => {
    expect(decide("stage", query("edit", { path: "src/a.ts" }))).toBe("allow");
    expect(decide("stage", query("execute", { command: "npm test" }))).toBe(
      "allow",
    );
  });
});

describe("AcpAgentDriver decides by the turn in flight", () => {
  let work: ReturnType<typeof tempDir>;
  let state: ReturnType<typeof tempDir>;
  let driver: AcpAgentDriver | undefined;
  beforeEach(() => {
    work = tempDir("work");
    state = tempDir("state");
  });
  afterEach(async () => {
    await driver?.close();
    work.cleanup();
    state.cleanup();
  });

  it("in one session: an edge turn's edit is refused, then a stage turn's is allowed, then a review's is refused", async () => {
    const events: HarnessEvent[] = [];
    driver = new AcpAgentDriver({
      adapters: { mock: mockAdapter(state.dir) },
      policy: LOOSEST,
      onEvent: (e) => events.push(e),
    });
    const edge = await driver.runTurn(
      turn(work.dir, "@tool edit notes.txt", { kind: "edge" }),
    );
    expect(edge.text).toBe("DENIED(no)");
    const stage = await driver.runTurn(turn(work.dir, "@tool edit notes.txt"));
    expect(stage.text).toBe("ALLOWED");
    const review = await driver.runTurn(
      turn(work.dir, "@tool edit notes.txt", { review: true }),
    );
    expect(review.text).toBe("DENIED(no)");
    const gate = await driver.runTurn(
      turn(work.dir, "@tool execute ls", { kind: "gate" }),
    );
    expect(gate.text).toBe("DENIED(no)");
    expect(
      events.flatMap((e) =>
        e.type === "permission" ? [[e.decision, e.reason]] : [],
      ),
    ).toEqual([
      [
        "denied",
        "a turn that picks the next stage only reads: it does not change files, run commands or use other tools",
      ],
      ["allowed", "rule 1"],
      [
        "denied",
        "a review stage's turn does not change files: it reports findings and the implementer makes the changes",
      ],
      [
        "denied",
        "a turn that decides whether a gate opens only reads: it does not change files, run commands or use other tools",
      ],
    ]);
  });
});

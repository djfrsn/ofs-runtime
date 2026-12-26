// @module-tag protection
/**
 * The proof plan's validation: the shape, criterion ids, proof methods, repositories, and the
 * deny list of commands an agent could not run (the rest of the plan's life is in plan.test.ts).
 */
import { describe, expect, it } from "vitest";
import type { JsonObject } from "../../src/model/types.js";
import { checkPlan, deniedReason } from "../../src/proof/plan.js";
import { ofType, proofTaskSetup, runTask, useProofTemp } from "./helpers.js";

const t = useProofTemp();
const setup = proofTaskSetup(t);

const crit = (
  id: string,
  proof: JsonObject | null | undefined,
  text = `criterion ${id}`,
): JsonObject => (proof === undefined ? { id, text } : { id, text, proof });
const COMMAND = { type: "command", run: "grep -q 2 value.txt" };

describe("the deny list", () => {
  it("rejects a plan whose proof command an agent could not run", async () => {
    const h = setup({
      criteria: [crit("c1", { type: "command", run: "git push origin main" })],
    });
    const { outcome, events } = await runTask(h, undefined, []);
    expect(outcome.status).toBe("failed");
    expect(ofType(events, "output.rejected")[0]?.payload.reason).toContain(
      'the command "git push origin main" is not allowed (pushing is the runtime’s job, not the agent’s)',
    );
  });

  it("matches the default policy, also for destructive commands outside the checkout", () => {
    expect(deniedReason("sudo make install")).toBe("no privilege escalation");
    expect(deniedReason("ofs answer g-abcdef approve")).toBe(
      "an agent must not answer its own gate",
    );
    expect(deniedReason("rm -rf /")).toMatch(
      /^destructive command outside the workspace; refused for \/ /,
    );
    expect(deniedReason("rm -rf build && npm test")).toBeUndefined();
    expect(deniedReason("node --test")).toBeUndefined();
  });
});

describe("plan validation", () => {
  const ctx = { repositories: ["example-org/app"], allowUnproven: false };
  it("checks the schema of x-proof", () => {
    expect(checkPlan({}, ctx)).toMatchObject({
      ok: false,
      error: expect.stringContaining('under the key "x-proof"'),
    });
    expect(checkPlan({ "x-proof": { criteria: [] } }, ctx)).toMatchObject({
      ok: false,
    });
    expect(
      checkPlan(
        { "x-proof": { criteria: [crit("c1", { type: "test", run: "x" })] } },
        ctx,
      ),
    ).toMatchObject({ ok: false, error: expect.stringContaining("files") });
    expect(
      checkPlan(
        {
          "x-proof": {
            criteria: [
              crit("c1", { type: "test", run: "x", files: ["../escape.sh"] }),
            ],
          },
        },
        ctx,
      ),
    ).toMatchObject({ ok: false });
    expect(
      checkPlan(
        {
          "x-proof": {
            criteria: [
              crit("c1", { type: "metric", run: "x", direction: "lower" }),
            ],
          },
        },
        ctx,
      ),
    ).toMatchObject({ ok: false });
    expect(
      checkPlan(
        {
          "x-proof": {
            criteria: [
              crit("c1", {
                type: "artifact",
                path: "a",
                digest: "f".repeat(64),
                run: "x",
              }),
            ],
          },
        },
        ctx,
      ),
    ).toMatchObject({ ok: false });
    expect(
      checkPlan(
        { "x-proof": { criteria: [crit("c1", COMMAND), crit("c1", COMMAND)] } },
        ctx,
      ),
    ).toMatchObject({
      ok: false,
      error: expect.stringContaining("used twice"),
    });
    expect(
      checkPlan(
        {
          "x-proof": {
            criteria: [
              crit("c1", {
                type: "screenshot",
                run: "x",
                viewports: [{ width: 10, height: 10 }],
                files: ["a.png"],
              }),
            ],
          },
        },
        ctx,
      ),
    ).toMatchObject({ ok: true });
  });

  it("needs a named repository when the factory has several", () => {
    const two = {
      repositories: ["example-org/app", "example-org/api"],
      allowUnproven: false,
    };
    expect(
      checkPlan({ "x-proof": { criteria: [crit("c1", COMMAND)] } }, two),
    ).toMatchObject({
      ok: false,
      error: expect.stringContaining("name the repository"),
    });
    expect(
      checkPlan(
        {
          "x-proof": {
            criteria: [
              crit("c1", { ...COMMAND, repository: "example-org/api" }),
            ],
          },
        },
        two,
      ),
    ).toMatchObject({ ok: true });
    expect(
      checkPlan(
        {
          "x-proof": {
            criteria: [
              crit("c1", { ...COMMAND, repository: "example-org/web" }),
            ],
          },
        },
        two,
      ),
    ).toMatchObject({
      ok: false,
      error: expect.stringContaining("is not a repository"),
    });
  });
});

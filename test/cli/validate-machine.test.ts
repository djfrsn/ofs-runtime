/**
 * The machine's part of `ofs validate` (step 6 of docs/validation.md), for the one capability it
 * checks: a worker that can run on an adapter which never asks for permission is warned about
 * (`harness/permissions-not-enforced`), once per worker, and the factory is still valid. Every
 * case writes its own scratch `OFS_HOME`; no agent and no model is involved.
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { stringify } from "yaml";
import { z } from "zod";
import { cli, useTemp, writeFactory } from "../runtime/helpers.js";

const temp = useTemp();

const NOT_ENFORCED = "harness/permissions-not-enforced";

/** What the tests read of `ofs validate --json`. */
const ValidateJson = z.looseObject({
  valid: z.boolean(),
  errors: z.number(),
  warnings: z.number(),
  diagnostics: z.array(
    z.looseObject({
      code: z.string(),
      severity: z.string(),
      message: z.string(),
      file: z.string().optional(),
    }),
  ),
});

type Validated = z.infer<typeof ValidateJson> & { code: number };

/** A factory whose implementer carries `extra` in its frontmatter; the foreman keeps the default adapter. */
function factoryWith(extra: string): string {
  return writeFactory(temp("factory"), {
    name: "doc-factory",
    repositories: [],
    implementerExtra: extra,
  });
}

/** `ofs validate --json` of a factory on a machine with this config (no config file when undefined). */
async function validate(dir: string, config?: unknown): Promise<Validated> {
  const home = temp("home");
  if (config !== undefined)
    writeFileSync(join(home, "config.yaml"), stringify(config));
  const run = await cli(["validate", dir, "--json"], { home });
  expect(run.err).toBe("");
  return { ...ValidateJson.parse(JSON.parse(run.out)), code: run.code };
}

/** Only the permission warnings of a result. */
function notEnforced(result: Validated): Validated["diagnostics"] {
  return result.diagnostics.filter((d) => d.code === NOT_ENFORCED);
}

/** The code, severity and file of each permission warning, and whether its message names `what`. */
function warningLines(result: Validated, what: string): unknown[] {
  return notEnforced(result).map((d) => [
    d.code,
    d.severity,
    d.file,
    d.message.includes(what),
  ]);
}

describe("ofs validate warns about a worker the permission policy cannot reach", () => {
  it("warns once for the worker on codex, names the adapter, and still calls the factory valid", async () => {
    const result = await validate(factoryWith("harness:\n  type: codex\n"));
    // A warning, not an error: exit 0 and `valid`.
    expect(result.code).toBe(0);
    expect([result.valid, result.errors, result.warnings]).toEqual([
      true,
      0,
      1,
    ]);
    expect(warningLines(result, "adapter `codex`")).toEqual([
      [NOT_ENFORCED, "warning", "workers/implementer/worker.md", true],
    ]);
    expect(notEnforced(result)[0]?.message).toContain("`implementer`");
  });

  it("says nothing for a factory whose workers all run on an adapter that asks", async () => {
    const result = await validate(
      factoryWith("harness:\n  type: claude-code\n"),
    );
    expect(result.code).toBe(0);
    expect([result.valid, result.warnings]).toEqual([true, 0]);
  });

  it("prints the warning for a worker that names no harness when the machine's defaultHarness is codex", async () => {
    const dir = factoryWith("");
    expect(notEnforced(await validate(dir))).toEqual([]);
    const home = temp("home");
    writeFileSync(
      join(home, "config.yaml"),
      stringify({ defaultHarness: "codex" }),
    );
    const run = await cli(["validate", dir], { home });
    expect(run.code, run.err).toBe(0);
    const printed = run.out
      .split("\n")
      .find((l) => l.includes(NOT_ENFORCED) && l.includes("`implementer`"));
    expect(printed).toContain("adapter `codex`");
  });

  it("stops warning when this machine's config says codex asks for permission", async () => {
    const dir = factoryWith("harness:\n  type: codex\n");
    expect(notEnforced(await validate(dir))).toHaveLength(1);
    const configured = await validate(dir, {
      adapters: { codex: { capabilities: { permissionRequests: true } } },
    });
    expect(configured.code).toBe(0);
    expect(notEnforced(configured)).toEqual([]);
    expect(configured.warnings).toBe(0);
  });

  it("warns for a worker whose role names codex only as a review candidate", async () => {
    // The reviewer role runs on claude-code, which asks; the policy may pick the codex candidate
    // for any one task, and then nothing the runtime decides reaches that review.
    const result = await validate(factoryWith("x-role: reviewer\n"), {
      roles: {
        reviewer: {
          adapter: "claude-code",
          model: "sonnet",
          candidates: [{ adapter: "codex", model: "gpt-example" }],
        },
      },
    });
    expect(result.code).toBe(0);
    expect(result.errors).toBe(0);
    expect(warningLines(result, "adapter `codex`")).toEqual([
      [NOT_ENFORCED, "warning", "workers/implementer/worker.md", true],
    ]);
  });
});

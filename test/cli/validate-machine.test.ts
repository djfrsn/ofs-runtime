/**
 * The machine's part of `ofs validate` (step 6 of docs/validation.md), for what it checks of the
 * agents: a worker that can run on an adapter which never asks for permission
 * (`harness/permissions-not-enforced`) or whose program is not here (`harness/program-missing`) is
 * warned about, and the factory is still valid. Every
 * case writes its own scratch `OFS_HOME`; no agent and no model is involved.
 */
import { chmodSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { stringify } from "yaml";
import { z } from "zod";
import { cli, useTemp, writeFactory } from "../runtime/helpers.js";

const temp = useTemp();

const NOT_ENFORCED = "harness/permissions-not-enforced";
const MISSING = "harness/program-missing";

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

/** A `PATH` that holds `programs` and nothing else. */
function pathWith(programs: readonly string[]): string {
  const bin = temp("bin");
  for (const name of programs) {
    writeFileSync(join(bin, name), "");
    chmodSync(join(bin, name), 0o755);
  }
  return bin;
}

/** `ofs validate --json` of a factory on a machine with this config (no config file when undefined). */
async function validate(
  dir: string,
  config?: unknown,
  programs = ["codex-acp"],
): Promise<Validated> {
  const home = temp("home");
  if (config !== undefined)
    writeFileSync(join(home, "config.yaml"), stringify(config));
  const env = { PATH: pathWith(programs) };
  const run = await cli(["validate", dir, "--json"], { home, env });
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

describe("ofs validate warns about a worker whose program is not on this machine", () => {
  const missing = (result: Validated) =>
    result.diagnostics.filter((d) => d.code === MISSING);

  it("says that agy is missing for a worker that names antigravity, and nothing once it is there", async () => {
    const dir = factoryWith("harness:\n  type: antigravity\n");
    const result = await validate(dir, undefined, []);
    expect([result.code, result.valid, result.errors]).toEqual([0, true, 0]);
    expect(missing(result)).toMatchObject([
      {
        severity: "warning",
        file: "workers/implementer/worker.md",
        message:
          "Worker `implementer` can run on adapter `antigravity`, whose program `agy` is not on this machine. Install it, or give the worker another agent.",
      },
    ]);
    expect(missing(await validate(dir, undefined, ["agy"]))).toEqual([]);
  });

  it("says so for a role this machine maps to antigravity, and for a review candidate", async () => {
    const mapped = { adapter: "antigravity", model: "gemini-4-neon" };
    for (const reviewer of [
      mapped,
      { adapter: "claude-code", model: "sonnet", candidates: [mapped] },
    ]) {
      const result = await validate(
        factoryWith("x-role: reviewer\n"),
        { roles: { reviewer } },
        [],
      );
      expect(result.code).toBe(0);
      expect(missing(result).map((d) => d.message)).toEqual([
        expect.stringContaining("`agy`"),
      ]);
    }
  });

  it("says nothing of it for a factory on another agent", async () => {
    for (const type of ["claude-code", "codex"]) {
      const result = await validate(factoryWith(`harness:\n  type: ${type}\n`));
      expect(missing(result), type).toEqual([]);
    }
  });

  it("names the program and never a path of the machine", async () => {
    const result = await validate(factoryWith("harness:\n  type: own\n"), {
      adapters: { own: { command: join(temp("nowhere"), "own-agent") } },
    });
    expect(missing(result)[0]?.message).toContain("program `own-agent` is");
  });
});

/**
 * The files of this repository's own factory (`factory/`): it validates with nothing but the one
 * warning it is known to carry, work accepted at a visit limit is delivered, and no stage prompt
 * tells an agent to build a range from a ref the task itself can move. A run of the factory is in
 * `own-factory.test.ts`.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { writeRoles } from "../review/helpers.js";
import { MIXED } from "../review/machines.js";
import { FACTORY, ownFactoryStages } from "./own-factory-yaml.js";
import { cli, parseJson, present, useTemp } from "./helpers.js";

const temp = useTemp();

/** What `ofs validate --json` says, as far as these tests read it. */
const ValidateReport = z.looseObject({
  valid: z.boolean(),
  errors: z.number(),
  diagnostics: z.array(z.looseObject({ code: z.string() })),
});

/** `ofs validate factory/ --json` on a machine whose `$OFS_HOME` is `home`. */
async function validate(home: string) {
  const r = await cli(["validate", FACTORY, "--json"], { home });
  return { out: r.out, ...parseJson(ValidateReport, r.out) };
}

describe("factory/", () => {
  it("is valid, with nothing but the known warning about the reviewer's adapter", async () => {
    const bare = await validate(temp("home"));
    expect(bare.valid, bare.out).toBe(true);
    expect(bare.diagnostics).toEqual([]);
    // On this repository's own machine the reviewer can run on Codex, which asks for no
    // permission: the one warning the factory is known to carry, and nothing else.
    const machine = temp("home");
    writeRoles(machine, {
      ...MIXED,
      reporter: { adapter: "claude-code", model: "haiku" },
    });
    const mapped = await validate(machine);
    expect(mapped.valid, mapped.out).toBe(true);
    expect(mapped.errors).toBe(0);
    expect(mapped.diagnostics.map((d) => d.code)).toEqual([
      "harness/permissions-not-enforced",
    ]);
  });

  it("accepts work at the visit limit into a stage that delivers it", () => {
    const stages = ownFactoryStages();
    const accept = present(
      stages["implement"]?.["x-ofs"]?.atVisitLimit?.accept,
      "the accept target of implement",
    );
    // Work a person accepts at the limit reaches the gate as a pull request like any other
    // change: the stage it goes to delivers (decision 352).
    expect(stages[accept]?.["x-ofs"]?.deliver).toBeDefined();
  });

  // Other pull requests merge while a task runs: the delivery brings the branch up to date with
  // main before its check, so the check runs on what will land (docs/delivery.md).
  it("syncs the task's branch with main before the delivery check", () => {
    expect(ownFactoryStages()["deliver"]?.["x-ofs"]?.deliver).toMatchObject({
      rework: "implement",
      sync: true,
      base: "main",
    });
  });

  // A landing ends when its queue stands still, not at a time (D-progress-wait-1).
  it("lets a landing wait while its line changes, with an upper bound", () => {
    expect(ownFactoryStages()["land"]?.["x-ofs"]?.["run"]).toMatchObject({
      retry: { unchangedSeconds: 3600, timeoutSeconds: 28800 },
    });
  });

  // What a person reads at the gate must not be built from a ref the task can move: a note or a
  // description computed from `git merge-base HEAD origin/HEAD` can describe a diff that is not
  // the change, as the gate's own condition once did (E6).
  it("tells no stage to build a range with git merge-base", () => {
    const dir = join(FACTORY, "stages");
    const prompts = readdirSync(dir).map((name) => ({
      name,
      text: readFileSync(join(dir, name), "utf8"),
    }));
    expect(prompts.length).toBeGreaterThan(0);
    for (const prompt of prompts)
      expect(prompt.text, prompt.name).not.toContain("merge-base");
  });
});

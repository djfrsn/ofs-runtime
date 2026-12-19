/**
 * The identities a factory uses (`x-ofs.deliver.as`) and the error for a name this machine does
 * not declare (docs/delivery.md). The factory holds the name only: it is valid wherever it is
 * validated, and whether the machine knows it is a question about the machine.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  identitiesUsed,
  identityDiagnostics,
} from "../../src/identity/uses.js";
import { validateFactory } from "../../src/load/index.js";
import type { EffectiveFactory } from "../../src/model/types.js";
import { writeDeliverFactory } from "../helpers/delivery.js";

const made: string[] = [];
afterEach(() => {
  for (const dir of made.splice(0))
    rmSync(dir, { recursive: true, force: true });
});

/** A factory that delivers, with or without an identity on its delivering stage. */
async function factory(as?: string): Promise<EffectiveFactory> {
  const dir = mkdtempSync(join(tmpdir(), "ofs-uses-"));
  made.push(dir);
  const spec: Parameters<typeof writeDeliverFactory>[1] = { name: "uses" };
  if (as !== undefined) spec.as = as;
  const { effective, diagnostics } = await validateFactory(
    writeDeliverFactory(join(dir, "uses"), spec),
  );
  expect(diagnostics.filter((d) => d.severity === "error")).toEqual([]);
  if (effective === undefined) throw new Error("the factory is not valid");
  return effective;
}

describe("the identities a factory uses", () => {
  it("is the name of every delivering stage that carries one", async () => {
    expect(identitiesUsed(await factory("team-bot"))).toEqual(["team-bot"]);
    expect(identitiesUsed(await factory())).toEqual([]);
    // The reserved name is not one: it means this machine's own `gh` sign-in.
    expect(identitiesUsed(await factory("default"))).toEqual([]);
  });

  it("is an error on a machine that declares none of them", async () => {
    const effective = await factory("team-bot");
    const problems = identityDiagnostics(
      effective,
      undefined,
      "/machine/config.yaml",
    );
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatchObject({
      code: "identity/unmapped",
      severity: "error",
      file: "factory.yaml",
      pointer: "/blueprint/stages/deliver/x-ofs/deliver/as",
    });
    expect(problems[0]?.message).toContain("team-bot");
    expect(problems[0]?.message).toContain("/machine/config.yaml");
  });

  it("is no error on a machine that declares them, or for the reserved default", async () => {
    expect(
      identityDiagnostics(
        await factory("team-bot"),
        { "team-bot": { source: "gh" } },
        "/machine/config.yaml",
      ),
    ).toEqual([]);
    expect(
      identityDiagnostics(await factory("default"), {}, "/machine/config.yaml"),
    ).toEqual([]);
  });
});

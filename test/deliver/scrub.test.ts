// @module-tag protection
/**
 * The credential scrub of a delivery (docs/delivery.md): the user information of a URL, and the
 * exact token and JSON Web Token of a `gh` run made as a named identity. The runner of `gh`
 * scrubs both output streams of every run, so no message built from them can carry either.
 */
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { withoutCredentials } from "../../src/deliver/programs.js";
import { toolRunner } from "../../src/deliver/target.js";

const made: string[] = [];
afterEach(() => {
  for (const dir of made.splice(0))
    rmSync(dir, { recursive: true, force: true });
});

/** A program that prints to both streams and ends with a code of its own. */
function printer(stdout: string, stderr: string, code: number): string {
  const dir = mkdtempSync(join(tmpdir(), "ofs-scrub-"));
  made.push(dir);
  const path = join(dir, "printer.cjs");
  writeFileSync(
    path,
    `process.stdout.write(${JSON.stringify(stdout)});` +
      `process.stderr.write(${JSON.stringify(stderr)});` +
      `process.exit(${code});`,
  );
  return path;
}

describe("the credential scrub of a delivery", () => {
  it("removes the user information of every URL, as it always has", () => {
    expect(
      withoutCredentials(
        "pushed to https://x-access-token:SECRET@github.com/a/b",
      ),
    ).toBe("pushed to https://github.com/a/b");
  });

  it("removes every secret it is given, wherever it appears", () => {
    expect(
      withoutCredentials("HTTP 401 for ghs_token (ghs_token was refused)", [
        "ghs_token",
      ]),
    ).toBe("HTTP 401 for *** (*** was refused)");
    // An empty secret removes nothing, and a text without one is unchanged.
    expect(withoutCredentials("nothing to hide", ["", "other"])).toBe(
      "nothing to hide",
    );
  });

  it("is applied to both output streams of a gh run made with a token", async () => {
    const run = toolRunner(process.env, 30_000, ["ghs_token", "jwt.part.sig"]);
    const result = await run(
      process.execPath,
      [printer("saw ghs_token\n", "and jwt.part.sig\n", 7)],
      tmpdir(),
    );
    expect(result.code).toBe(7);
    expect(result.stdout).toBe("saw ***\n");
    expect(result.stderr).toBe("and ***\n");
  });

  it("leaves a run with no secrets exactly as it is", async () => {
    const run = toolRunner(process.env);
    const result = await run(
      process.execPath,
      [printer("plain\n", "", 0)],
      tmpdir(),
    );
    expect(result).toEqual({ code: 0, stdout: "plain\n", stderr: "" });
  });
});

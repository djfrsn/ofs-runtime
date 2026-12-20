import { execFileSync, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";
import { runCli } from "../../src/cli/program.js";
import { Fixture } from "../helpers/fixture.js";

const REPO = fileURLToPath(new URL("../..", import.meta.url));

/** What `ofs validate --json` prints, as far as the tests read it. */
const ValidateJson = z.looseObject({
  valid: z.boolean(),
  errors: z.number(),
  warnings: z.number(),
  diagnostics: z.array(
    z.looseObject({ code: z.string(), file: z.string().optional() }),
  ),
});

/** The exit status and the standard output of the built CLI. */
interface CliRun {
  status: number | null;
  stdout: string;
}
const SAMPLE = fileURLToPath(
  new URL("../../examples/sample-factory", import.meta.url),
);

const created: Fixture[] = [];
afterAll(() => created.forEach((f) => f.cleanup()));

function invalidFixture(): Fixture {
  const f = Fixture.copy("full");
  created.push(f);
  f.set("workers/reviewer/worker.md", ["runner"], "ghost");
  f.set("webhooks/alerts.yaml", ["deliveryIdHeader"], "Cookie");
  f.mkdir("workers/empty");
  return f;
}

async function run(
  args: string[],
): Promise<{ code: number; out: string; err: string }> {
  let out = "";
  let err = "";
  const code = await runCli(args, {
    stdout: (t) => void (out += t),
    stderr: (t) => void (err += t),
  });
  return { code, out, err };
}

describe("ofs validate (in process)", () => {
  it("exits 0 for the sample factory", async () => {
    const { code, out } = await run(["validate", SAMPLE]);
    expect(code).toBe(0);
    expect(out).toBe("valid (0 errors, 0 warnings)\n");
  });

  it("prints sorted diagnostic lines and a summary, and exits 1 on errors", async () => {
    const f = invalidFixture();
    const { code, out } = await run(["validate", f.root]);
    expect(code).toBe(1);
    expect(out.split("\n")).toEqual([
      'webhooks/alerts.yaml:/deliveryIdHeader error webhooks/credential-header "Cookie" carries credentials and cannot be the delivery id header',
      "workers/empty warning layout/missing-resource-file has no worker.md; the directory is ignored",
      'workers/reviewer/worker.md:/runner error runner/not-found runner "ghost" has no runners/ghost.yaml',
      "invalid (2 errors, 1 warning)",
      "",
    ]);
    expect(out).not.toContain(f.root);
  });

  it("exits 0 when there are only warnings", async () => {
    const f = Fixture.copy("minimal");
    created.push(f);
    f.mkdir("workers/empty");
    const { code, out } = await run(["validate", f.root]);
    expect(code).toBe(0);
    expect(out).toContain("valid (0 errors, 1 warning)");
  });

  it("--json prints diagnostics without machine paths", async () => {
    const f = invalidFixture();
    const { code, out } = await run(["validate", f.root, "--json"]);
    expect(code).toBe(1);
    const parsed = ValidateJson.parse(JSON.parse(out));
    expect(parsed.valid).toBe(false);
    expect(parsed.errors).toBe(2);
    expect(parsed.warnings).toBe(1);
    expect(parsed.diagnostics.map((d) => d.code)).toEqual([
      "webhooks/credential-header",
      "layout/missing-resource-file",
      "runner/not-found",
    ]);
    expect(out).not.toContain(f.root);
  });

  it("reports a missing directory as an invalid factory", async () => {
    const { code, out } = await run(["validate", "no/such/dir"]);
    expect(code).toBe(1);
    expect(out).toContain(". error layout/missing-factory");
  });

  it("rejects unknown commands and missing arguments with a non-zero code", async () => {
    expect((await run(["nope"])).code).not.toBe(0);
    expect((await run(["validate"])).code).not.toBe(0);
  });
});

describe("ofs validate (built CLI, end to end)", () => {
  beforeAll(() => {
    execFileSync(
      process.execPath,
      [
        fileURLToPath(
          new URL("../../node_modules/typescript/bin/tsc", import.meta.url),
        ),
        "-p",
        "tsconfig.build.json",
      ],
      { cwd: REPO, stdio: "pipe" },
    );
    // The entry `bin` points at is the bundle (decision D-start-2): build it too, so this
    // file leaves `dist/` as `npm run build` leaves it.
    execFileSync(
      process.execPath,
      [fileURLToPath(new URL("../../scripts/bundle-cli.mjs", import.meta.url))],
      { cwd: REPO, stdio: "pipe" },
    );
  }, 120_000);

  function cli(args: string[]): CliRun {
    const r = spawnSync(process.execPath, ["dist/cli/main.js", ...args], {
      cwd: REPO,
      encoding: "utf8",
    });
    return { status: r.status, stdout: r.stdout };
  }

  it("exits 0 for examples/sample-factory", () => {
    const r = cli(["validate", "examples/sample-factory"]);
    expect(r.stdout).toBe("valid (0 errors, 0 warnings)\n");
    expect(r.status).toBe(0);
  });

  it("exits 1 with JSON output for an invalid factory", () => {
    const f = invalidFixture();
    const r = cli(["validate", f.root, "--json"]);
    expect(r.status).toBe(1);
    expect(ValidateJson.parse(JSON.parse(r.stdout)).errors).toBe(2);
  });

  it("prints help and the version with exit code 0", () => {
    expect(cli(["--help"]).status).toBe(0);
    expect(cli(["--version"]).stdout.trim()).toMatch(/^\d+\.\d+\.\d+$/);
  });
});

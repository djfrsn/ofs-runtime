// @module-tag ordinary
/**
 * The browser line of `ofs doctor` (docs/cli.md, "What the browser line means"): which factory gets
 * one, what it says of the repository's script `check:browser`, and what this repository's own
 * script says on a machine without the browser. No browser is started and none is downloaded.
 */
import { spawnSync } from "node:child_process";
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  cli,
  fakeDrivers,
  makeRepo,
  parseJson,
  useTemp,
  writeFactory,
} from "./helpers.js";

const temp = useTemp();

const reportSchema = z.object({
  checks: z.array(
    z.object({ status: z.string(), check: z.string(), detail: z.string() }),
  ),
});

/**
 * A factory whose repository has `program` as its script `check:browser`, or no such script, and
 * the browser lines of a doctor run with `flags` there.
 */
async function browserLines(
  program: string | undefined,
  options: { flags?: string[]; config?: string; env?: NodeJS.ProcessEnv } = {},
) {
  const home = temp("home");
  const checkout = makeRepo(
    join(temp("checkout"), "demo-app"),
    "https://git.example.invalid/example/demo-app.git",
  );
  const scripts =
    program === undefined ? {} : { "check:browser": "node browser.mjs" };
  writeFileSync(
    join(checkout, "package.json"),
    JSON.stringify({ scripts, devDependencies: { playwright: "1.0.0" } }),
  );
  writeFileSync(join(checkout, "browser.mjs"), program ?? "");
  const factory = writeFactory(temp("factory"), {
    name: "browser-factory",
    repositories: [{ owner: "example", name: "demo-app" }],
  });
  if (options.config !== undefined)
    writeFileSync(join(home, "config.yaml"), options.config);
  const registered = await cli(
    ["register", factory, "--checkout", `example/demo-app=${checkout}`],
    { home },
  );
  expect(registered.code, registered.out + registered.err).toBe(0);
  const run = await cli(
    ["doctor", "--no-sessions", "--json", ...(options.flags ?? [])],
    {
      home,
      cwd: checkout,
      driverFactory: fakeDrivers().factory,
      ...(options.env !== undefined && { env: options.env }),
    },
  );
  const { checks } = parseJson(reportSchema, run.out);
  const lines = checks.filter((c) => /browser of|no browser/.test(c.check));
  return { code: run.code, lines, checkout, out: run.out };
}

describe("the browser line of ofs doctor", () => {
  it("names the browser that was started", async () => {
    const { lines } = await browserLines(`console.log("Some Browser 12.3");`);
    expect(lines).toEqual([
      {
        status: "ok",
        check: expect.stringMatching(
          /^factory browser-factory \(.+\) browser of .*example\/demo-app$/,
        ),
        detail: "Some Browser 12.3, started once to prove it",
      },
    ]);
  });

  it("fails with why and the command that mends it when none can be started", async () => {
    const { code, lines, checkout } = await browserLines(
      `console.log("Some Browser is not there; run: npx install-it"); process.exitCode = 1;`,
    );
    expect(code).toBe(1);
    expect(lines).toMatchObject([
      {
        status: "fail",
        detail: `no browser could be started for the browser tests (npm run check:browser in ${checkout}): Some Browser is not there; run: npx install-it`,
      },
    ]);
  });

  it("gives the script the variables a check gets", async () => {
    const program = `console.log(String(process.env.SOME_BROWSER));`;
    const env = { SOME_BROWSER: "chosen" };
    const kept = await browserLines(program, { env });
    expect(kept.lines[0]?.detail).toMatch(/^undefined, /);
    const passed = await browserLines(program, {
      env,
      config: "commands:\n  env:\n    pass: [SOME_BROWSER]\n",
    });
    expect(passed.lines[0]?.detail).toMatch(/^chosen, /);
  });

  it("says nothing of a repository without the script, a dependency on Playwright or not", async () => {
    const { lines, out } = await browserLines(undefined);
    expect(lines).toEqual([]);
    expect(out).not.toContain("browser of");
    expect(out).not.toContain("no browser could be started");
  });

  it("starts nothing with --offline, and says so", async () => {
    const { lines, checkout } = await browserLines(
      `import { writeFileSync } from "node:fs"; writeFileSync("started", "");`,
      { flags: ["--offline"] },
    );
    expect(lines).toMatchObject([
      {
        status: "ok",
        detail: "not checked (--offline): npm run check:browser",
      },
    ]);
    expect(existsSync(join(checkout, "started"))).toBe(false);
  });
});

describe("npm run check:browser of this repository", () => {
  const script = fileURLToPath(
    new URL("../../scripts/check-browser.mjs", import.meta.url),
  );
  const run = (env: NodeJS.ProcessEnv) => {
    const ran = spawnSync(process.execPath, [script], {
      encoding: "utf8",
      env: { ...process.env, ...env },
    });
    return { code: ran.status, out: ran.stdout };
  };

  it("gives one line with the command that installs the build Playwright accepts", () => {
    const { code, out } = run({
      OFS_UI_BROWSER: "chromium",
      PLAYWRIGHT_BROWSERS_PATH: temp("browsers"),
    });
    expect(code).toBe(1);
    expect(out).toMatch(
      /^Playwright's Chromium: Executable doesn't exist at .+; run: npx playwright install (--with-deps )?chromium\n$/,
    );
  });

  it("refuses a browser the tests do not know, with those they do", () => {
    expect(run({ OFS_UI_BROWSER: "no-such-browser" })).toEqual({
      code: 1,
      out: 'OFS_UI_BROWSER is "no-such-browser"; set it to chrome, msedge or chromium\n',
    });
  });
});

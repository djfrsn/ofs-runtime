// @module-tag ordinary
/**
 * The browser line of `ofs doctor` (docs/cli.md, "What the browser line means"): which factory gets
 * one, what it says of the repository's script `check:browser`, and what this repository's own
 * script says on a machine without the browser. No browser is started and none is downloaded.
 */
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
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

/** Writes each file with its folders. */
function put(dir: string, files: Record<string, string>) {
  for (const [path, content] of Object.entries(files)) {
    const file = join(dir, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, content);
  }
}

/** A `package-lock.json` with these packages. */
const lockOf = (
  packages: Record<string, { version: string; optional?: boolean }>,
) => ({
  "package-lock.json": JSON.stringify({
    lockfileVersion: 3,
    packages: {
      "": {},
      ...Object.fromEntries(
        Object.entries(packages).map(([n, p]) => [`node_modules/${n}`, p]),
      ),
    },
  }),
});

/** A package as npm installs it. */
const installed = (name: string, version: string) => ({
  [`node_modules/${name}/package.json`]: JSON.stringify({ name, version }),
});

/**
 * A factory whose repository has `program` as its script `check:browser`, or no such script, and
 * `files`, and the browser lines of a doctor run with `flags` there.
 */
async function browserLines(
  program: string | undefined,
  options: {
    flags?: string[];
    config?: string;
    env?: NodeJS.ProcessEnv;
    files?: Record<string, string>;
  } = {},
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
  put(checkout, options.files ?? {});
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

describe("the packages behind the browser line", () => {
  /** Leaves a file behind, so that a test sees whether it was run. */
  const program = `import { writeFileSync } from "node:fs"; writeFileSync("started", ""); console.log("Some Browser 12.3");`;
  const ok = "Some Browser 12.3, started once to prove it";
  const lock = lockOf({
    playwright: { version: "1.10.0" },
    "playwright-core": { version: "1.10.0" },
  });

  it.each(["1.9.0", "1.11.0"])(
    "warns of an installed driver %s with both versions and the one tasks use",
    async (version) => {
      const { code, lines, checkout } = await browserLines(program, {
        files: {
          ...lock,
          ...installed("playwright", version),
          ...installed("playwright-core", version),
        },
      });
      expect(code).toBe(0);
      expect(lines).toMatchObject([
        {
          status: "warn",
          detail: `playwright ${version} is installed in ${checkout}, and package-lock.json has 1.10.0: tasks use 1.10.0, the lock file's, so npm run check:browser was not run with the other; run: npm ci`,
        },
      ]);
      expect(existsSync(join(checkout, "started"))).toBe(false);
    },
  );

  it.each([
    ["a driver", lock, " (playwright 1.10.0 is missing)"],
    ["no known driver", lockOf({ other: { version: "2.0.0" } }), ""],
  ])(
    "says that packages were never installed, with %s in the lock file",
    async (_, files, driver) => {
      const { code, lines, checkout } = await browserLines(program, { files });
      expect(code).toBe(1);
      expect(lines).toMatchObject([
        {
          status: "fail",
          detail: `the packages of package-lock.json are not installed in ${checkout}${driver}, so npm run check:browser was not run; run: npm ci`,
        },
      ]);
      expect(existsSync(join(checkout, "started"))).toBe(false);
    },
  );

  it("is ok as before when the installed driver is the lock file's", async () => {
    const { lines } = await browserLines(program, {
      files: {
        ...lock,
        ...installed("playwright", "1.10.0"),
        ...installed("playwright-core", "1.10.0"),
      },
    });
    expect(lines).toMatchObject([{ status: "ok", detail: ok }]);
  });

  it("does not miss an optional package that npm left out", async () => {
    const { lines } = await browserLines(program, {
      files: lockOf({ playwright: { version: "1.10.0", optional: true } }),
    });
    expect(lines).toMatchObject([{ status: "ok", detail: ok }]);
  });

  it.each([
    ["pnpm-lock.yaml", { ...lock, "pnpm-lock.yaml": "" }],
    ["package-lock.json", { "package-lock.json": `{"lockfileVersion":1}` }],
  ])("says that it did not compare with %s", async (name, files) => {
    const { lines } = await browserLines(program, { files });
    expect(lines).toMatchObject([
      {
        status: "ok",
        detail: `${ok}; whether the installed packages match ${name}: not checked`,
      },
    ]);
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

  it.each([
    {
      cause: "cannot open libone.so; second",
      wrote: ["cannot open libone.so", "second", "third"],
    },
    { cause: "process did exit: exitCode=1, signal=null", wrote: [] },
  ])(
    "gives the cause when the browser dies at its start: $cause",
    ({ cause, wrote }) => {
      // Playwright's message, which holds its log twice, from a stand-in that starts nothing.
      const log = [
        "<launching> /browser --flag",
        "<launched> pid=7",
        ...wrote.map((l) => `[pid=7][err] ${l}`),
      ];
      const message = [
        "browserType.launch: Target page, context or browser has been closed",
        "Browser logs:",
        "",
        ...log,
        "Call log:",
        ...log.map((l) => `  - ${l}`),
        "  - [pid=7] <gracefully close start>",
        "  - [pid=7] <process did exit: exitCode=1, signal=null>",
        "",
      ].join("\n");
      const dir = temp("died");
      put(dir, {
        "node_modules/playwright/package.json": `{"name":"playwright","type":"module","exports":"./index.js"}`,
        "node_modules/playwright/index.js": `export const chromium = { launch: async () => { throw new Error(${JSON.stringify(message)}); } };`,
      });
      const copy = join(dir, "check-browser.mjs");
      copyFileSync(script, copy);
      const ran = spawnSync(process.execPath, [copy], {
        encoding: "utf8",
        env: { ...process.env, OFS_UI_BROWSER: "msedge" },
      });
      expect(ran.status).toBe(1);
      expect(ran.stdout).toBe(
        `Microsoft Edge: Target page, context or browser has been closed; ${cause}; run: npx playwright install msedge\n`,
      );
    },
  );

  it("refuses a browser the tests do not know, with those they do", () => {
    expect(run({ OFS_UI_BROWSER: "no-such-browser" })).toEqual({
      code: 1,
      out: 'OFS_UI_BROWSER is "no-such-browser"; set it to chrome, msedge or chromium\n',
    });
  });
});

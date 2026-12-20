/**
 * The packed package, installed into an empty folder: `npm pack` writes a tarball,
 * `npm install <tarball>` installs it and its dependencies there, and the `ofs` that npm puts in
 * `node_modules/.bin` runs — `--version`, `--help` and `tasks` — from that folder.
 *
 * It needs no network: `npm install --offline` takes every package from the npm cache, which
 * `npm ci` fills (the factory and CI both run it before `npm run check`); a missing package fails
 * the install instead of reaching out. `--ignore-scripts` is passed because nothing in the
 * dependency tree may run code during this test; the first case checks that the package itself
 * declares no install script, so nothing of ours is skipped by it.
 *
 * `npm pack` runs with `--ignore-scripts` too, so the suite never rebuilds the `dist/` that other
 * test files read while they read it. That is also why the `prepare` script is checked as a
 * script and not run here: it is `npm run build`, whose two halves (`tsc` and
 * `scripts/bundle-cli.mjs`) `test/cli/startup.test.ts` runs into a build folder of its own.
 */
import { execFileSync, spawnSync } from "node:child_process";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";
import { personEnv } from "../runtime/helpers.js";

const REPO = fileURLToPath(new URL("../..", import.meta.url));
/** The tarball and the folder it is installed into live for the whole file (not per test). */
const made: string[] = [];
const temp = (prefix: string): string => {
  const dir = mkdtempSync(join(tmpdir(), `ofs-packed-${prefix}-`));
  made.push(dir);
  return dir;
};
afterAll(() => {
  for (const dir of made.splice(0))
    rmSync(dir, { recursive: true, force: true });
});

/** What `npm pack --json` says, and where the package was installed. */
interface Packed {
  /** Every path in the tarball, as `npm pack` lists them. */
  files: string[];
  /** The folder npm installed into: it holds `node_modules/` and nothing else of ours. */
  project: string;
}

const packReport = z.array(
  z.looseObject({
    filename: z.string(),
    files: z.array(z.looseObject({ path: z.string() })),
  }),
);

/** npm on this machine: the one that runs the suite when there is one, else the one on PATH. */
function npm(args: string[], cwd = REPO): string {
  const cli = process.env["npm_execpath"];
  if (cli !== undefined && cli !== "")
    return execFileSync(process.execPath, [cli, ...args], {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
  return execFileSync("npm", args, {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    shell: process.platform === "win32",
  });
}

let packed: Packed;

describe("the packed package", () => {
  beforeAll(() => {
    expect(
      existsSync(join(REPO, "dist", "cli", "main.js")),
      "dist/cli/main.js is missing: run npm run build (npm ci runs it through prepare)",
    ).toBe(true);
    const tarballs = temp("tgz");
    const out = npm([
      "pack",
      "--ignore-scripts",
      "--json",
      "--pack-destination",
      tarballs,
    ]);
    const report = packReport.parse(JSON.parse(out))[0];
    if (!report) throw new Error("npm pack reported nothing");
    // An empty folder with the package.json a person's project has, and nothing else.
    const project = temp("project");
    writeFileSync(
      join(project, "package.json"),
      `${JSON.stringify({ name: "ofs-install-test", private: true, version: "0.0.0" }, null, 2)}\n`,
    );
    try {
      npm(
        [
          "install",
          "--offline",
          "--ignore-scripts",
          "--no-audit",
          "--no-fund",
          join(tarballs, report.filename),
        ],
        project,
      );
    } catch (error) {
      throw new Error(
        "npm install of the packed package failed. It installs from the npm cache only (--offline, no network); npm ci fills that cache.",
        { cause: error },
      );
    }
    packed = { files: report.files.map((f) => f.path), project };
  }, 300_000);

  it("holds the bundled entry, its source map and every command's modules", () => {
    expect(packed.files).toContain("dist/cli/main.js");
    expect(packed.files).toContain("dist/cli/main.js.map");
    // The implementations the bundle loads when a command runs, and the library entry points
    // other code imports.
    expect(packed.files).toContain("dist/cli/actions/tasks.js");
    expect(packed.files).toContain("dist/cli/program.js");
    expect(packed.files).toContain("dist/mcp/server.js");
    expect(packed.files).toContain("dist/ui/server/server.js");
    expect(
      packed.files.filter((f) => f.startsWith("dist/cli/actions/")).length,
    ).toBeGreaterThan(20);
  });

  it("needs no install script of its own, and builds its entry in prepare", () => {
    const pkg = z
      .looseObject({
        bin: z.record(z.string(), z.string()),
        scripts: z.record(z.string(), z.string()),
      })
      .parse(JSON.parse(readFileSync(join(REPO, "package.json"), "utf8")));
    // Nothing runs on install, so `--ignore-scripts` above skips nothing of ours; `prepare`
    // (the path a git install and `npm pack` take) builds the file `bin` points at.
    expect(pkg.scripts["install"]).toBeUndefined();
    expect(pkg.scripts["postinstall"]).toBeUndefined();
    expect(pkg.scripts["prepare"]).toBe("npm run build");
    expect(pkg.scripts["build"]).toContain("scripts/bundle-cli.mjs");
    expect(pkg.bin["ofs"]).toBe("dist/cli/main.js");
  });

  it("installed the package, its dependencies and the ofs command", () => {
    const modules = join(packed.project, "node_modules");
    expect(
      existsSync(join(modules, "ofs-runtime", "dist", "cli", "main.js")),
    ).toBe(true);
    // The dependencies npm resolved for it, not the ones of this checkout.
    for (const dependency of ["commander", "zod", "yaml", "ajv", "semver"])
      expect(existsSync(join(modules, dependency)), dependency).toBe(true);
    expect(
      readdirSync(join(modules, ".bin")).some((f) => f.startsWith("ofs")),
    ).toBe(true);
  });

  it("runs ofs --version, --help and tasks from the folder it was installed into", () => {
    const home = temp("home");
    const shim = join(packed.project, "node_modules", ".bin", "ofs");
    const ofs = (args: string[]) =>
      spawnSync(shim, args, {
        cwd: packed.project,
        encoding: "utf8",
        env: personEnv({ OFS_HOME: home }),
        // The Windows shim is `ofs.cmd`, which the shell resolves.
        shell: process.platform === "win32",
      });
    const version = ofs(["--version"]);
    expect([version.status, version.stderr]).toEqual([0, ""]);
    expect(version.stdout.trim()).toMatch(/^\d+\.\d+\.\d+/);
    const help = ofs(["--help"]);
    expect(help.status).toBe(0);
    expect(help.stdout).toContain("  tasks ");
    // A scratch home with no factory in it: the command reads it and says so.
    const tasks = ofs(["tasks"]);
    expect([tasks.status, tasks.stdout]).toEqual([0, "no tasks\n"]);
  });
});

/**
 * The packed package, as `npm pack` makes it: the tarball is unpacked into a folder of its own
 * and the `ofs` in it runs — `--version`, `--help`, `tasks` and `validate` on the example factory
 * the package ships — with nothing of this checkout beside it but `node_modules`.
 *
 * Nothing is installed, so nothing is asked of the network or of the npm cache. (An
 * `npm install <tarball>` asks the registry for the index of every dependency, which `npm ci`
 * never stores: it takes the lock file's tarballs. On a machine whose cache holds only what
 * `npm ci` put there, that install cannot work without the network.) The unpacked package sits in
 * `node_modules/.cache/`, so Node finds its dependencies in the `node_modules` of this checkout
 * by walking up from it, with no link and no copy. Everything else it reads — the bundled entry,
 * every command's modules, `schemas/`, `defaults/`, `examples/`, `package.json` — is what the tarball holds:
 * a file the CLI needs that `files` leaves out, or a bundle that does not load, fails here.
 *
 * What this cannot see, because the checkout's `node_modules` holds the dev dependencies too, is
 * a package the shipped code imports that `dependencies` does not declare. That is checked from
 * the shipped files: every package a module in the tarball's `dist/` imports is a declared
 * dependency. npm's own resolution of the dependency tree and the shim it writes into
 * `node_modules/.bin` are not exercised.
 *
 * `npm pack` runs with `--ignore-scripts` and reads the checkout's existing `dist/`. This file
 * checks the `prepare` script in the manifest. `test/cli/startup.test.ts` exercises TypeScript
 * and `scripts/bundle-cli.mjs` in the fresh build shared by the binary tests.
 */
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { isBuiltin } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";
import { personEnv } from "../runtime/helpers.js";
import { json } from "../ui/helpers.js";

const REPO = fileURLToPath(new URL("../..", import.meta.url));
/**
 * Where the tarball is written and unpacked: inside `node_modules`, so the packed package's
 * dependencies resolve from this checkout's, and no folder above it holds a file of the package.
 */
const UNPACKED = join(REPO, "node_modules", ".cache", "ofs-packed-test");
/** The package as the tarball holds it (npm puts every file under `package/`). */
const PKG = join(UNPACKED, "package");
/** Scratch folders outside the checkout: the home and the folder the commands run from. */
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

const packReport = z.array(
  z.looseObject({
    filename: z.string(),
    files: z.array(z.looseObject({ path: z.string() })),
  }),
);

const manifest = z.looseObject({
  version: z.string(),
  bin: z.record(z.string(), z.string()),
  scripts: z.record(z.string(), z.string()),
  dependencies: z.record(z.string(), z.string()),
});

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

/** Every file under `dir`, as paths from it with `/` between the parts. */
function filesUnder(dir: string, prefix = ""): string[] {
  return readdirSync(join(dir, prefix), { withFileTypes: true }).flatMap(
    (entry) => {
      const path = prefix === "" ? entry.name : `${prefix}/${entry.name}`;
      return entry.isDirectory() ? filesUnder(dir, path) : [path];
    },
  );
}

/** `zod` of `zod/v4`, `@scope/name` of `@scope/name/sub.js`. */
function packageOf(specifier: string): string {
  const parts = specifier.split("/");
  return specifier.startsWith("@")
    ? parts.slice(0, 2).join("/")
    : (parts[0] ?? specifier);
}

/**
 * The packages a built module imports. `tsc` writes an import or a re-export as a statement that
 * starts its line, and a dynamic import as `import("…")`: both are read, and text inside a string
 * that only looks like one is not (it starts no line).
 */
function importedPackages(code: string): string[] {
  const specifiers = [
    ...code.matchAll(/^(?:import|export)\s[^;"]*?\bfrom\s*"([^"]+)"/gm),
    ...code.matchAll(/^import\s*"([^"]+)"/gm),
    ...code.matchAll(/\bimport\(\s*"([^"]+)"\s*\)/g),
  ].map((m) => m[1] ?? "");
  return specifiers
    .filter((s) => !s.startsWith(".") && !isBuiltin(s))
    .map(packageOf);
}

/** Every path in the tarball, as `npm pack` lists them. */
let packed: string[];

beforeAll(() => {
  expect(
    existsSync(join(REPO, "dist", "cli", "main.js")),
    "dist/cli/main.js is missing: run npm run build (npm ci runs it through prepare)",
  ).toBe(true);
  rmSync(UNPACKED, { recursive: true, force: true });
  mkdirSync(UNPACKED, { recursive: true });
  const out = npm([
    "pack",
    "--ignore-scripts",
    "--json",
    "--pack-destination",
    UNPACKED,
  ]);
  const report = packReport.parse(JSON.parse(out))[0];
  if (!report) throw new Error("npm pack reported nothing");
  // The tarball is named by its file name, from its own folder: GNU tar (Git's, on Windows)
  // reads a path with a drive letter as a host and a path.
  execFileSync("tar", ["-xzf", report.filename], {
    cwd: UNPACKED,
    stdio: "pipe",
  });
  packed = report.files.map((f) => f.path);
}, 300_000);

describe("the packed package", () => {
  it("holds the bundled entry, its source map and every command's modules", () => {
    expect(packed).toContain("dist/cli/main.js");
    expect(packed).toContain("dist/cli/main.js.map");
    // The implementations the bundle loads when a command runs, and the library entry points
    // other code imports.
    expect(packed).toContain("dist/cli/actions/tasks.js");
    expect(packed).toContain("dist/cli/program.js");
    expect(packed).toContain("dist/mcp/server.js");
    expect(packed).toContain("dist/ui/server/server.js");
    // The rules a review goes by when the factory names none.
    expect(packed).toContain("defaults/review-rules.md");
    // `ofs ui`: its server, its page, and the licenses of the fonts it serves.
    expect(packed).toContain("dist/app/server/server.js");
    expect(packed).toContain("dist/app/page/index.html");
    expect(
      packed.filter((f) => f.startsWith("dist/app/font-licenses/")),
    ).toHaveLength(2);
    expect(
      packed.filter((f) => f.startsWith("dist/cli/actions/")).length,
    ).toBeGreaterThan(20);
  });

  it("needs no install script of its own, and builds its entry in prepare", () => {
    const pkg = manifest.parse(
      JSON.parse(readFileSync(join(REPO, "package.json"), "utf8")),
    );
    // Nothing runs on install; `prepare` (the path a git install and `npm pack` take) builds
    // the file `bin` points at, and writes down which release it is.
    expect(pkg.scripts["install"]).toBeUndefined();
    expect(pkg.scripts["postinstall"]).toBeUndefined();
    expect(pkg.scripts["prepare"]).toBe("npm run build");
    expect(pkg.scripts["build"]).toContain("scripts/bundle-cli.mjs");
    expect(pkg.scripts["build"]).toContain("scripts/build-release.mjs");
    expect(pkg.bin["ofs"]).toBe("dist/cli/main.js");
  });

  it("unpacks to exactly the files npm pack lists, with the entry bin points at", () => {
    expect(filesUnder(PKG).toSorted()).toEqual(packed.toSorted());
    const pkg = manifest.parse(
      JSON.parse(readFileSync(join(PKG, "package.json"), "utf8")),
    );
    // The file npm links as `ofs`, and the line that makes it a program.
    const entry = readFileSync(join(PKG, pkg.bin["ofs"] ?? ""), "utf8");
    expect(entry.startsWith("#!/usr/bin/env node\n")).toBe(true);
  });

  it("imports no package its dependencies do not declare", () => {
    const pkg = manifest.parse(
      JSON.parse(readFileSync(join(PKG, "package.json"), "utf8")),
    );
    // The page (`dist/app/page`) is built for a browser and imports nothing at run time.
    const modules = packed.filter(
      (f) =>
        f.startsWith("dist/") &&
        f.endsWith(".js") &&
        !f.startsWith("dist/app/page/"),
    );
    const undeclared = new Set<string>();
    const used = new Set<string>();
    for (const file of modules)
      for (const name of importedPackages(
        readFileSync(join(PKG, file), "utf8"),
      )) {
        used.add(name);
        if (pkg.dependencies[name] === undefined)
          undeclared.add(`${name} (${file})`);
      }
    expect([...undeclared]).toEqual([]);
    // The scan reads imports at all: the packages the runtime is known to load are among them.
    for (const name of ["zod", "yaml", "ajv", "semver"])
      expect(used.has(name), name).toBe(true);
    // And each declared dependency is in the `node_modules` the commands below resolve from.
    for (const name of Object.keys(pkg.dependencies))
      expect(existsSync(join(REPO, "node_modules", name)), name).toBe(true);
  });

  it("runs ofs --version, --help, tasks and validate from the unpacked package", () => {
    const home = temp("home");
    const cwd = temp("cwd");
    const pkg = manifest.parse(
      JSON.parse(readFileSync(join(PKG, "package.json"), "utf8")),
    );
    const ofs = (args: string[]) =>
      spawnSync(process.execPath, [join(PKG, pkg.bin["ofs"] ?? ""), ...args], {
        cwd,
        encoding: "utf8",
        env: personEnv({ OFS_HOME: home }),
      });
    const version = ofs(["--version"]);
    expect([version.status, version.stderr]).toEqual([0, ""]);
    // The one its build wrote down, when it knew a release: in a checkout without tags it does not.
    const release = join(PKG, "dist", "app", "release.json");
    const source = existsSync(release) ? release : join(PKG, "package.json");
    const built = z
      .object({ version: z.string() })
      .parse(JSON.parse(readFileSync(source, "utf8")));
    expect(version.stdout.trim()).toBe(built.version);
    const help = ofs(["--help"]);
    expect(help.status).toBe(0);
    expect(help.stdout).toContain("  tasks ");
    // A scratch home with no factory in it: the command reads it and says so.
    const tasks = ofs(["tasks"]);
    expect([tasks.status, tasks.stdout]).toEqual([0, "no tasks\n"]);
    // The factory the package ships, checked against the schemas the package ships.
    const valid = ofs(["validate", join(PKG, "examples", "sample-factory")]);
    expect([valid.status, valid.stdout]).toEqual([
      0,
      "valid (0 errors, 0 warnings)\n",
    ]);
  });
});

it("AC1, AC2, AC3: says the version of its build on the command line, of the runner and to the control room", async () => {
  const file = join(PKG, "dist", "app", "release.json");
  const before = existsSync(file) ? readFileSync(file, "utf8") : undefined;
  // One that package.json does not have, so what read that instead is found.
  writeFileSync(file, '{ "version": "98.7.6+5" }');
  const env = personEnv({ OFS_HOME: temp("home"), OFS_NO_OPEN: "1" });
  const entry = join(PKG, "dist", "cli", "main.js");
  const ofs = (...args: string[]) =>
    spawnSync(process.execPath, [entry, ...args], { encoding: "utf8", env })
      .stdout;
  const runner = spawn(
    process.execPath,
    [entry, "start", "--serve", "--port", "0"],
    { env, stdio: ["ignore", "pipe", "inherit"] },
  );
  try {
    let said = "";
    for await (const text of runner.stdout.iterator({
      destroyOnReturn: false,
    })) {
      said += String(text);
      if (said.includes("runner started")) break;
    }
    const port = Number(/127\.0\.0\.1:(\d+)\//.exec(said)?.[1]);
    expect(ofs("--version")).toBe("98.7.6+5\n");
    expect(ofs("status")).toContain(", version 98.7.6+5, since ");
    expect(await json(port, "/api/frame")).toMatchObject({
      version: "98.7.6+5",
    });
  } finally {
    if (runner.exitCode === null) {
      const ended = once(runner, "exit");
      runner.kill();
      await ended;
    }
    if (before === undefined) rmSync(file);
    else writeFileSync(file, before);
  }
});

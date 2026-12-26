import { execFileSync } from "node:child_process";
import {
  copyFileSync,
  cpSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  readFileSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { join, relative, sep } from "node:path";
import { build } from "esbuild";
import { buildOnce, BUILD_TIMEOUT } from "./build-once.js";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterAll, beforeAll, inject } from "vitest";
import type { runCli } from "../../src/cli/program.js";

type Variant = "modules" | "bundle" | "quick";

const REPO = fileURLToPath(new URL("../..", import.meta.url));
const CACHE = join(REPO, "node_modules", ".cache");

// Node resolves the package's dependencies from the checkout's node_modules.
export function newCliBuildRoot(): string {
  mkdirSync(CACHE, { recursive: true });
  return mkdtempSync(join(CACHE, "ofs-cli-test-"));
}

function packageFiles(dir: string): void {
  copyFileSync(join(REPO, "package.json"), join(dir, "package.json"));
  for (const shipped of ["schemas", "defaults"])
    symlinkSync(
      join(REPO, shipped),
      join(dir, shipped),
      process.platform === "win32" ? "junction" : "dir",
    );
}

function mainOf(root: string, variant: Variant): string {
  if (variant === "quick") return quickOf(root);
  return join(root, variant, "dist", "cli", "main.js");
}

/**
 * The CLI for the tests that start it often: the same sources and the same `runCli` as `main.js`,
 * in one file, since most of a start is finding and reading some hundred modules, and with Node's
 * compile cache, filled here once. A process looks for a request to stop, a free slot and new work
 * every 20 ms in place of 500. The path of each module stays the one it has in `dist`, so what is
 * found beside a module (the schemas, a server's entry) is found.
 */
async function buildQuick(root: string): Promise<void> {
  const modules = join(root, "modules", "dist");
  const src = join(REPO, "src");
  await build({
    stdin: {
      contents: 'export { runCli } from "./program.ts";',
      resolveDir: join(src, "cli"),
      sourcefile: "quick.ts",
    },
    bundle: true,
    // The names stay: an error says the name of its class.
    minifySyntax: true,
    minifyWhitespace: true,
    format: "esm",
    platform: "node",
    target: "node24",
    packages: "bundle",
    outfile: join(root, "quick", "cli.mjs"),
    // What a package in CommonJS asks Node for.
    banner: {
      js: 'import { createRequire as ofsRequire } from "node:module"; const require = ofsRequire(import.meta.url);',
    },
    logLevel: "warning",
    plugins: [
      {
        name: "paths-of-dist",
        setup(plugin) {
          plugin.onLoad({ filter: /\.ts$/ }, ({ path }) => {
            if (!path.startsWith(src + sep)) return null;
            const built = join(
              modules,
              relative(src, path).replace(/\.ts$/, ".js"),
            );
            return {
              contents: readFileSync(path, "utf8").replaceAll(
                "import.meta.url",
                JSON.stringify(pathToFileURL(built).href),
              ),
              loader: "ts",
            };
          });
        },
      },
    ],
  });
  const cache = join(root, "quick", "compile-cache");
  writeFileSync(
    quickOf(root),
    `import { enableCompileCache } from "node:module";
enableCompileCache(${JSON.stringify(cache)});
const { runCli } = await import("./cli.mjs");
process.exitCode = await runCli(process.argv.slice(2), undefined, {
  runtime: { pollMs: 20 },
  serve: { entry: process.argv[1] },
});
`,
  );
  // A process writes the cache as it ends, so the first tests, which start several at once, would
  // each compile the whole file. A runner of an empty home that ends at once fills it for them.
  execFileSync(process.execPath, [quickOf(root), "start", "--drain"], {
    env: { ...process.env, OFS_HOME: join(root, "quick", "home") },
    stdio: "pipe",
    timeout: BUILD_TIMEOUT,
  });
}

const quickOf = (root: string) => join(root, "quick", "main.mjs");

/**
 * Runs commands of the quick build in this process, to prepare what a test then starts processes
 * on. A command's modules are read when it first runs, some hundred of them one by one from the
 * sources; the build is one file.
 */
async function prepareWith(
  root: string,
  env: NodeJS.ProcessEnv,
  commands: readonly string[][],
): Promise<{ code: number; out: string; err: string }> {
  const quick: { runCli: typeof runCli } = await import(
    pathToFileURL(join(root, "quick", "cli.mjs")).href
  );
  const ran = { code: 0, out: "", err: "" };
  const io = {
    stdout: (text: string) => void (ran.out += text),
    stderr: (text: string) => void (ran.err += text),
  };
  for (const args of commands) {
    ran.code = await quick.runCli(args, io, { env, interactive: true });
    if (ran.code !== 0) break;
  }
  return ran;
}

async function buildCli(root: string, variant: Variant): Promise<void> {
  const modules = join(root, "modules");
  const output = join(modules, "dist");
  await buildOnce(modules, () => {
    packageFiles(modules);
    execFileSync(
      process.execPath,
      [
        join(REPO, "node_modules", "typescript", "bin", "tsc"),
        "-p",
        "tsconfig.build.json",
        "--outDir",
        output,
      ],
      { cwd: REPO, stdio: "pipe", timeout: BUILD_TIMEOUT },
    );
  });
  if (variant === "quick")
    await buildOnce(join(root, "quick"), () => buildQuick(root));
  if (variant !== "bundle") return;
  const bundle = join(root, "bundle");
  const entry = mainOf(root, "bundle");
  await buildOnce(bundle, () => {
    // Bundling overwrites cli/main.js. Keep the emitted tree for tests that run it directly.
    packageFiles(bundle);
    cpSync(output, join(bundle, "dist"), { recursive: true });
    execFileSync(
      process.execPath,
      [join(REPO, "scripts", "bundle-cli.mjs"), "--outfile", entry],
      { cwd: REPO, stdio: "pipe", timeout: BUILD_TIMEOUT },
    );
  });
}

/** The CLI entries on disk, available after this suite's setup. */
export function useBuiltCli(variant: Variant, timeout = BUILD_TIMEOUT) {
  let own: string | undefined;
  let root: string;
  beforeAll(async () => {
    const shared = inject("testBuildRoot");
    root = shared ?? (own = newCliBuildRoot());
    await buildCli(root, variant);
  }, timeout);
  afterAll(() => {
    if (own !== undefined) rmSync(own, { recursive: true, force: true });
  });
  return {
    entry: () => mainOf(root, variant),
    modules: () => mainOf(root, "modules"),
    /** Runs commands of the `quick` variant in this process, up to the first that fails: its code, and what all printed. */
    prepare: (env: NodeJS.ProcessEnv, ...commands: string[][]) =>
      prepareWith(root, env, commands),
  };
}

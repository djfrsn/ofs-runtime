import { execFileSync } from "node:child_process";
import {
  copyFileSync,
  cpSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
} from "node:fs";
import { join } from "node:path";
import { buildOnce, BUILD_TIMEOUT } from "./build-once.js";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, inject } from "vitest";

type Variant = "modules" | "bundle";

const REPO = fileURLToPath(new URL("../..", import.meta.url));
const CACHE = join(REPO, "node_modules", ".cache");

// Node resolves the package's dependencies from the checkout's node_modules.
export function newCliBuildRoot(): string {
  mkdirSync(CACHE, { recursive: true });
  return mkdtempSync(join(CACHE, "ofs-cli-test-"));
}

function packageFiles(dir: string): void {
  copyFileSync(join(REPO, "package.json"), join(dir, "package.json"));
  symlinkSync(
    join(REPO, "schemas"),
    join(dir, "schemas"),
    process.platform === "win32" ? "junction" : "dir",
  );
}

function mainOf(root: string, variant: Variant): string {
  return join(root, variant, "dist", "cli", "main.js");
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
  if (variant === "modules") return;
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
  };
}

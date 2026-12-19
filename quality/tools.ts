/**
 * The environment the gate's tools run in: this repository's own `node_modules/.bin` comes first
 * on the path, so `node quality/ratchet.ts` finds the same pinned tools as `npm run pins` does.
 */
import { readFileSync } from "node:fs";
import { delimiter, join } from "node:path";
import { z } from "zod";

export function toolEnvironment(): NodeJS.ProcessEnv {
  const bin = join(process.cwd(), "node_modules", ".bin");
  const path = process.env["PATH"] ?? "";
  return { ...process.env, PATH: `${bin}${delimiter}${path}` };
}

/** The package that installs each tool the gate runs. */
const TOOL_PACKAGES = {
  tsc: "typescript",
  oxlint: "oxlint",
  biome: "@biomejs/biome",
  knip: "knip",
  vitest: "vitest",
} satisfies Record<string, string>;

/** The `bin` of a package.json: one script, or scripts by command name. */
const PackageBin = z.object({
  bin: z.union([
    z.string().transform((script) => ({ script, byName: undefined })),
    z
      .record(z.string(), z.string())
      .transform((byName) => ({ script: undefined, byName })),
  ]),
});

/** A process to start: the program and its arguments. */
export interface ToolCommand {
  command: string;
  args: string[];
}

function isTool(name: string): name is keyof typeof TOOL_PACKAGES {
  return Object.hasOwn(TOOL_PACKAGES, name);
}

/**
 * How to start a tool of this repository: node with the tool's own script, as its package's
 * `bin` names it. A bare name does not start on Windows, where `node_modules/.bin` holds `.cmd`
 * shims that `spawnSync` cannot run without a shell. Other commands (`git`, `node`) are kept.
 */
export function toolCommand(
  name: string,
  args: readonly string[],
): ToolCommand {
  if (!isTool(name)) return { command: name, args: [...args] };
  const pkg = TOOL_PACKAGES[name];
  const dir = join(process.cwd(), "node_modules", pkg);
  const { bin } = PackageBin.parse(
    JSON.parse(readFileSync(join(dir, "package.json"), "utf8")),
  );
  const script = bin.script ?? bin.byName?.[name];
  if (script === undefined)
    throw new Error(`${pkg} names no ${name} script in its package.json`);
  return { command: process.execPath, args: [join(dir, script), ...args] };
}

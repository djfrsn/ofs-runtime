/**
 * Proves that each gate rejects what it exists to reject, and for the right reason. A gate that
 * is green on every input proves nothing: each fixture under quality/fixtures is wrong in one
 * known way, and this script fails when a check accepts it or rejects it for another reason.
 */
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { toolCommand, toolEnvironment } from "./tools.ts";

interface Rejection {
  /** What the fixture gets wrong. */
  readonly name: string;
  readonly command: string;
  readonly args: readonly string[];
  /** Text the output must hold: the reason for the rejection. */
  readonly expects: string;
}

const FIXTURES = join("quality", "fixtures");
const SCRATCH = join("quality", ".floor");
const UNFORMATTED = join(SCRATCH, "unformatted.ts");
const LINT = ["--config", ".oxlintrc.json"];

const REJECTIONS: readonly Rejection[] = [
  {
    name: "a parameter with no type",
    command: "tsc",
    args: ["--noEmit", "--project", join(FIXTURES, "unsafe", "tsconfig.json")],
    expects: "error TS7006",
  },
  {
    name: "a property read through an index signature (the stricter flags)",
    command: "tsc",
    args: ["--noEmit", "--project", join(FIXTURES, "strict", "tsconfig.json")],
    expects: "error TS4111",
  },
  {
    name: "a dependency cycle",
    command: "oxlint",
    args: [
      ...LINT,
      join(FIXTURES, "lint", "cycle-a.ts"),
      join(FIXTURES, "lint", "cycle-b.ts"),
    ],
    expects: "import(no-cycle)",
  },
  {
    name: "a rule of the anti-slop plugin",
    command: "oxlint",
    args: [...LINT, join(FIXTURES, "lint", "anti-slop.ts")],
    expects: "anti-slop(no-shape-in-symbol-names)",
  },
  {
    name: "a promise nobody awaits (the type-aware pass)",
    command: "oxlint",
    args: [
      "--type-aware",
      "--config",
      ".oxlintrc.type-aware.json",
      join(FIXTURES, "lint", "floating.ts"),
    ],
    expects: "typescript(no-floating-promises)",
  },
  {
    name: "an export nothing imports",
    command: "knip",
    args: ["--no-progress", "--directory", join(FIXTURES, "unused")],
    expects: "Unused exports",
  },
  {
    name: "a file the formatter would change",
    command: "biome",
    args: ["format", UNFORMATTED],
    expects: "Formatter would have printed",
  },
  {
    name: "coverage under the floor",
    command: "vitest",
    args: [
      "run",
      "--coverage",
      "--config",
      join(FIXTURES, "coverage", "vitest.config.ts"),
    ],
    expects: "does not meet global threshold",
  },
];

function verify(rejection: Rejection): void {
  const { command, args } = toolCommand(rejection.command, rejection.args);
  const result = spawnSync(command, args, {
    encoding: "utf8",
    env: toolEnvironment(),
    stdio: "pipe",
  });
  if (result.error !== undefined) throw result.error;
  if (result.status === 0) {
    throw new Error(`the gate accepted: ${rejection.name}`);
  }
  const output = `${result.stdout}${result.stderr}`;
  if (!output.includes(rejection.expects)) {
    throw new Error(
      `the gate rejected ${rejection.name} for another reason:\n${output}`,
    );
  }
  console.log(`rejected: ${rejection.name}`);
}

// The formatter checks the files its configuration names, and a wrong file kept under one of
// those names would fail `npm run format:check` itself. The fixture is therefore stored under
// another extension and copied to a scratch name for this run only.
mkdirSync(SCRATCH, { recursive: true });
try {
  copyFileSync(join(FIXTURES, "format", "bad.ts.txt"), UNFORMATTED);
  for (const rejection of REJECTIONS) verify(rejection);
} finally {
  rmSync(SCRATCH, { recursive: true, force: true });
}

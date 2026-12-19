/**
 * The shells a command stage may name (`x-ofs.run.shell`), the argument list each one is started
 * with, and the check that a factory's shells exist on this machine.
 *
 * A command stage is never started through `spawn(..., { shell: true })`: the shell the factory
 * named is the program, and the command is one argument to it. `pwsh`, `powershell` and `cmd`
 * are covered by tests of the argument list only; nothing of this runtime has run on Windows
 * (docs/execution.md).
 */
import { accessSync, constants, statSync } from "node:fs";
import { delimiter, isAbsolute, join } from "node:path";
import type {
  Diagnostic,
  EffectiveFactory,
  Scope,
  Stage,
} from "../model/types.js";
import { runSettings, type RunShell } from "./config.js";

/** The program and its arguments; the command is the last argument. */
export interface ShellArgv {
  file: string;
  args: string[];
}

/** The flags each shell takes before the command, as a non-interactive one-shot. */
const SHELL_FLAGS = {
  sh: ["-c"],
  bash: ["-c"],
  pwsh: ["-NoProfile", "-NonInteractive", "-Command"],
  powershell: ["-NoProfile", "-NonInteractive", "-Command"],
  cmd: ["/d", "/s", "/c"],
} satisfies Record<RunShell, string[]>;

/** How the shell is started with `command` as its argument. */
export function shellArgv(shell: RunShell, command: string): ShellArgv {
  return { file: shellProgram(shell), args: [...SHELL_FLAGS[shell], command] };
}

/** The program name of a shell: what is looked for on `PATH`. */
function shellProgram(shell: RunShell): string {
  return shell === "cmd" ? "cmd.exe" : shell;
}

/** Whether `path` is a file this process may execute. */
function executable(path: string): boolean {
  try {
    if (!statSync(path).isFile()) return false;
    accessSync(path, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

/**
 * Whether the shell program can be found on this machine: an absolute name as it is, any other
 * name on `PATH` (with `PATHEXT` on Windows, where `cmd` is named `cmd.exe`).
 */
export function shellFound(
  shell: RunShell,
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  const program = shellProgram(shell);
  if (isAbsolute(program)) return executable(program);
  const path = env["PATH"] ?? env["Path"] ?? "";
  const extensions = (env["PATHEXT"] ?? "").split(";").filter((e) => e !== "");
  const suffixes = extensions.length > 0 ? ["", ...extensions] : [""];
  for (const dir of path.split(delimiter).filter((d) => d !== "")) {
    for (const suffix of suffixes)
      if (executable(join(dir, program + suffix))) return true;
  }
  return false;
}

/** A leaf stage and the JSON pointer of the stage object in `factory.yaml`. */
interface LeafAt {
  stage: Stage;
  pointer: string;
}

/** Every leaf stage of the blueprint with its pointer, outermost scope first. */
function leafStages(scope: Scope, at: string): LeafAt[] {
  return Object.values(scope.stages).flatMap((stage) => {
    const stageAt = `${at}/stages/${stage.name.replaceAll("/", "~1")}`;
    return stage.kind === "scope"
      ? leafStages(stage.scope, stageAt)
      : [{ stage, pointer: stageAt }];
  });
}

/** The `x-ofs.run` of a stage; a malformed one is reported by `ofs validate`, not here. */
function runOf(stage: Stage): ReturnType<typeof runSettings> {
  try {
    return runSettings(stage);
  } catch {
    return undefined;
  }
}

/**
 * Each shell a command stage of the factory names and this machine does not have. Run before a
 * task starts (`Runtime.prepare`, so `ofs doctor` too), because a missing shell fails every
 * visit of that stage and there is nobody to ask again.
 */
export function checkRunShells(
  factory: Pick<EffectiveFactory, "blueprint">,
  env: NodeJS.ProcessEnv = process.env,
): Diagnostic[] {
  if (!factory.blueprint) return [];
  const out: Diagnostic[] = [];
  const seen = new Map<RunShell, boolean>();
  for (const { stage, pointer } of leafStages(
    factory.blueprint.root,
    "/blueprint",
  )) {
    const spec = runOf(stage);
    if (!spec) continue;
    const found = seen.get(spec.shell) ?? shellFound(spec.shell, env);
    seen.set(spec.shell, found);
    if (found) continue;
    out.push({
      code: "commands/shell-missing",
      severity: "error",
      message: `Stage \`${stage.name}\` runs its command with \`${spec.shell}\`, which is not on this machine's PATH. Install it, or name a shell this machine has.`,
      file: "factory.yaml",
      pointer: `${pointer}/x-ofs/run/shell`,
    });
  }
  return out;
}

/**
 * The shells a command stage may name (`x-ofs.run.shell`), the argument list each one is started
 * with, and the check that a factory's shells exist on this machine.
 *
 * A command stage is never started through `spawn(..., { shell: true })`: the shell the factory
 * named is the program, and the command is one argument to it. On Windows `sh` and `bash` are
 * Git for Windows' only: `System32\bash.exe` starts WSL, a Linux machine of its own, and does
 * not count (docs/execution.md).
 */
import { accessSync, constants, statSync } from "node:fs";
import { delimiter, isAbsolute, join, win32 } from "node:path";
import type {
  Diagnostic,
  EffectiveFactory,
  Scope,
  Stage,
} from "../model/types.js";
import { runSettings, type RunShell } from "./config.js";

/** The program and its arguments; the command is in the last argument. */
export interface ShellArgv {
  file: string;
  args: string[];
  /**
   * Pass the arguments as written, without Node's quoting for the C runtime's rules (Windows
   * only: `cmd` reads its command line its own way).
   */
  verbatim?: boolean;
}

/**
 * The PowerShell lines after a command, so that the exit code is the command's: `-Command`
 * exits 1 for a native program's non-zero code, whatever the code was. A last statement that
 * succeeded exits 0; a native program that failed, with its own code; a failed cmdlet, 1.
 */
const POWERSHELL_EXIT = [
  "$ofsSucceeded = $?",
  "if ($ofsSucceeded) { exit 0 }",
  "if ($LASTEXITCODE -is [int] -and $LASTEXITCODE -ne 0) { exit $LASTEXITCODE }",
  "exit 1",
].join("\n");

/**
 * The command as PowerShell's `-EncodedCommand` takes it: base64 of UTF-16LE. One argument of
 * letters and digits reaches PowerShell unchanged on every platform, where `-Command <text>`
 * goes through two quoting rules on Windows and loses double quotes on the way.
 */
function encodePowerShell(command: string): string {
  return Buffer.from(`${command}\n${POWERSHELL_EXIT}`, "utf16le").toString(
    "base64",
  );
}

/**
 * How the shell is started with `command`: the program as found on this machine (`shellPath`,
 * or the bare name when it was not found, so that starting it fails naming it) and its
 * arguments.
 */
export function shellArgv(
  shell: RunShell,
  command: string,
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
): ShellArgv {
  const file = shellPath(shell, env, platform) ?? shellProgram(shell, platform);
  switch (shell) {
    case "sh":
    case "bash":
      return { file, args: ["-c", command] };
    case "pwsh":
    case "powershell":
      return {
        file,
        args: [
          "-NoProfile",
          "-NonInteractive",
          "-EncodedCommand",
          encodePowerShell(command),
        ],
      };
    case "cmd":
      // As Node starts `cmd` for `shell: true`: the whole command in one pair of quotes, which
      // `/s` strips, and no other quoting.
      return { file, args: ["/d", "/s", "/c", `"${command}"`], verbatim: true };
  }
}

/** The program name of a shell: what is looked for on `PATH`. */
function shellProgram(shell: RunShell, platform: NodeJS.Platform): string {
  if (shell === "cmd") return "cmd.exe";
  return platform === "win32" ? `${shell}.exe` : shell;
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

/** The value of an environment variable whatever the case of its name, as Windows reads it. */
function envValue(env: NodeJS.ProcessEnv, name: string): string | undefined {
  const lower = name.toLowerCase();
  const key = Object.keys(env).find((k) => k.toLowerCase() === lower);
  return key === undefined ? undefined : env[key];
}

/**
 * Whether a folder is one of Windows' own that hold the `bash.exe` which starts WSL
 * (`System32`, `WindowsApps`): that is a Linux machine of its own, not a shell of this one.
 */
function wslFolder(dir: string, env: NodeJS.ProcessEnv): boolean {
  const folder = win32.normalize(dir).toLowerCase().replace(/\\+$/, "");
  const root = envValue(env, "SystemRoot");
  if (root !== undefined) {
    const system = win32.join(root, "System32").toLowerCase();
    if (folder === system || folder.startsWith(`${system}\\`)) return true;
  }
  return folder.endsWith("\\windowsapps");
}

/**
 * Where Git for Windows keeps `sh.exe` and `bash.exe` when they are not on `PATH`: under the
 * install folders Windows names (`ProgramFiles`, `ProgramW6432`, `LOCALAPPDATA\Programs`).
 */
function gitForWindowsFolders(env: NodeJS.ProcessEnv): string[] {
  const local = envValue(env, "LOCALAPPDATA");
  const roots = [
    envValue(env, "ProgramFiles"),
    envValue(env, "ProgramW6432"),
    local === undefined ? undefined : win32.join(local, "Programs"),
  ].filter((root): root is string => root !== undefined && root !== "");
  return roots.flatMap((root) => [
    win32.join(root, "Git", "bin"),
    win32.join(root, "Git", "usr", "bin"),
  ]);
}

/**
 * The folders a shell's program is looked for in: `PATH`'s absolute entries; on Windows, for
 * `sh` and `bash`, without WSL's folders and then with Git for Windows' install folders.
 */
function searchFolders(
  shell: RunShell,
  env: NodeJS.ProcessEnv,
  windows: boolean,
): string[] {
  const posixShell = shell === "sh" || shell === "bash";
  const dirs = (envValue(env, "PATH") ?? "")
    .split(windows ? ";" : delimiter)
    .filter((dir) => dir !== "" && isAbsolute(dir));
  if (!windows || !posixShell) return dirs;
  return [
    ...dirs.filter((dir) => !wslFolder(dir, env)),
    ...gitForWindowsFolders(env),
  ];
}

/**
 * The absolute path of the shell's program on this machine, or undefined when it has none: the
 * name looked for in `searchFolders` (with `PATHEXT` on Windows), and on Windows `cmd` also at
 * `ComSpec`.
 */
export function shellPath(
  shell: RunShell,
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
): string | undefined {
  const program = shellProgram(shell, platform);
  const windows = platform === "win32";
  const extensions = windows
    ? (envValue(env, "PATHEXT") ?? "").split(";").filter((e) => e !== "")
    : [];
  const pathJoin = windows ? win32.join : join;
  for (const dir of searchFolders(shell, env, windows))
    for (const suffix of ["", ...extensions]) {
      const candidate = pathJoin(dir, program + suffix);
      if (executable(candidate)) return candidate;
    }
  if (!windows || shell !== "cmd") return undefined;
  const comspec = envValue(env, "ComSpec");
  return comspec !== undefined && executable(comspec) ? comspec : undefined;
}

/** Whether the shell program can be found on this machine (`shellPath`). */
export function shellFound(
  shell: RunShell,
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  return shellPath(shell, env) !== undefined;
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

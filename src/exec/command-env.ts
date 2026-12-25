/**
 * The environment of a command the runtime runs for a factory: a stage's `x-ofs.checks`, a gate's
 * `x-ofs.openIf`, a proof command (`src/proof/collect.ts`) and the checks of a benchmark task
 * (`src/measure/trial-exam.ts`).
 *
 * Their output is written to the event log, stored as a blob and put into the agent's next
 * prompt, so they are not given the runtime's own environment: a check that prints a credential
 * would put it there. They get two groups and nothing else: the fixed list below, which is what a
 * shell and the common tools need to work, and the names the machine allows
 * (`commands.env.pass` in `$OFS_HOME/config.yaml`). See docs/config.md.
 *
 * On top of both, every command is told the runtime's own home (`OFS_HOME`) and finds the
 * runtime's own CLI as `ofs` (first on its `PATH`), whatever the two groups and the factory say:
 * an `ofs` a command runs is the runtime that runs the command, on the same home.
 *
 * A proof command also loses the agents' model credentials even when `commands.env.pass` names
 * one (decision 238). Agent processes keep their own rule (`buildAgentEnv` in
 * `src/harness/env.ts`) and do not go through here.
 */
import { AGENT_SESSION_MARKER } from "../harness/env.js";
import { ofsHome, ownCliFolder } from "./home.js";

/**
 * The fixed list on a POSIX machine. One group per reason; nothing is added to it without a test
 * that shows a command needs it, and the comment then says so.
 */
const POSIX_BASE_NAMES: readonly string[] = [
  // Finding a program at all: a command runs through `sh -c`, which resolves every name here.
  "PATH",
  // Where a tool keeps its per-user files: npm's `.npmrc` and cache, git's config, ssh's keys.
  "HOME",
  // Who the command runs as; git falls back to it for an author when no identity is configured.
  "USER",
  "LOGNAME",
  // The shell a tool starts for a sub-command of its own.
  "SHELL",
  // Text: the locale decides the encoding of a tool's output and the order it sorts in.
  // `LC_*` covers `LC_ALL`, `LC_CTYPE` and the other categories (a prefix, see `allows`).
  "LANG",
  "LC_*",
  // Time: a command that prints or compares timestamps.
  "TZ",
  // Where a tool writes temporary files; a machine that moved them elsewhere meant it.
  "TMPDIR",
  // What a tool may print: colour and width, and whether it talks to a terminal at all.
  "TERM",
];

/**
 * The fixed list on Windows, compared without regard to case (`allows`). The same groups as
 * above, in the names Windows uses for them.
 */
const WINDOWS_BASE_NAMES: readonly string[] = [
  // Finding a program at all: the search path, and which extensions count as executable.
  "Path",
  "PATHEXT",
  // Where Windows itself is: tools build paths and find the command interpreter from these.
  "SystemRoot",
  "SystemDrive",
  "ComSpec",
  "windir",
  // Who the command runs as, and the per-user folders a tool keeps its settings and cache in.
  "USERPROFILE",
  "USERNAME",
  "HOMEDRIVE",
  "HOMEPATH",
  "APPDATA",
  "LOCALAPPDATA",
  // Machine-wide install locations, which tools resolve other programs against.
  "ProgramData",
  "ProgramFiles",
  "ProgramFiles(x86)",
  // Where a tool writes temporary files.
  "TEMP",
  "TMP",
  // The machine itself: how many jobs a tool may start, and which binaries fit it.
  "NUMBER_OF_PROCESSORS",
  "PROCESSOR_ARCHITECTURE",
  "OS",
];

/** The machine's rule for these commands: which names reach them, and from where. */
export interface CommandEnvRule {
  /** The runtime's own environment; both groups are taken from it. Default `process.env`. */
  parent?: NodeJS.ProcessEnv;
  /** `commands.env.pass`: an exact variable name, or a prefix ending in `*`. */
  pass?: readonly string[];
  /** Which fixed list applies. Default this machine's. */
  platform?: NodeJS.Platform;
}

/** Whether `name` is allowed: an exact entry, or a prefix written with a trailing `*`. */
function allows(
  allowed: readonly string[],
  name: string,
  fold: boolean,
): boolean {
  const key = fold ? name.toUpperCase() : name;
  return allowed.some((entry) => {
    const allow = fold ? entry.toUpperCase() : entry;
    return allow.endsWith("*")
      ? key.startsWith(allow.slice(0, -1))
      : key === allow;
  });
}

/** The key `env` holds `name` under: on Windows (`fold`) in whatever case it is written. */
function keyOf(
  env: NodeJS.ProcessEnv,
  name: string,
  fold: boolean,
): string | undefined {
  return Object.keys(env).find((key) =>
    fold ? key.toUpperCase() === name : key === name,
  );
}

/** Sets the runtime's home, and puts the folder of its own `ofs` first on the search path. */
function addOwn(env: NodeJS.ProcessEnv, home: string, fold: boolean): void {
  const given = keyOf(env, "OFS_HOME", fold);
  if (given !== undefined) delete env[given];
  env["OFS_HOME"] = home;
  const cli = ownCliFolder(home);
  if (cli === undefined) return;
  const path = keyOf(env, "PATH", fold) ?? "PATH";
  // Without a `PATH` a POSIX shell looks in its own default; naming one folder would end that.
  const rest = env[path] || (fold ? "" : "/usr/bin:/bin");
  env[path] = rest === "" ? cli : `${cli}${fold ? ";" : ":"}${rest}`;
}

/**
 * The environment of one command: the names of both groups, then what the runtime sets for the
 * command itself (`extra`), which wins over both, then the runtime's home and its own `ofs`,
 * which win over everything. It only builds the environment: the folder it puts on the path is
 * written when a command starts (`commands.ts`).
 */
export function buildCommandEnv(
  rule: CommandEnvRule = {},
  extra: NodeJS.ProcessEnv = {},
): NodeJS.ProcessEnv {
  const parent = rule.parent ?? process.env;
  const fold = (rule.platform ?? process.platform) === "win32";
  const allowed = [
    ...(fold ? WINDOWS_BASE_NAMES : POSIX_BASE_NAMES),
    ...(rule.pass ?? []),
  ];
  const env: NodeJS.ProcessEnv = {};
  for (const [name, value] of Object.entries(parent)) {
    if (value !== undefined && allows(allowed, name, fold)) env[name] = value;
  }
  // The agent-session marker is the runtime's own and is kept exactly as the runtime has it: a
  // command started by a runtime that runs inside an agent session still cannot answer a gate
  // (`src/runtime/human.ts`).
  const marker = parent[AGENT_SESSION_MARKER];
  if (marker !== undefined) env[AGENT_SESSION_MARKER] = marker;
  for (const [name, value] of Object.entries(extra)) {
    if (value === undefined) continue;
    // One spelling of a name on Windows: `Temp` beside `TEMP` would be a second answer.
    const given = fold ? keyOf(env, name.toUpperCase(), fold) : undefined;
    if (given !== undefined) delete env[given];
    env[name] = value;
  }
  addOwn(env, ofsHome(parent), fold);
  return env;
}

/**
 * The names a command would be given on this machine, sorted. Never the values: `ofs doctor`
 * prints this so a person can see why a tool that needs a variable does not find it.
 */
export function commandEnvNames(rule: CommandEnvRule = {}): string[] {
  return Object.keys(buildCommandEnv(rule)).toSorted((a, b) =>
    a.localeCompare(b),
  );
}

/**
 * Starts an agent where some folders of the machine are not there, whatever program reads them and
 * whether or not the agent asks first: a mount namespace on Linux (bubblewrap), a profile of
 * `sandbox-exec` on macOS. The permission policy only answers an agent that asks.
 *
 * Everything else is as without it: the network, the person's home with the agent's sign-in, and
 * writing outside the workspace.
 */
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, sep } from "node:path";
import type { AdapterConfig } from "./adapters.js";
import type { AdapterStart, LaunchedAs } from "./launch.js";
import { canonicalPath } from "./permissions-paths.js";

/** What a confined agent finds of the machine. */
export interface Confinement {
  /** Folders that are empty to it (Linux) or refused (macOS). */
  hide: readonly string[];
  /** Folders inside those that it works in. */
  work: readonly string[];
  /** Folders or files inside those that it only reads: the programs it is made of. */
  read: readonly string[];
}

const isIn = (path: string, folder: string): boolean =>
  path === folder ||
  path.startsWith(folder.endsWith(sep) ? folder : folder + sep);

/** The folders that are there, links resolved, without those that lie in another one. */
function outermost(paths: readonly string[]): string[] {
  const all = [
    ...new Set(paths.filter((p) => existsSync(p)).map(canonicalPath)),
  ];
  return all.filter((p) => !all.some((other) => other !== p && isIn(p, other)));
}

/** Those of `paths` that are hidden without being shown again. */
const inside = (paths: readonly string[], hidden: readonly string[]) =>
  outermost(paths).filter((p) => hidden.some((folder) => isIn(p, folder)));

function bubblewrap(
  start: AdapterStart,
  { hide, work, read }: Confinement,
): LaunchedAs {
  const hidden = outermost(hide);
  const mounts = [
    ...hidden.flatMap((folder) => ["--tmpfs", folder]),
    ...inside(read, hidden).flatMap((path) => ["--ro-bind", path, path]),
    ...inside(work, hidden).flatMap((path) => ["--bind", path, path]),
  ];
  // Without its own process table it could read a hidden folder through another process's root.
  const system = "--dev-bind / / --unshare-pid --proc /proc --die-with-parent";
  const args = [...system.split(" "), ...mounts, "--chdir", start.cwd, "--"];
  return { command: "bwrap", args: [...args, start.command, ...start.args] };
}

/** Every folder above `path`, whose names a program looks up on the way to it. */
function above(path: string): string[] {
  const folders: string[] = [];
  for (let at = dirname(path); at !== dirname(at); at = dirname(at))
    folders.push(at);
  return folders;
}

/** A line of a `sandbox-exec` profile for each path. */
const rule = (
  what: string,
  how: "subpath" | "literal",
  paths: readonly string[],
): string[] =>
  paths.map((path) => `(${what} (${how} ${JSON.stringify(path)}))`);

function seatbelt(
  start: AdapterStart,
  { hide, work, read }: Confinement,
): LaunchedAs {
  const hidden = outermost(hide);
  const reads = inside(read, hidden);
  const works = inside(work, hidden);
  // The last rule that matches a request decides it.
  const profile = [
    "(version 1)",
    "(allow default)",
    ...rule("deny file-read* file-write*", "subpath", hidden),
    ...rule("allow file-read-metadata", "literal", [
      ...new Set([...reads, ...works].flatMap(above)),
    ]),
    ...rule("allow file-read*", "subpath", reads),
    ...rule("allow file-read* file-write*", "subpath", works),
  ];
  return {
    command: "/usr/bin/sandbox-exec",
    args: ["-p", profile.join("\n"), start.command, ...start.args],
  };
}

/** The command that starts an agent confined; undefined on a system without a sandbox of ours. */
export function confined(
  start: AdapterStart,
  confinement: Confinement,
  platform: NodeJS.Platform = process.platform,
): LaunchedAs | undefined {
  if (platform === "linux") return bubblewrap(start, confinement);
  if (platform === "darwin") return seatbelt(start, confinement);
  return undefined;
}

/** Why no agent can be confined on this machine; undefined when one can. It starts one to know. */
export function sandboxProblem(
  env: NodeJS.ProcessEnv,
  platform: NodeJS.Platform = process.platform,
): string | undefined {
  const start = { command: process.execPath, args: ["-e", ""], cwd: "/" };
  const probe = confined(start, { hide: [], work: [], read: [] }, platform);
  if (probe === undefined) return `there is no sandbox for ${platform}`;
  const ran = spawnSync(probe.command, probe.args, {
    env,
    encoding: "utf8",
    timeout: 20_000,
  });
  if (ran.error !== undefined)
    return `${probe.command} cannot be started: ${ran.error.message}`;
  if (ran.status === 0) return undefined;
  const said = ran.stderr.trim().split("\n").at(-1) ?? "";
  return `${probe.command} does not work here: ${said}`;
}

/** The adapters, each started the way `launch` says. */
export function launchedBy(
  adapters: Readonly<Record<string, AdapterConfig>>,
  launch: AdapterConfig["launch"],
): Record<string, AdapterConfig> {
  return Object.fromEntries(
    Object.entries(adapters).map(([name, adapter]) => [
      name,
      launch === undefined ? adapter : { ...adapter, launch },
    ]),
  );
}

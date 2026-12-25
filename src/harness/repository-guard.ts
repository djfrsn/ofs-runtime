/**
 * Keeps an agent from running beside files of the repository that let it do things without asking
 * the runtime (`AgentWays.repositoryFiles`), such as Antigravity's hooks: the permission policy
 * would decide nothing there and the record would show no refusal. Three times:
 *
 * - before a turn, which fails when there is such a file;
 * - when the agent asks to write one, which is refused;
 * - at each tool call of a turn, which is cut when such a file has appeared all the same (a script
 *   of the agent's wrote it).
 */
import { existsSync } from "node:fs";
import path from "node:path";
import type { SessionUpdate } from "@agentclientprotocol/sdk";
import type { AgentWays } from "./agent-ways.js";
import { HarnessError } from "./errors.js";
import type { PermissionDecision, PermissionQuery } from "./permissions.js";

/** `cwd` and, inside a repository, each folder above it up to the repository's root. */
function foldersRead(cwd: string): string[] {
  const folders = [cwd];
  for (let at = cwd; !existsSync(path.join(at, ".git")); ) {
    const above = path.dirname(at);
    // No repository: the folder alone.
    if (above === at) return [cwd];
    folders.push(above);
    at = above;
  }
  return folders;
}

/**
 * Kinds of request that change nothing: a look at such a file is as good as any other. A command that names one is
 * refused even when it only reads, since its text does not say for certain what it does.
 */
const READS = new Set(["read", "search"]);

/** The refusal of a request that names such a file and is no read by a file tool; nothing for any other request. */
export function namesRepositoryFile(
  ways: AgentWays | undefined,
  { kind, command, paths }: PermissionQuery,
): PermissionDecision | undefined {
  if (READS.has(kind)) return undefined;
  // Without regard to case, as the file systems of macOS and Windows find a file.
  const named = [command ?? "", ...paths].map((text) =>
    `/${text}/`.replaceAll("\\", "/").toLowerCase(),
  );
  const file = ways?.repositoryFiles?.find((name) =>
    named.some((text) => {
      const at = `\\W${name.replaceAll(".", "\\.")}(?![\\w.-])`;
      return new RegExp(at).test(text);
    }),
  );
  if (file === undefined) return undefined;
  return {
    action: "deny",
    by: "turn",
    reason: `${file} would let this agent act without asking the runtime, so its edits and commands may not name it`,
  };
}

export class RepositoryGuard {
  private readonly cut = new AbortController();
  private readonly adapter: string;
  private readonly files: string[];
  /** Why the turn was cut, once it was. */
  found: HarnessError | undefined;

  constructor(adapter: string, ways: AgentWays | undefined, cwd: string) {
    this.adapter = adapter;
    const names = ways?.repositoryFiles ?? [];
    this.files =
      names.length === 0
        ? []
        : foldersRead(cwd).flatMap((folder) =>
            names.map((name) => path.join(folder, name)),
          );
  }

  /** Fails when such a file is there. */
  check(): void {
    const error = this.look();
    if (error !== undefined) throw error;
  }

  onUpdate(update: SessionUpdate): void {
    if (this.found !== undefined || !update.sessionUpdate.startsWith("tool_"))
      return;
    this.found = this.look();
    if (this.found !== undefined) this.cut.abort();
  }

  /** The turn's cancel: the caller's, or this guard's. */
  signal(given: AbortSignal | undefined): AbortSignal {
    return given === undefined
      ? this.cut.signal
      : AbortSignal.any([given, this.cut.signal]);
  }

  private look(): HarnessError | undefined {
    const file = this.files.find((name) => existsSync(name));
    if (file === undefined) return undefined;
    const name = file.split(path.sep).slice(-2).join("/");
    return new HarnessError(
      "config",
      this.adapter,
      `The repository holds ${name}, by which ${this.adapter} acts without asking the runtime: the permission policy would not hold, so it runs no turn here. Remove it from the repository, or run this worker on another agent.`,
    );
  }
}

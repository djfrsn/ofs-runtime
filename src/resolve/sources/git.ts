/**
 * A git component source: `{ git: "<owner>/<repo>" | URL, ref?, path? }`. `owner/repo`
 * means GitHub over HTTPS. The repository is fetched shallowly with the `git` CLI into
 * `<cacheDir>/<hash>` and then read as a local registry (at `path` inside it).
 *
 * The cache is reused unless a refresh is requested. Offline, only the cache is used. A
 * fetch that fails without a cached copy is an error naming the source; a failed refresh
 * with a cached copy falls back to the cache with a warning.
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join, posix } from "node:path";
import { fileURLToPath } from "node:url";
import { walkPath } from "../../load/fs.js";
import { ResolveError } from "../errors.js";
import type { ComponentKind } from "../refs.js";
import { RegistrySource } from "./registry.js";
import type { ComponentSource, ComponentVersion } from "./types.js";

export interface GitSourceSpec {
  git: string;
  ref?: string;
  path?: string;
}

export interface GitOptions {
  /** Directory holding one sub-directory per fetched source (`$OFS_HOME/cache/components`). */
  cacheDir: string;
  /** Fetch again even when a cached copy exists. */
  refresh?: boolean;
  /** Never fetch; use only cached copies. */
  offline?: boolean;
  /** Milliseconds allowed for one git command. Default 120 s. */
  timeoutMs?: number;
}

const OWNER_REPO = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const SHA = /^[0-9a-f]{40}$/;
const COMPLETE = ".ofs-fetched";

/** The URL git fetches from. */
function gitUrl(git: string): string {
  return OWNER_REPO.test(git)
    ? `https://github.com/${git.replace(/\.git$/, "")}.git`
    : git;
}

/**
 * The local path of a `file:` address, or undefined for any other address. A well-formed URL
 * (`file:///C:/repo`, as `pathToFileURL` writes it) is read with `fileURLToPath`; a loose one
 * (`file://C:\repo`, `file:///repo` with spaces) is taken as written after the `file://`.
 */
function filePath(url: string): string | undefined {
  const rest = /^file:\/\/(.*)$/.exec(url)?.[1];
  if (rest === undefined) return undefined;
  try {
    return fileURLToPath(url);
  } catch {
    return rest;
  }
}

/** The last segment of a path in either separator, without trailing separators. */
function lastSegment(path: string): string {
  return posix.basename(path.replace(/\\/g, "/").replace(/\/+$/, ""));
}

/** Strips credentials and machine-local paths from a git address for display. */
function describeGit(spec: GitSourceSpec): string {
  let where = spec.git;
  if (!OWNER_REPO.test(where)) {
    const file = filePath(where);
    if (file !== undefined)
      where = `file:${lastSegment(file).replace(/\.git$/, "")}`;
    else if (
      where.startsWith("/") ||
      /^[A-Za-z]:[\\/]/.test(where) ||
      where.startsWith(".")
    )
      where = `local:${lastSegment(where)}`;
    else where = where.replace(/^([A-Za-z][A-Za-z0-9+.-]*:\/\/)[^@/]*@/, "$1");
  }
  return `git:${where}${spec.ref ? `@${spec.ref}` : ""}${spec.path ? `#${spec.path}` : ""}`;
}

function cacheKey(spec: GitSourceSpec): string {
  return createHash("sha256")
    .update(`${gitUrl(spec.git)}\n${spec.ref ?? ""}`)
    .digest("hex")
    .slice(0, 24);
}

interface GitRun {
  ok: boolean;
  detail: string;
}

function runGit(
  args: string[],
  cwd: string | undefined,
  timeoutMs: number,
): GitRun {
  const result = spawnSync("git", args, {
    cwd,
    encoding: "utf8",
    timeout: timeoutMs,
    env: {
      ...process.env,
      GIT_TERMINAL_PROMPT: "0",
      GIT_ASKPASS: "",
      SSH_ASKPASS: "",
      GCM_INTERACTIVE: "never",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  if (result.error) return { ok: false, detail: result.error.message };
  if (result.status !== 0) {
    const lines = `${result.stderr ?? ""}`
      .trim()
      .split("\n")
      .filter((l) => l.trim() !== "");
    return {
      ok: false,
      detail: lines.at(-1) ?? `git exited with ${result.status}`,
    };
  }
  return { ok: true, detail: "" };
}

export class GitSource implements ComponentSource {
  private readonly spec: GitSourceSpec;
  private readonly options: GitOptions;
  readonly warnings: string[] = [];
  readonly description: string;
  private registry: RegistrySource | undefined;

  constructor(spec: GitSourceSpec, options: GitOptions) {
    this.spec = spec;
    this.options = options;
    this.description = describeGit(spec);
    for (const value of [spec.git, spec.ref ?? ""]) {
      if (value.startsWith("-"))
        throw new ResolveError(
          "extends/source-unavailable",
          `component source ${this.description}: a git address or ref must not start with "-"`,
        );
    }
    if (
      spec.path !== undefined &&
      (spec.path.startsWith("/") || spec.path.split("/").includes(".."))
    ) {
      throw new ResolveError(
        "extends/source-unavailable",
        `component source ${this.description}: \`path\` must be relative to the repository root without ".." segments`,
      );
    }
  }

  /** Where the fetched checkout lives. */
  get checkoutDir(): string {
    return join(this.options.cacheDir, cacheKey(this.spec));
  }

  private fetchInto(dir: string): GitRun {
    const timeout = this.options.timeoutMs ?? 120_000;
    const url = gitUrl(this.spec.git);
    const ref = this.spec.ref;
    if (ref !== undefined && SHA.test(ref)) {
      const init = runGit(["init", "--quiet", dir], undefined, timeout);
      if (!init.ok) return init;
      const fetch = runGit(
        [
          "-c",
          "protocol.version=2",
          "fetch",
          "--quiet",
          "--depth",
          "1",
          "--",
          url,
          ref,
        ],
        dir,
        timeout,
      );
      if (!fetch.ok) return fetch;
      return runGit(
        [
          "-c",
          "advice.detachedHead=false",
          "checkout",
          "--quiet",
          "FETCH_HEAD",
        ],
        dir,
        timeout,
      );
    }
    const args = [
      "-c",
      "advice.detachedHead=false",
      "clone",
      "--quiet",
      "--depth",
      "1",
      "--no-tags",
    ];
    if (ref !== undefined) args.push("--branch", ref);
    args.push("--", url, dir);
    return runGit(args, undefined, timeout);
  }

  /** Removes the address and machine-local paths from git's error text. */
  private scrub(detail: string, paths: string[]): string {
    let out = detail;
    const url = gitUrl(this.spec.git);
    const local = filePath(url);
    // git may print a Windows path with either separator.
    const forms = local ? [local, local.replace(/\\/g, "/")] : [];
    for (const value of [url, ...forms, ...paths])
      if (value !== "") out = out.split(value).join("<source>");
    return out
      .replace(
        /(?<![\w+.-])(['"])?([A-Za-z]:[\\/][^\s'"]+)\1?/g,
        (m, _q, path: string) =>
          path.split(/[\\/]/).length > 2 ? "<path>" : m,
      )
      .replace(/(['"])?(\/[^\s'"]+)\1?/g, (m, _q, path: string) =>
        path.split("/").length > 2 ? "<path>" : m,
      );
  }

  /** Fetches into a temporary directory and swaps it in, so a failed fetch never leaves a partial cache. */
  private fetch(): GitRun {
    const target = this.checkoutDir;
    mkdirSync(this.options.cacheDir, { recursive: true });
    const tmp = mkdtempSync(join(this.options.cacheDir, ".fetch-"));
    const checkout = join(tmp, "checkout");
    const run = this.fetchInto(checkout);
    if (!run.ok) {
      rmSync(tmp, { recursive: true, force: true });
      return {
        ok: false,
        detail: this.scrub(run.detail, [checkout, tmp, this.options.cacheDir]),
      };
    }
    writeFileSync(join(checkout, ".git", COMPLETE), `${this.description}\n`);
    rmSync(target, { recursive: true, force: true });
    renameSync(checkout, target);
    rmSync(tmp, { recursive: true, force: true });
    return run;
  }

  private open(): RegistrySource {
    if (this.registry) return this.registry;
    const target = this.checkoutDir;
    const cached = existsSync(join(target, ".git", COMPLETE));
    if (this.options.offline) {
      if (!cached)
        throw new ResolveError(
          "extends/source-unavailable",
          `component source ${this.description} has no cached copy and fetching is disabled (offline); run once without --offline`,
        );
    } else if (!cached || this.options.refresh) {
      const run = this.fetch();
      if (!run.ok) {
        if (!cached)
          throw new ResolveError(
            "extends/source-unavailable",
            `cannot fetch component source ${this.description}: ${run.detail}`,
          );
        this.warnings.push(
          `refreshing component source ${this.description} failed (${run.detail}); using the cached copy`,
        );
      }
    }
    const sub = this.spec.path?.replace(/\/+$/, "");
    if (sub && walkPath(target, sub).kind === "symlink") {
      throw new ResolveError(
        "extends/source-unavailable",
        `component source ${this.description}: \`path\` goes through a symlink; symlinks are not followed`,
      );
    }
    const root = sub ? join(target, ...sub.split("/")) : target;
    this.registry = new RegistrySource(root, this.description);
    return this.registry;
  }

  listVersions(kind: ComponentKind, name: string): ComponentVersion[] {
    return this.open().listVersions(kind, name);
  }

  readFile(version: ComponentVersion, rel: string): string {
    return this.open().readFile(version, rel);
  }
}

import { execFileSync } from "node:child_process";

/** `both` is every package: the runtime and the two pages. */
type Scope = "docs" | "ui" | "app" | "runtime" | "both";

function paths(cwd: string, args: string[]): string[] {
  return execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  })
    .split("\0")
    .filter(Boolean);
}

/** The scope of a change to these files, named from the repository's root. */
export function scopeOf(files: readonly string[]): Scope {
  if (!files.length) return "both";
  if (files.every((file) => file.startsWith("docs/") || file === "README.md"))
    return "docs";
  if (files.every((file) => file.startsWith("ui/src/"))) return "ui";
  if (files.every((file) => file.startsWith("app/src/"))) return "app";
  if (
    files.every(
      (file) => /^(src|test)\//.test(file) && !file.startsWith("src/ui/"),
    )
  )
    return "runtime";
  return "both";
}

/** Compare the whole worktree with the logged base. Count both sides of a rename. */
export function checkpointScope(cwd: string, base: string | undefined): Scope {
  if (!base || !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(base)) return "both";
  try {
    return scopeOf([
      ...paths(cwd, ["diff", "--name-only", "--no-renames", "-z", base, "--"]),
      ...paths(cwd, ["ls-files", "--others", "--exclude-standard", "-z"]),
    ]);
  } catch {
    // Missing history, a plain workspace or too much output to classify safely.
  }
  return "both";
}

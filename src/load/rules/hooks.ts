/**
 * §4 "Hook sources and enforcement", location and access rules:
 * "With `repository`, it MUST be relative to the repository root, use `/` separators,
 * and contain no `..` segment." / "Without `repository`, `path` MUST be absolute for the
 * runner's OS."
 */
import type { Diagnostic, Json } from "../../model/types.js";
import { diag } from "../codes.js";
import { indexedObjects, isObject, isString, pointer } from "../json.js";
import { matchRepo, type RepoIndex } from "./repos.js";

/** POSIX absolute, Windows drive-absolute (`C:\` or `C:/`) or UNC (`\\server\share`). */
export function isAbsoluteForAnyOs(path: string): boolean {
  return (
    path.startsWith("/") ||
    /^[A-Za-z]:[\\/]/.test(path) ||
    path.startsWith("\\\\")
  );
}

function repositoryPathProblem(path: string): string | undefined {
  if (path.includes("\\")) return "must use `/` separators";
  if (isAbsoluteForAnyOs(path) || /^[A-Za-z]:/.test(path))
    return "must be relative to the repository root";
  if (path.split("/").includes("..")) return "must not contain a `..` segment";
  return undefined;
}

/** Checks one `hooks` list found at `listPointer` in `file`. */
export function checkHooks(
  hooks: Json | undefined,
  listPointer: string,
  file: string,
  repos: RepoIndex | undefined,
): Diagnostic[] {
  const out: Diagnostic[] = [];
  for (const [hook, i] of indexedObjects(hooks)) {
    const at = pointer(listPointer, i);
    if (!isString(hook["path"])) continue;
    if (isObject(hook["repository"])) {
      const problem = repositoryPathProblem(hook["path"]);
      if (problem)
        out.push(
          diag(
            "hooks/invalid-repository-path",
            `path ${JSON.stringify(hook["path"])} ${problem}`,
            { file, pointer: pointer(at, "path") },
          ),
        );
      if (repos) {
        const match = matchRepo(repos, hook["repository"]);
        const ref = `${String(hook["repository"]["owner"])}/${String(hook["repository"]["name"])}`;
        if (match.kind === "unknown") {
          out.push(
            diag(
              "hooks/unknown-repository",
              `${ref} is not a repository attached to the factory`,
              { file, pointer: pointer(at, "repository") },
            ),
          );
        } else if (match.kind === "ambiguous") {
          out.push(
            diag(
              "hooks/ambiguous-repository",
              `${ref} exists on several forges (${match.forges.join(", ")}); declare codeForge`,
              { file, pointer: pointer(at, "repository") },
            ),
          );
        }
      }
    } else if (!isAbsoluteForAnyOs(hook["path"])) {
      out.push(
        diag(
          "hooks/path-not-absolute",
          `without repository, path ${JSON.stringify(hook["path"])} must be an absolute path on the runner`,
          { file, pointer: pointer(at, "path") },
        ),
      );
    }
  }
  return out;
}

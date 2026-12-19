/**
 * §5.1 repositories and code forges, and matching of repository references
 * (`requiredRepos`, hook `repository`) against `factory.yaml`.
 */
import type { Diagnostic, JsonObject, RepoRef } from "../../model/types.js";
import { diag } from "../codes.js";
import {
  indexedObjects,
  isString,
  objectList,
  pointer,
  stringList,
} from "../json.js";

export interface RepoIndex {
  repos: RepoRef[];
}

/** Effective forge of a repository entry: its own, or the single factory forge. */
function effectiveForge(
  entry: JsonObject,
  forges: string[],
): string | undefined {
  if (isString(entry["codeForge"])) return entry["codeForge"];
  return forges.length === 1 ? forges[0] : undefined;
}

export function repoIndex(factory: JsonObject): RepoIndex {
  const forges = stringList(factory["codeForges"]);
  const repos = objectList(factory["repositories"]).flatMap((r): RepoRef[] => {
    if (!isString(r["owner"]) || !isString(r["name"])) return [];
    const ref: RepoRef = { owner: r["owner"], name: r["name"] };
    const forge = effectiveForge(r, forges);
    if (forge !== undefined) ref.codeForge = forge;
    if (r["deferred"] === true) ref.deferred = true;
    return [ref];
  });
  return { repos };
}

export type RepoMatch =
  | { kind: "ok"; repo: RepoRef }
  | { kind: "unknown" }
  | { kind: "ambiguous"; forges: string[] };

/** Matches `{ owner, name, codeForge? }` against the factory's repositories. */
export function matchRepo(index: RepoIndex, ref: JsonObject): RepoMatch {
  if (!isString(ref["owner"]) || !isString(ref["name"]))
    return { kind: "unknown" };
  let candidates = index.repos.filter(
    (r) => r.owner === ref["owner"] && r.name === ref["name"],
  );
  if (isString(ref["codeForge"])) {
    // A repository without a known forge matches any requested forge.
    candidates = candidates.filter(
      (r) => r.codeForge === undefined || r.codeForge === ref["codeForge"],
    );
  }
  // Entries repeated with the same forge are one repository (reported as duplicates elsewhere).
  candidates = candidates.filter(
    (r, i) => candidates.findIndex((c) => c.codeForge === r.codeForge) === i,
  );
  const [repo, ...others] = candidates;
  if (repo === undefined) return { kind: "unknown" };
  if (others.length > 0)
    return {
      kind: "ambiguous",
      forges: candidates.map((r) => r.codeForge ?? "(none)"),
    };
  return { kind: "ok", repo };
}

function label(ref: JsonObject): string {
  const forge = isString(ref["codeForge"]) ? ` on ${ref["codeForge"]}` : "";
  return `${String(ref["owner"])}/${String(ref["name"])}${forge}`;
}

/** §5.1: repository entries against `codeForges`. */
export function checkFactoryRepositories(
  factory: JsonObject,
  file: string,
): Diagnostic[] {
  const out: Diagnostic[] = [];
  const declared = Array.isArray(factory["codeForges"]);
  const forges = stringList(factory["codeForges"]);
  const seen = new Map<string, number>();
  (Array.isArray(factory["repositories"])
    ? factory["repositories"]
    : []
  ).forEach((r, i) => {
    if (typeof r !== "object" || r === null || Array.isArray(r)) return;
    const at = pointer("/repositories", i);
    if (forges.length > 1 && !isString(r["codeForge"])) {
      out.push(
        diag(
          "factory/repository-missing-forge",
          `codeForges lists ${forges.length} forges, so this repository must declare codeForge`,
          { file, pointer: at },
        ),
      );
    }
    if (
      declared &&
      isString(r["codeForge"]) &&
      !forges.includes(r["codeForge"])
    ) {
      out.push(
        diag(
          "factory/unknown-forge",
          `codeForge ${JSON.stringify(r["codeForge"])} is not listed in codeForges`,
          { file, pointer: pointer(at, "codeForge") },
        ),
      );
    }
    const key = `${String(r["owner"])}\u0000${String(r["name"])}\u0000${effectiveForge(r, forges) ?? ""}`;
    const first = seen.get(key);
    if (first !== undefined) {
      out.push(
        diag(
          "factory/duplicate-repository",
          `repository ${label(r)} is already declared at /repositories/${first}`,
          { file, pointer: at },
        ),
      );
    } else {
      seen.set(key, i);
    }
  });
  return out;
}

/** §5.1: every `requiredRepos` entry matches exactly one declared repository. */
export function checkRequiredRepos(
  doc: JsonObject,
  index: RepoIndex,
  file: string,
): Diagnostic[] {
  const out: Diagnostic[] = [];
  for (const [ref, i] of indexedObjects(doc["requiredRepos"])) {
    const at = pointer("/requiredRepos", i);
    const match = matchRepo(index, ref);
    if (match.kind === "unknown") {
      out.push(
        diag(
          "repos/unknown-required-repo",
          `${label(ref)} is not a repository declared in factory.yaml`,
          { file, pointer: at },
        ),
      );
    } else if (match.kind === "ambiguous") {
      out.push(
        diag(
          "repos/ambiguous-required-repo",
          `${label(ref)} exists on several forges (${match.forges.join(", ")}); declare codeForge`,
          { file, pointer: at },
        ),
      );
    }
  }
  return out;
}

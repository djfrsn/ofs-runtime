/**
 * Step 2 of a policy: the "always a person" rules over the diff. The conditions `x-ofs.risk` has
 * too are matched by its own matcher; `dependencyChange` is this list's alone.
 */
import { matchesAny } from "../review/glob.js";
import { type DiffStats, ruleMatch } from "../review/risk.js";
import type { NeverRule } from "./policy.js";

/**
 * Files that say what a project depends on, or pin it: manifests and lock files of the common
 * package managers. A pattern without `/` matches the file name in any folder (`glob.ts`).
 */
const DEPENDENCY_FILES: readonly string[] = [
  // JavaScript and TypeScript
  "package.json",
  "package-lock.json",
  "npm-shrinkwrap.json",
  "yarn.lock",
  "pnpm-lock.yaml",
  "pnpm-workspace.yaml",
  "bun.{lock,lockb}",
  "deno.{json,jsonc,lock}",
  // Python
  "requirements*.{txt,in}",
  "constraints*.txt",
  "pyproject.toml",
  "setup.{py,cfg}",
  "Pipfile",
  "Pipfile.lock",
  "{poetry,uv,pdm}.lock",
  "environment.{yml,yaml}",
  // Rust, Go, Ruby, PHP, Elixir, Dart
  "Cargo.{toml,lock}",
  "go.{mod,sum,work}",
  "go.work.sum",
  "Gemfile",
  "Gemfile.lock",
  "*.gemspec",
  "composer.{json,lock}",
  "mix.{exs,lock}",
  "pubspec.{yaml,lock}",
  // JVM and .NET
  "pom.xml",
  "{build,settings}.{gradle,gradle.kts}",
  "gradle.lockfile",
  "libs.versions.toml",
  "build.sbt",
  "*.{csproj,fsproj,vbproj}",
  "packages.config",
  "packages.lock.json",
  "Directory.Packages.props",
  // Swift and Objective-C
  "Package.{swift,resolved}",
  "Podfile",
  "Podfile.lock",
  "Cartfile",
  "Cartfile.resolved",
  // C and C++, Nix, git
  "conanfile.{txt,py}",
  "vcpkg.json",
  "flake.{nix,lock}",
  ".gitmodules",
];

/** Why a rule matches the diff, or undefined when one of its conditions does not hold. */
function neverMatch(
  rule: NeverRule,
  diff: DiffStats,
  testFiles: string[],
): string | undefined {
  const { dependencyChange, ...conditions } = rule;
  const why = ruleMatch(conditions, diff, testFiles);
  if (why === undefined || dependencyChange === undefined) return why;
  const changed = diff.files.find(
    (f) => matchesAny(f.path, DEPENDENCY_FILES) !== undefined,
  );
  if ((changed !== undefined) !== dependencyChange) return undefined;
  const dependency =
    changed === undefined
      ? "no dependency file changed"
      : `dependency file ${changed.path} changed`;
  return why === "" ? dependency : `${why}; ${dependency}`;
}

/** The first rule that matches, numbered from 1 as the author wrote them, and why. */
export function firstNever(
  rules: readonly NeverRule[],
  diff: DiffStats,
  testFiles: string[],
): { rule: string; reason: string } | undefined {
  for (const [i, rule] of rules.entries()) {
    const reason = neverMatch(rule, diff, testFiles);
    if (reason !== undefined) return { rule: `rule ${i + 1}`, reason };
  }
  return undefined;
}

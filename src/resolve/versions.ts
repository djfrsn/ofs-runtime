/**
 * Version selection (§4.1): the selector is an exact version, a semver range, or `latest`
 * (the highest stable release). The highest version admitted by the selector wins.
 */
import semver from "semver";
import { ResolveError } from "./errors.js";

function sortDesc(versions: readonly string[]): string[] {
  return [...versions].sort((a, b) => semver.rcompare(a, b));
}

function listing(versions: readonly string[]): string {
  return versions.length === 0 ? "none" : sortDesc(versions).join(", ");
}

/** Checks that a selector is usable; throws `extends/invalid-selector`. */
export function checkSelector(selector: string, ref: string): void {
  if (
    selector === "latest" ||
    semver.valid(selector) !== null ||
    semver.validRange(selector) !== null
  )
    return;
  throw new ResolveError(
    "extends/invalid-selector",
    `${JSON.stringify(ref)}: ${JSON.stringify(selector)} is not an exact version, a semver range or "latest"`,
  );
}

/** Whether `selector` admits `version`. `latest` admits only the highest stable version of `available`. */
export function admits(
  selector: string,
  version: string,
  available: readonly string[],
): boolean {
  if (selector === "latest") return latest(available) === version;
  if (semver.valid(selector) !== null) return semver.eq(selector, version);
  return (
    semver.validRange(selector) !== null && semver.satisfies(version, selector)
  );
}

function latest(available: readonly string[]): string | undefined {
  return sortDesc(available.filter((v) => semver.prerelease(v) === null))[0];
}

/**
 * Selects a version for `selector` from `available` (valid semver strings).
 * Throws `extends/invalid-selector` or `extends/no-matching-version` (listing the versions).
 */
export function selectVersion(
  selector: string,
  available: readonly string[],
  ref: string,
): string {
  checkSelector(selector, ref);
  let chosen: string | undefined;
  if (selector === "latest") chosen = latest(available);
  else if (semver.valid(selector) !== null)
    chosen = available.find((v) => semver.eq(v, selector));
  else chosen = semver.maxSatisfying([...available], selector) ?? undefined;
  if (chosen === undefined) {
    throw new ResolveError(
      "extends/no-matching-version",
      `${JSON.stringify(ref)}: no version matches ${JSON.stringify(selector)}; available: ${listing(available)}`,
    );
  }
  return chosen;
}

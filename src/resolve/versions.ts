/**
 * Version selection (§4.1): the selector is an exact version, a semver range, or `latest`
 * (the highest stable release). The highest version admitted by the selector wins.
 */
import eq from "semver/functions/eq.js";
import prerelease from "semver/functions/prerelease.js";
import rcompare from "semver/functions/rcompare.js";
import satisfies from "semver/functions/satisfies.js";
import valid from "semver/functions/valid.js";
import maxSatisfying from "semver/ranges/max-satisfying.js";
import validRange from "semver/ranges/valid.js";
import { ResolveError } from "./errors.js";

function sortDesc(versions: readonly string[]): string[] {
  return versions.toSorted((a, b) => rcompare(a, b));
}

function listing(versions: readonly string[]): string {
  return versions.length === 0 ? "none" : sortDesc(versions).join(", ");
}

/** Checks that a selector is usable; throws `extends/invalid-selector`. */
function checkSelector(selector: string, ref: string): void {
  if (
    selector === "latest" ||
    valid(selector) !== null ||
    validRange(selector) !== null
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
  if (valid(selector) !== null) return eq(selector, version);
  return validRange(selector) !== null && satisfies(version, selector);
}

function latest(available: readonly string[]): string | undefined {
  return sortDesc(available.filter((v) => prerelease(v) === null))[0];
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
  else if (valid(selector) !== null)
    chosen = available.find((v) => eq(v, selector));
  else chosen = maxSatisfying([...available], selector) ?? undefined;
  if (chosen === undefined) {
    throw new ResolveError(
      "extends/no-matching-version",
      `${JSON.stringify(ref)}: no version matches ${JSON.stringify(selector)}; available: ${listing(available)}`,
    );
  }
  return chosen;
}

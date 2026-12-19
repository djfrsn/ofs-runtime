/**
 * Pins: the count of findings each file is allowed to keep, by check and by rule. A pin may only
 * fall. A count above its pin is a new finding and fails the gate; a count below its pin fails it
 * too, until the pin is lowered to match, so that a pin always states what the code holds.
 *
 * This file is pure: it runs no tool and reads no file. `collect.ts` produces the findings and
 * `ratchet.ts` is the command.
 */

/** One finding of one check, in one file. */
export interface Finding {
  /** The check that found it: `lint`, `types`, `unused` and so on. */
  readonly check: string;
  /** The file, relative to the repository, with forward slashes. */
  readonly file: string;
  /** The rule or the error code. */
  readonly rule: string;
  /** What to show a person: the line and the message. */
  readonly detail: string;
}

/** The parts of the repository that each have a pin file and one owner. */
export const AREAS = ["runtime", "tests", "ui"] as const;
export type Area = (typeof AREAS)[number];

const UI_PREFIXES = ["src/ui/", "test/ui/", "test/browser/"];

/** The area a file belongs to. Every file belongs to exactly one. */
export function areaOf(file: string): Area {
  if (UI_PREFIXES.some((prefix) => file.startsWith(prefix))) return "ui";
  if (file.startsWith("test/")) return "tests";
  return "runtime";
}

const SEPARATOR = "\t";

/** The key of one pin: a check, a file and a rule. */
export function pinKey(check: string, file: string, rule: string): string {
  return [check, file, rule].join(SEPARATOR);
}

/** The three parts of a pin key. */
export interface PinParts {
  readonly check: string;
  readonly file: string;
  readonly rule: string;
}

/** The check, the file and the rule of a key made by `pinKey`. */
export function pinParts(key: string): PinParts {
  const [check = "", file = "", rule = ""] = key.split(SEPARATOR);
  return { check, file, rule };
}

/** Counts by pin key. A key that is absent counts as zero. */
export type Counts = ReadonlyMap<string, number>;

/** The count of findings for each pin key. */
export function countFindings(
  findings: readonly Finding[],
): Map<string, number> {
  const counts = new Map<string, number>();
  for (const finding of findings) {
    const key = pinKey(finding.check, finding.file, finding.rule);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
}

/** One pin that does not match the code. */
export interface Difference {
  readonly key: string;
  readonly pinned: number;
  readonly found: number;
}

export interface Comparison {
  /** More findings than the pin allows: new findings. */
  readonly raised: readonly Difference[];
  /** Fewer findings than the pin states: the pin must be lowered. */
  readonly stale: readonly Difference[];
}

/**
 * Compares the pins with the findings of the checks that ran. A pin of a check that did not run
 * is left alone, so one check can be run by itself.
 */
export function comparePins(
  pins: Counts,
  found: Counts,
  ranChecks: ReadonlySet<string>,
): Comparison {
  const raised: Difference[] = [];
  const stale: Difference[] = [];
  const keys = new Set([...pins.keys(), ...found.keys()]);
  for (const key of [...keys].toSorted()) {
    if (!ranChecks.has(pinParts(key).check)) continue;
    const pinned = pins.get(key) ?? 0;
    const count = found.get(key) ?? 0;
    if (count > pinned) raised.push({ key, pinned, found: count });
    else if (count < pinned) stale.push({ key, pinned, found: count });
  }
  return { raised, stale };
}

/**
 * The pins after lowering: each pin of a check that ran becomes the count found, and a pin that
 * reaches zero is removed. Lowering never raises: the caller refuses when `comparePins` reports a
 * raised pin.
 */
export function lowerPins(
  pins: Counts,
  found: Counts,
  ranChecks: ReadonlySet<string>,
): Map<string, number> {
  const lowered = new Map<string, number>();
  for (const [key, pinned] of pins) {
    if (!ranChecks.has(pinParts(key).check)) {
      lowered.set(key, pinned);
      continue;
    }
    const count = Math.min(pinned, found.get(key) ?? 0);
    if (count > 0) lowered.set(key, count);
  }
  return lowered;
}

/** The sum of the counts whose key belongs to `area`. */
export function totalOf(counts: Counts, area: Area): number {
  let total = 0;
  for (const [key, count] of counts) {
    if (areaOf(pinParts(key).file) === area) total += count;
  }
  return total;
}

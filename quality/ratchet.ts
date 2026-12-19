/**
 * The command of the pins (see pins.ts and docs/quality.md).
 *
 *   node quality/ratchet.ts check [check...]   fails on a new finding and on a pin that is too high
 *   node quality/ratchet.ts lower [check...]   lowers every pin to what the code holds; never raises
 *   node quality/ratchet.ts init               writes the pin files; refuses when one exists
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { CHECKS, type Check, collect } from "./collect.ts";
import {
  AREAS,
  type Area,
  areaOf,
  comparePins,
  countFindings,
  type Difference,
  type Finding,
  lowerPins,
  pinKey,
  pinParts,
  totalOf,
} from "./pins.ts";

const PIN_FOLDER = join("quality", "pins");
const SHOWN_PER_PIN = 5;

const PinFile = z.record(
  z.string(),
  z.record(z.string(), z.record(z.string(), z.number().int().positive())),
);

function pinPath(area: Area): string {
  return join(PIN_FOLDER, `${area}.json`);
}

function readPins(): Map<string, number> {
  const pins = new Map<string, number>();
  for (const area of AREAS) {
    const path = pinPath(area);
    if (!existsSync(path)) continue;
    const file = PinFile.parse(JSON.parse(readFileSync(path, "utf8")));
    for (const [check, files] of Object.entries(file)) {
      for (const [name, rules] of Object.entries(files)) {
        for (const [rule, count] of Object.entries(rules)) {
          pins.set(pinKey(check, name, rule), count);
        }
      }
    }
  }
  return pins;
}

function writePins(pins: ReadonlyMap<string, number>): void {
  mkdirSync(PIN_FOLDER, { recursive: true });
  for (const area of AREAS) {
    const lines = new Map<string, Map<string, Map<string, number>>>();
    for (const key of [...pins.keys()].toSorted()) {
      const { check, file, rule } = pinParts(key);
      if (areaOf(file) !== area) continue;
      const files = lines.get(check) ?? new Map<string, Map<string, number>>();
      const rules = files.get(file) ?? new Map<string, number>();
      rules.set(rule, pins.get(key) ?? 0);
      files.set(file, rules);
      lines.set(check, files);
    }
    const plain = Object.fromEntries(
      [...lines].map(([check, files]) => [
        check,
        Object.fromEntries(
          [...files].map(([file, rules]) => [file, Object.fromEntries(rules)]),
        ),
      ]),
    );
    writeFileSync(pinPath(area), `${JSON.stringify(plain, null, 2)}\n`);
  }
}

function parseChecks(names: readonly string[]): Set<Check> {
  if (names.length === 0) return new Set(CHECKS);
  const checks = new Set<Check>();
  for (const name of names) {
    const check = CHECKS.find((candidate) => candidate === name);
    if (check === undefined) {
      throw new Error(
        `unknown check ${name}; the checks are ${CHECKS.join(", ")}`,
      );
    }
    checks.add(check);
  }
  return checks;
}

function describe(difference: Difference): string {
  const { check, file, rule } = pinParts(difference.key);
  return `${check}  ${file}  ${rule}: pinned ${difference.pinned}, found ${difference.found}`;
}

function printRaised(
  raised: readonly Difference[],
  findings: readonly Finding[],
): void {
  console.error(
    `\n${raised.length} new finding group(s). A pin never rises: fix the code.\n`,
  );
  for (const difference of raised) {
    console.error(describe(difference));
    const details = findings
      .filter(
        (finding) =>
          pinKey(finding.check, finding.file, finding.rule) === difference.key,
      )
      .slice(0, SHOWN_PER_PIN);
    for (const finding of details) console.error(`    ${finding.detail}`);
  }
}

function printTotals(found: ReadonlyMap<string, number>): void {
  for (const area of AREAS) {
    console.log(`pinned findings, ${area}: ${totalOf(found, area)}`);
  }
}

function checkPins(checks: ReadonlySet<Check>): number {
  const findings = collect(checks);
  const found = countFindings(findings);
  const comparison = comparePins(readPins(), found, checks);
  if (comparison.raised.length > 0) printRaised(comparison.raised, findings);
  if (comparison.stale.length > 0) {
    console.error(
      `\n${comparison.stale.length} pin(s) are higher than the code. Lower them with: npm run pins:lower\n`,
    );
    for (const difference of comparison.stale)
      console.error(describe(difference));
  }
  if (comparison.raised.length > 0 || comparison.stale.length > 0) return 1;
  printTotals(found);
  return 0;
}

function lowerAll(checks: ReadonlySet<Check>): number {
  const findings = collect(checks);
  const found = countFindings(findings);
  const pins = readPins();
  const comparison = comparePins(pins, found, checks);
  if (comparison.raised.length > 0) {
    printRaised(comparison.raised, findings);
    console.error("\nNo pin was changed.");
    return 1;
  }
  writePins(lowerPins(pins, found, checks));
  console.log(`lowered ${comparison.stale.length} pin(s)`);
  return 0;
}

function init(): number {
  const existing = AREAS.map(pinPath).filter((path) => existsSync(path));
  if (existing.length > 0) {
    console.error(
      `init refuses: ${existing.join(", ")} exist. A pin never rises.`,
    );
    return 1;
  }
  const found = countFindings(collect(new Set(CHECKS)));
  writePins(found);
  printTotals(found);
  return 0;
}

function main(args: readonly string[]): number {
  const [command = "check", ...names] = args;
  if (command === "check") return checkPins(parseChecks(names));
  if (command === "lower") return lowerAll(parseChecks(names));
  if (command === "init") return init();
  console.error("usage: node quality/ratchet.ts check|lower|init [check...]");
  return 2;
}

process.exitCode = main(process.argv.slice(2));

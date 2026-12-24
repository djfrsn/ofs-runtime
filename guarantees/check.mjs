#!/usr/bin/env node
/**
 * Checks what an application promises about itself (docs/guarantees.md).
 *
 *   node guarantees/check.mjs [--file <path>] [--only <id>...] [--kind <kind>...] [--json]
 *                             [--update-pins] [--base <commit>]
 *
 * Exits 0 when every guarantee it ran is kept, 1 when any is broken, and 2 when any could not be
 * measured, a pin could not be moved, or nothing could be run. It needs no factory, and writes
 * nothing but the pins it is told to move and, with --base, a temporary worktree it removes.
 */
import { constants } from "node:os";
import { resolve } from "node:path";
import { openBase } from "./base.mjs";
import { InvalidError, KINDS, readGuarantees, VERSION } from "./format.mjs";
import { judge } from "./judge.mjs";
import { killRunning } from "./run-command.mjs";

const USAGE =
  "usage: node guarantees/check.mjs [--file <path>] [--only <id>...] [--kind <kind>...] [--json] [--update-pins] [--base <commit>]";
const SWITCHES = new Set(["--json", "--update-pins"]);
const LISTS = new Set(["--file", "--only", "--kind", "--base"]);

/** The flags with their values: what follows a flag, up to the next flag, is its values. */
function readFlags(args) {
  const flags = new Map();
  let values;
  for (const arg of args) {
    if (SWITCHES.has(arg)) {
      flags.set(arg, []);
      values = undefined;
    } else if (LISTS.has(arg)) {
      values = flags.get(arg) ?? [];
      flags.set(arg, values);
    } else if (values !== undefined && !arg.startsWith("--")) values.push(arg);
    else throw new InvalidError([`${arg} is not understood here`, USAGE]);
  }
  for (const [flag, given] of flags)
    if (LISTS.has(flag) && given.length === 0)
      throw new InvalidError([`${flag} needs a value`, USAGE]);
  if ((flags.get("--file")?.length ?? 1) > 1)
    throw new InvalidError(["--file takes one path", USAGE]);
  if ((flags.get("--base")?.length ?? 1) > 1)
    throw new InvalidError(["--base takes one commit", USAGE]);
  return flags;
}

/** The guarantees that `--only` and `--kind` leave; a name that fits nothing is an error. */
function select(guarantees, flags) {
  const ids = guarantees.map(({ id }) => id);
  const only = flags.get("--only") ?? ids;
  const kinds = flags.get("--kind") ?? KINDS;
  const problems = [
    ...only
      .filter((id) => !ids.includes(id))
      .map((id) => `no guarantee has the id "${id}" (${ids.join(", ")})`),
    ...kinds
      .filter((kind) => !KINDS.includes(kind))
      .map((kind) => `"${kind}" is not a kind (${KINDS.join(", ")})`),
  ];
  if (problems.length > 0) throw new InvalidError(problems);
  const selected = guarantees.filter(
    ({ id, kind }) => only.includes(id) && kinds.includes(kind),
  );
  // Nothing checked must not look like everything kept.
  if (selected.length === 0)
    throw new InvalidError(["no guarantee fits --only and --kind"]);
  return selected;
}

/** What a line begins with. An error with a number has no pin, or one that could not be moved. */
function labelOf({ status, measured, pin }) {
  if (status !== "error") return status;
  if (measured === null) return "could not be measured";
  return pin === null ? "no pin" : "pin not moved";
}

/** What a line says of the number at the base; nothing without `--base`. */
function beforeOf({ before, beforeReason, unit }) {
  if (before === undefined) return "";
  return before === null
    ? ` Before: no number. ${beforeReason}`
    : ` Before: ${before} ${unit}.`;
}

function lineOf(finding) {
  const { id, message, says } = finding;
  const line = `${labelOf(finding)}: ${id}: ${message}${beforeOf(finding)} (${says})`;
  return `${line.replace(/\s+/g, " ")}\n`;
}

function exitCode(findings) {
  const statuses = findings.map(({ status }) => status);
  if (statuses.includes("error")) return 2;
  return statuses.includes("broken") ? 1 : 0;
}

async function check(args, tell) {
  const flags = readFlags(args);
  const file = resolve(flags.get("--file")?.[0] ?? "guarantees.yaml");
  const updatePins = flags.has("--update-pins");
  const { guarantees, baseInstall } = readGuarantees(file);
  const selected = select(guarantees, flags);
  const base = flags.has("--base")
    ? openBase(flags.get("--base")[0], file, baseInstall)
    : undefined;
  const findings = [];
  // One at a time: a guarantee must not disturb the next one's number.
  for (const guarantee of selected) {
    const before = await base?.before(guarantee);
    const finding = await judge(guarantee, { file, updatePins, before });
    findings.push(finding);
    tell(finding);
  }
  return { base: base?.commit, findings };
}

for (const name of ["SIGINT", "SIGTERM", "SIGHUP"])
  process.on(name, () => {
    killRunning();
    process.exit(128 + constants.signals[name]);
  });

const args = process.argv.slice(2);
const json = args.includes("--json");
let base;
let findings = [];
let errors = [];
try {
  ({ base, findings } = await check(args, (finding) => {
    if (!json) process.stdout.write(lineOf(finding));
  }));
  process.exitCode = exitCode(findings);
} catch (error) {
  // A fault of the checker itself is not a broken guarantee: 2, as for a file it cannot read.
  errors = error instanceof InvalidError ? error.problems : [error.stack];
  process.exitCode = 2;
  if (!json) process.stderr.write(`${errors.join("\n")}\n`);
}
if (json)
  process.stdout.write(
    `${JSON.stringify({ version: VERSION, base, findings, errors }, null, 2)}\n`,
  );

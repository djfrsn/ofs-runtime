/**
 * The suite is hermetic in its environment: it gives the same result in a person's shell and in
 * the shell of an agent this runtime drives (`OFS_AGENT_SESSION`, `CLAUDECODE`, `AI_AGENT`, ...).
 * `test/helpers/no-agent-markers.ts` removes those variables before every test file; these tests
 * keep that true: the list covers every marker the runtime knows, every vitest config loads the
 * setup, and no test file reads a marker from the environment around it.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { HUMAN_NON_INTERACTIVE } from "../src/cli/shared.js";
import {
  AGENT_SESSION_MARKER,
  NESTED_SESSION_MARKERS,
} from "../src/harness/env.js";
import { agentMarker, CODING_AGENT_MARKERS } from "../src/runtime/human.js";
import {
  AMBIENT_AGENT_MARKERS,
  clearAgentMarkers,
  isAgentMarker,
} from "./helpers/no-agent-markers.js";

const ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));
const SETUP = "test/helpers/no-agent-markers.ts";
/** The setup file declares the list; this file reads markers on purpose. */
const SCANNED_EXCEPT = new Set([SETUP, "test/hermetic-env.test.ts"]);

function testFiles(): string[] {
  return readdirSync(join(ROOT, "test"), { recursive: true, encoding: "utf8" })
    .filter((name) => name.endsWith(".ts"))
    .map((name) => `test/${name.split("\\").join("/")}`)
    .filter((name) => !SCANNED_EXCEPT.has(name))
    .toSorted();
}

/** `process.env.NAME` and `process.env?.NAME`. */
const DOT_ACCESS = /process\.env\s*\??\.\s*([A-Za-z_$][\w$]*)/g;
/** `process.env['NAME']` with any of the three quotes, `process.env?.['NAME']`. */
const LITERAL_INDEX = /process\.env\s*\??\.?\s*\[\s*(['"`])([^'"`\n]*)\1\s*\]/g;
/** `process.env[anything else]`: the source does not say which name it reads. */
const COMPUTED_INDEX = /process\.env\s*\??\.?\s*\[\s*(?!['"`\s])[^\]\n]*\]/g;
/** `const { NAME, OTHER: alias, ...rest } = process.env`. */
const DESTRUCTURING = /(?:const|let|var)\s*\{([^}]*)\}\s*=\s*process\.env\b/g;
/** A whole string literal, to see whether a computed name could be a marker. */
const STRING_LITERAL = /(['"`])([^'"`\n]*)\1/g;
/** The constants that hold a marker name: a file that imports one can feed it to a computed read. */
const MARKER_CONSTANTS = [
  "AGENT_SESSION_MARKER",
  "HUMAN_NON_INTERACTIVE",
  "CODING_AGENT_MARKERS",
  "NESTED_SESSION_MARKERS",
  "AMBIENT_AGENT_MARKERS",
];

/** How an access at `[start, end)` is written: a test sets and removes on purpose, and reads the shell's. */
function accessKind(
  source: string,
  start: number,
  end: number,
): "read" | "write" | "delete" {
  if (/\bdelete\s*$/.test(source.slice(Math.max(0, start - 16), start)))
    return "delete";
  // `=` that is not `==`, `===` or `=>`. `+=`, `??=` and the like read first, so they stay reads.
  if (/^\s*=[^=]/.test(source.slice(end))) return "write";
  return "read";
}

/** The marker names `source` spells out, as a string or as one of the runtime's constants. */
function markersNamedIn(source: string): string[] {
  const names = new Set<string>();
  for (const match of source.matchAll(STRING_LITERAL))
    if (isAgentMarker(match[2] as string)) names.add(match[2] as string);
  for (const constant of MARKER_CONSTANTS)
    if (new RegExp(`\\b${constant}\\b`).test(source)) names.add(constant);
  return [...names].toSorted();
}

/**
 * The markers `source` takes from the environment around it. Setting one (`process.env.X = ...`)
 * and removing one (`delete process.env.X`) are what a test does on purpose; every other access
 * returns what the shell happened to set. Covered: dot access and index access in each quote,
 * optional chaining, destructuring, and an index whose name is computed — the last one counts
 * only in a file that names a marker at all, since a computed name is where it must come from.
 * A name built piece by piece at run time is beyond a reader of the source; what makes the suite
 * hermetic is that the setup removes the variables, and this scan keeps the tests honest.
 */
function ambientMarkerReads(source: string): string[] {
  const found: string[] = [];
  const spelled: Array<{ name: string; start: number; end: number }> = [];
  for (const match of source.matchAll(DOT_ACCESS))
    spelled.push({
      name: match[1] as string,
      start: match.index,
      end: match.index + match[0].length,
    });
  for (const match of source.matchAll(LITERAL_INDEX))
    spelled.push({
      name: match[2] as string,
      start: match.index,
      end: match.index + match[0].length,
    });
  for (const access of spelled) {
    if (
      isAgentMarker(access.name) &&
      accessKind(source, access.start, access.end) === "read"
    )
      found.push(access.name);
  }
  for (const match of source.matchAll(DESTRUCTURING)) {
    for (const part of (match[1] as string).split(",")) {
      const name = (part.split(":")[0] ?? "").trim();
      if (!name.startsWith("...") && isAgentMarker(name)) found.push(name);
    }
  }
  const named = markersNamedIn(source);
  if (named.length > 0) {
    for (const match of source.matchAll(COMPUTED_INDEX)) {
      if (
        accessKind(source, match.index, match.index + match[0].length) !==
        "read"
      )
        continue;
      found.push(`${match[0]} where the file names ${named.join(", ")}`);
    }
  }
  return found;
}

describe("the tests do not depend on the agent markers of the shell that runs them", () => {
  it("removes every marker the runtime knows, including the prefix ones", () => {
    const env: NodeJS.ProcessEnv = {
      PATH: "/bin",
      OFS_HOME: "/tmp/home",
      [AGENT_SESSION_MARKER]: "1",
      [HUMAN_NON_INTERACTIVE]: "1",
      AIDER_MODEL: "x",
      CLAUDE_CODE_SESSION_ID: "parent",
      ...Object.fromEntries(
        CODING_AGENT_MARKERS.filter((m) => !m.endsWith("*")).map((m) => [
          m,
          "1",
        ]),
      ),
    };
    const removed = clearAgentMarkers(env);
    expect(removed).toContain(AGENT_SESSION_MARKER);
    expect(removed).toContain("AIDER_MODEL");
    expect(env).toEqual({ PATH: "/bin", OFS_HOME: "/tmp/home" });
    // What the runtime itself calls an agent marker is gone, and the human override with it.
    expect(agentMarker(env)).toBeUndefined();
    expect(env[HUMAN_NON_INTERACTIVE]).toBeUndefined();
  });

  it("lists every marker of src/runtime/human.ts and src/harness/env.ts", () => {
    for (const marker of [
      AGENT_SESSION_MARKER,
      HUMAN_NON_INTERACTIVE,
      ...CODING_AGENT_MARKERS,
      ...NESTED_SESSION_MARKERS,
    ]) {
      expect(
        AMBIENT_AGENT_MARKERS,
        `${marker} is missing from ${SETUP}`,
      ).toContain(marker);
    }
  });

  it("runs the setup before every test file, in each vitest config", () => {
    for (const config of [
      "vitest.config.ts",
      "vitest.browser.config.ts",
      "vitest.real.config.ts",
    ]) {
      expect(
        readFileSync(join(ROOT, config), "utf8"),
        `${config} must load ${SETUP}`,
      ).toContain(SETUP);
    }
  });

  // The invariant every other test file relies on. What catches the setup being dropped is the
  // test above: importing the helper here clears the markers of this file's process by itself.
  it("leaves this process without a marker, whatever shell started the suite", () => {
    expect(agentMarker(process.env)).toBeUndefined();
    expect(process.env[HUMAN_NON_INTERACTIVE]).toBeUndefined();
  });

  it("has no test file that reads a marker from the environment around it", () => {
    const offenders = testFiles()
      .map((name) => ({
        name,
        markers: ambientMarkerReads(readFileSync(join(ROOT, name), "utf8")),
      }))
      .filter((f) => f.markers.length > 0)
      .map((f) => `${f.name}: ${[...new Set(f.markers)].join(", ")}`);
    expect(
      offenders,
      "a test must set the marker it needs itself, not read the shell's",
    ).toEqual([]);
  });

  it("finds a read however it is written", () => {
    expect(ambientMarkerReads("const was = process.env.CLAUDECODE;")).toEqual([
      "CLAUDECODE",
    ]);
    expect(
      ambientMarkerReads(
        "if (process.env['OFS_AGENT_SESSION'] === '1') skip();",
      ),
    ).toEqual(["OFS_AGENT_SESSION"]);
    expect(
      ambientMarkerReads('const was = process.env["CLAUDECODE"];'),
    ).toEqual(["CLAUDECODE"]);
    expect(ambientMarkerReads("const was = process.env[`AI_AGENT`];")).toEqual([
      "AI_AGENT",
    ]);
    expect(ambientMarkerReads("const was = process.env?.AI_AGENT;")).toEqual([
      "AI_AGENT",
    ]);
    expect(
      ambientMarkerReads("const was = process.env?.['CODEX_THREAD_ID'];"),
    ).toEqual(["CODEX_THREAD_ID"]);
    expect(
      ambientMarkerReads('const was = process.env[ "AIDER_MODEL" ];'),
    ).toEqual(["AIDER_MODEL"]);
    expect(ambientMarkerReads("const { CLAUDECODE } = process.env;")).toEqual([
      "CLAUDECODE",
    ]);
    expect(
      ambientMarkerReads(
        "const { OFS_AGENT_SESSION: own, PATH } = process.env;",
      ),
    ).toEqual(["OFS_AGENT_SESSION"]);
    expect(
      ambientMarkerReads("if (process.env.CLAUDECODE === undefined) skip();"),
    ).toEqual(["CLAUDECODE"]);
    expect(ambientMarkerReads("process.env.CLAUDECODE ??= '1';")).toEqual([
      "CLAUDECODE",
    ]);
  });

  it("finds a read whose name is computed, when the file names a marker", () => {
    const imported =
      "import { AGENT_SESSION_MARKER } from '../src/harness/env.js';\nconst own = process.env[AGENT_SESSION_MARKER];";
    expect(ambientMarkerReads(imported)).toEqual([
      expect.stringContaining("AGENT_SESSION_MARKER"),
    ]);
    const local = "const name = 'CLAUDECODE';\nif (process.env[name]) skip();";
    expect(ambientMarkerReads(local)).toEqual([
      expect.stringContaining("CLAUDECODE"),
    ]);
    const fromList =
      "const markers = ['AI_AGENT'];\nconst set = markers.filter((m) => process.env[m]);";
    expect(ambientMarkerReads(fromList)).toEqual([
      expect.stringContaining("AI_AGENT"),
    ]);
  });

  it("allows setting a marker, removing one, and the names a test has nothing to do with", () => {
    expect(
      ambientMarkerReads("const env = { ...process.env, OFS_HOME: home };"),
    ).toEqual([]);
    expect(ambientMarkerReads("const { ...rest } = process.env;")).toEqual([]);
    expect(ambientMarkerReads("process.env.OFS_AGENT_SESSION = '1';")).toEqual(
      [],
    );
    expect(
      ambientMarkerReads("delete process.env.OFS_HUMAN_NON_INTERACTIVE;"),
    ).toEqual([]);
    expect(ambientMarkerReads('delete process.env["CLAUDECODE"];')).toEqual([]);
    expect(
      ambientMarkerReads("const home = process.env.OFS_HOME ?? '';"),
    ).toEqual([]);
    // A computed name in a file that never names a marker: the keys are its own.
    const own =
      "const keys = ['GIT_CONFIG_GLOBAL'];\nconst saved = keys.map((k) => process.env[k]);";
    expect(ambientMarkerReads(own)).toEqual([]);
    // A computed write and a computed delete are not reads, whatever the file names.
    const restore =
      "const name = 'CLAUDECODE';\nif (value === undefined) delete process.env[name];\nelse process.env[name] = value;";
    expect(ambientMarkerReads(restore)).toEqual([]);
  });

  it("scans the test files, this one aside", () => {
    const files = testFiles();
    expect(files).toContain("test/runtime/human.test.ts");
    expect(files).not.toContain(SETUP);
    expect(files).not.toContain("test/hermetic-env.test.ts");
    expect(files.length).toBeGreaterThan(50);
  });
});

/**
 * The static half of "one signed-in agent is enough" (decision 940; the smoke test is
 * `one-harness.test.ts`): what ships leaves the harness to the machine. The runtime's default is
 * `claude-code`, a new machine config maps no role and declares no identity, the Claude adapter
 * needs nothing on `PATH`, and no file under `examples/` and `factory/` names a harness but the
 * listed ones.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { isMap, isScalar, parseDocument, visit, type Document } from "yaml";
import { z } from "zod";
import { builtinAdapters, locateAdapter } from "../../src/harness/adapters.js";
import { defaultConfig } from "../../src/registry/config.js";
import { DEFAULT_HARNESS_TYPE } from "../../src/resolve/effective.js";
import { cli, parseJson, useTemp } from "./helpers.js";

const temp = useTemp();

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const SAMPLE = join(ROOT, "examples", "sample-factory");

/** The harness of the default machine config. */
const CLAUDE_CODE = "claude-code";

/**
 * The files under `examples/` and `factory/` that name a harness, with the harnesses each names.
 * Every other file leaves the choice to the machine (`defaultHarness`, or a role's mapping), which
 * is what lets a person with any one agent run it. A new entry is a decision: the file must be
 * something a person chooses to run with that agent installed, never part of a default path.
 */
const NAMES_A_HARNESS = {
  // A benchmark that compares agents: `ofs bench` reports a configuration whose agent is not
  // installed as not run (docs/measure.md).
  "examples/bench/factory/benchmarks/agents/suite.yaml": ["codex", "opencode"],
  // The reviewer configurations of `ofs bench reviewers`, which names an adapter per entry.
  "examples/bench/reviewers/configs.yaml": ["claude-code"],
  // A shared component as a registry would hold it; `extends-factory` shows how one is used.
  "examples/components/workers/writers/author/agent.md": ["claude-code"],
} satisfies Record<string, readonly string[]>;

const FRONTMATTER = /^---\r?\n([\s\S]*?)\r?\n---\r?\n/;

/** Every `.yaml`, `.yml` and `.md` file below `dir`, as paths relative to the repository root. */
function shippedFiles(dir: string): string[] {
  const found: string[] = [];
  for (const entry of readdirSync(join(ROOT, dir), { withFileTypes: true })) {
    const path = `${dir}/${entry.name}`;
    if (entry.isDirectory()) {
      if (entry.name !== "node_modules") found.push(...shippedFiles(path));
    } else if (/\.(?:ya?ml|md)$/.test(entry.name)) found.push(path);
  }
  return found;
}

/** The YAML a shipped file holds: the whole of a YAML file, the frontmatter of a Markdown file. */
function yamlOf(file: string): Document {
  const text = readFileSync(join(ROOT, file), "utf8");
  return parseDocument(
    file.endsWith(".md") ? (FRONTMATTER.exec(text)?.[1] ?? "") : text,
  );
}

/** The text of a scalar node, when the node is one that holds text. */
function textOf(node: unknown): string | undefined {
  const text = z.string().safeParse(isScalar(node) ? node.value : undefined);
  return text.success ? text.data : undefined;
}

/** The harnesses a file names. */
function namedHarnesses(file: string): string[] {
  const types = new Set<string>();
  visit(yamlOf(file), {
    Pair(_, pair) {
      // A worker's or a suite's `harness: { type }`, and the `adapter` of a reviewer
      // configuration or a role mapping.
      const key = textOf(pair.key);
      const type =
        key === "harness" && isMap(pair.value)
          ? textOf(pair.value.get("type", true))
          : key === "adapter"
            ? textOf(pair.value)
            : undefined;
      if (type !== undefined) types.add(type);
    },
  });
  return [...types].toSorted();
}

/** The keys a file uses, anywhere in its YAML. */
function keysOf(file: string): Set<string> {
  const keys = new Set<string>();
  visit(yamlOf(file), {
    Pair(_, pair) {
      const key = textOf(pair.key);
      if (key !== undefined) keys.add(key);
    },
  });
  return keys;
}

describe("the defaults leave the harness to the machine", () => {
  it("with nothing set up the harness is claude-code by default, and a new machine config maps no role and declares no identity", () => {
    expect(DEFAULT_HARNESS_TYPE).toBe(CLAUDE_CODE);
    const config = defaultConfig();
    // With no variable that says which agent is set up: the first of the order, as a default.
    expect(config.harness).toMatchObject({
      type: CLAUDE_CODE,
      source: "default",
    });
    expect(config.roles ?? {}).toEqual({});
    expect(config.identities ?? {}).toEqual({});
    expect(config.adapters ?? {}).toEqual({});
  });

  it("the Claude adapter is started from this package, never looked up on PATH", () => {
    const adapter = builtinAdapters()[CLAUDE_CODE];
    expect(adapter?.command).toBe(process.execPath);
    expect(locateAdapter(adapter!, { PATH: "" })).toEqual({
      found: true,
      what: "adapter entry found",
    });
  });

  it("no file under examples/ and factory/ names a harness, but for the listed ones", () => {
    const named: Record<string, string[]> = {};
    for (const file of [
      ...shippedFiles("examples"),
      ...shippedFiles("factory"),
    ]) {
      const others = namedHarnesses(file);
      if (others.length > 0) named[file] = others;
    }
    expect(named).toEqual(NAMES_A_HARNESS);
  });

  it("the sample factory gives every worker a role and declares no delivery, posted review or poll command", async () => {
    const resolved = await cli(["resolve", SAMPLE, "--json"], {
      home: temp("home"),
    });
    expect(resolved.code, resolved.out + resolved.err).toBe(0);
    const { factory } = parseJson(
      z.looseObject({
        factory: z.looseObject({
          workers: z.array(
            z.looseObject({
              id: z.string(),
              harness: z.looseObject({ type: z.string() }),
            }),
          ),
        }),
      }),
      resolved.out,
    );
    expect(factory.workers.map((w) => w.id).toSorted()).toEqual([
      "foreman",
      "implementer",
      "reviewer",
    ]);
    for (const worker of factory.workers)
      expect(worker.harness.type, worker.id).toBe(CLAUDE_CODE);
    // Each of these would ask the machine for something one agent's sign-in is not: `gh` and a
    // GitHub sign-in, or a poll command.
    const needsMore = ["deliver", "postReview", "claim"];
    for (const file of shippedFiles("examples/sample-factory")) {
      const keys = keysOf(file);
      for (const key of needsMore)
        expect(keys.has(key), `${file}: ${key}`).toBe(false);
      const polls = yamlOf(file).hasIn(["x-ofs", "poll", "run"]);
      expect(polls, `${file}: a poll command`).toBe(false);
      // Every worker declares a role, so the machine chooses its agent and model
      // (773): that is what lets any one agent run the sample unchanged.
      if (/workers\/[^/]+\/worker\.md$/.test(file))
        expect(keys.has("x-role"), file).toBe(true);
    }
  });
});

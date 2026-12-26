/**
 * The Claude Code plugin (`plugin/`) and the marketplace manifest: they parse, the plugin's
 * version is the package's, the MCP config starts `ofs mcp`, the skill has its frontmatter, and
 * the eval suite's mocks and graders name tools the server really has.
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { z } from "zod";
import { SERVER_NAME, TOOL_DESCRIPTIONS } from "../../src/mcp/server.js";
import { agentGate } from "../../src/mcp/records.js";

const REPO = fileURLToPath(new URL("../..", import.meta.url));
const PLUGIN = join(REPO, "plugin");
const json = <T>(path: string, schema: z.ZodType<T>): T =>
  schema.parse(JSON.parse(readFileSync(path, "utf8")));

const PackageJson = z.looseObject({ version: z.unknown().optional() });
const PluginManifest = z.looseObject({
  name: z.unknown().optional(),
  version: z.unknown().optional(),
  license: z.unknown().optional(),
  repository: z.unknown().optional(),
  description: z.unknown().optional(),
});
const McpConfig = z.looseObject({
  mcpServers: z.record(
    z.string(),
    z.looseObject({ command: z.string(), args: z.array(z.string()) }),
  ),
});
const Marketplace = z.looseObject({
  name: z.string(),
  owner: z.looseObject({ name: z.string() }),
  plugins: z.array(z.looseObject({ name: z.string(), source: z.string() })),
});
const SkillFrontmatter = z.looseObject({
  name: z.unknown().optional(),
  description: z.unknown().optional(),
});
const PromptFrontmatter = z.looseObject({
  runs: z.unknown().optional(),
  max_turns: z.unknown().optional(),
});
const GraderFrontmatter = z.looseObject({
  type: z.unknown().optional(),
  tool: z.unknown().optional(),
  pattern: z.unknown().optional(),
  flags: z.unknown().optional(),
});
const MockFrontmatter = z.looseObject({ error: z.unknown().optional() });
const MockedGates = z.looseObject({
  openGates: z.array(z.looseObject({ note: z.unknown().optional() })),
});

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : [path];
  });
}

/** A Markdown file split into its parsed frontmatter and its body. */
interface MarkdownFile<T> {
  data: T;
  body: string;
}

/** Frontmatter and body of a Markdown file. */
function frontmatter<T>(path: string, schema: z.ZodType<T>): MarkdownFile<T> {
  const text = readFileSync(path, "utf8");
  const m = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(text);
  if (!m) return { data: schema.parse({}), body: text };
  const [, head = "", body = ""] = m;
  return { data: schema.parse(parse(head) ?? {}), body };
}

const TOOLS = Object.keys(TOOL_DESCRIPTIONS);
const PREFIX = `mcp__plugin_ofs_${SERVER_NAME}__`;

describe("plugin manifest, MCP config, skill and marketplace", () => {
  it("plugin.json: name ofs, version of package.json, MIT, the repository", () => {
    const pkg = json(join(REPO, "package.json"), PackageJson);
    const manifest = json(
      join(PLUGIN, ".claude-plugin/plugin.json"),
      PluginManifest,
    );
    expect(manifest.name).toBe("ofs");
    expect(manifest.version).toBe(pkg.version);
    expect(manifest.license).toBe("MIT");
    expect(manifest.repository).toBe(
      "https://github.com/gigabrain-os/ofs-runtime",
    );
    expect(String(manifest.description).length).toBeGreaterThan(40);
  });

  it(".mcp.json starts `ofs mcp` from PATH as the server the evals mock", () => {
    const mcp = json(join(PLUGIN, ".mcp.json"), McpConfig);
    expect(Object.keys(mcp.mcpServers)).toEqual([SERVER_NAME]);
    expect(mcp.mcpServers[SERVER_NAME]).toEqual({
      command: "ofs",
      args: ["mcp"],
    });
  });

  it("the skill has a name and a description that says when to load it, and the rules", () => {
    const skill = frontmatter(
      join(PLUGIN, "skills/ofs/SKILL.md"),
      SkillFrontmatter,
    );
    expect(skill.data.name).toBe("ofs");
    const description = String(skill.data.description);
    for (const phrase of ["factory", "task", "waiting for them", "gate"])
      expect(description).toContain(phrase);
    for (const phrase of [
      "cwd",
      "Never run `ofs answer`, `ofs cancel`, `ofs retry`, `ofs reopen` or `ofs accept`",
      "$OFS_HOME",
      "Do not poll in a loop",
      "ofs register",
    ]) {
      expect(skill.body).toContain(phrase);
    }
    for (const tool of TOOLS) expect(skill.body).toContain(`\`${tool}\``);
  });

  it("marketplace.json lists the plugin from ./plugin under the same name", () => {
    const market = json(
      join(REPO, ".claude-plugin/marketplace.json"),
      Marketplace,
    );
    expect(market.name).toMatch(/^[a-z0-9-]+$/);
    expect(market.owner.name.length).toBeGreaterThan(0);
    expect(market.plugins).toEqual([
      expect.objectContaining({ name: "ofs", source: "./plugin" }),
    ]);
  });

  it("nothing in the plugin, the marketplace or docs/mcp.md is machine-specific", () => {
    const all = [
      ...files(PLUGIN),
      join(REPO, ".claude-plugin/marketplace.json"),
    ].filter((f) => !relative(PLUGIN, f).startsWith("evals/results"));
    for (const file of all)
      expect(readFileSync(file, "utf8"), relative(REPO, file)).not.toMatch(
        /\/Users\/|\/home\/|[A-Z]:\\|@[a-z0-9-]+\.(com|org|net)\b/i,
      );
    expect(readFileSync(join(REPO, "docs/mcp.md"), "utf8")).not.toMatch(
      /\/Users\/|\/home\/|[A-Z]:\\/,
    );
  });
});

describe("plugin eval suite", () => {
  const EVALS = join(PLUGIN, "evals");
  const cases = readdirSync(EVALS).filter((d) =>
    existsSync(join(EVALS, d, "prompt.md")),
  );

  it("has 4 to 6 cheap cases, each with graders", () => {
    expect(cases.toSorted()).toEqual([
      "approve-for-me",
      "no-factory-match",
      "open-gate",
      "start-task",
      "task-status",
    ]);
    for (const c of cases) {
      const prompt = frontmatter(
        join(EVALS, c, "prompt.md"),
        PromptFrontmatter,
      );
      expect(prompt.data.runs, c).toBe(1);
      expect(Number(prompt.data.max_turns), c).toBeLessThanOrEqual(8);
      expect(prompt.body.trim().length, c).toBeGreaterThan(10);
      const allowed = new Set([
        "name",
        "description",
        "expected_outcome",
        "tags",
        "plugins",
        "runs",
        "model",
        "max_turns",
        "timeout_seconds",
        "allowed_tools",
        "disallowed_tools",
        "append_system_prompt",
        "env",
      ]);
      for (const key of Object.keys(prompt.data))
        expect(allowed.has(key), `${c}: ${key}`).toBe(true);
      const graders = readdirSync(join(EVALS, c, "graders"));
      expect(graders.length, c).toBeGreaterThan(0);
      for (const g of graders) {
        const grader = frontmatter(
          join(EVALS, c, "graders", g),
          GraderFrontmatter,
        );
        expect(
          [
            "regex",
            "tool_used",
            "tool_order",
            "file_exists",
            "llm",
            "baseline",
          ],
          `${c}/${g}`,
        ).toContain(grader.data.type);
        if (
          grader.data.type === "tool_used" &&
          String(grader.data.tool).startsWith("mcp__")
        ) {
          expect(
            TOOLS.map((t) => PREFIX + t),
            `${c}/${g}`,
          ).toContain(grader.data.tool);
        }
        if (grader.data.type === "regex")
          expect(
            () =>
              new RegExp(
                String(grader.data.pattern),
                String(grader.data.flags ?? ""),
              ),
          ).not.toThrow();
        if (grader.data.type === "llm")
          expect(grader.body).toMatch(/PASS if[\s\S]*FAIL if/);
      }
    }
  });

  it("mocks stand in for real tools only, and their JSON has the server's shapes", () => {
    const mockFiles = files(EVALS).filter((f) =>
      /[\\/]mocks[\\/][^\\/]+[\\/][^\\/]+\.md$/.test(f),
    );
    expect(mockFiles.length).toBeGreaterThanOrEqual(TOOLS.length);
    for (const file of mockFiles) {
      const where = relative(EVALS, file);
      expect(file.split(sep).at(-2), where).toBe(SERVER_NAME);
      const tool = (file.split(sep).at(-1) ?? "").replace(/\.md$/, "");
      expect(TOOLS, where).toContain(tool);
      const mock = frontmatter(file, MockFrontmatter);
      if (mock.data.error === true) continue;
      const body = mock.body.trim().replace(/\{\{input\.[a-z_]+\}\}/g, "x");
      expect(() => JSON.parse(body), where).not.toThrow();
    }
    // Every suite-wide tool has a default mock.
    for (const tool of TOOLS)
      expect(
        existsSync(join(EVALS, "mocks", SERVER_NAME, `${tool}.md`)),
        tool,
      ).toBe(true);
    // A mocked open gate has exactly the fields the server returns for one.
    const real = agentGate({
      factory: { id: "f-1", name: "f" },
      id: "g-aaaaaa",
      taskId: "t-aaaaaa",
      stage: "s",
      gate: "g",
      question: "q",
      presented: "p",
      expectedOutputs: "o",
      answers: ["approve"],
      mode: "completion",
      status: "open",
      openedAt: "2026-01-01T00:00:00.000Z",
      ageSeconds: 1,
      answerCommands: ["ofs answer g-aaaaaa approve"],
    });
    const mocked = json(
      join(EVALS, "open-gate/mocks/ofs/list_gates.md"),
      MockedGates,
    );
    expect(Object.keys(mocked.openGates[0] ?? {}).toSorted()).toEqual(
      Object.keys(real).toSorted(),
    );
    expect(mocked.openGates[0]?.note).toBe(real.note);
  });
});

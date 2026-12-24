import { readFileSync } from "node:fs";
import { Command } from "commander";
import { describe, expect, it } from "vitest";
import { commands } from "../../src/cli/commands/index.js";

const cliDoc = readFileSync(
  new URL("../../docs/cli.md", import.meta.url),
  "utf8",
);
const configDoc = readFileSync(
  new URL("../../docs/config.md", import.meta.url),
  "utf8",
);

describe("docs/cli.md and docs/config.md", () => {
  it("document every CLI command", () => {
    const program = new Command("ofs");
    for (const c of commands)
      c.register(program, {
        io: { stdout: () => undefined, stderr: () => undefined },
        setExitCode: () => undefined,
        options: {},
      });
    const names = program.commands.map((c) => c.name());
    expect(names.length).toBeGreaterThan(10);
    for (const name of names)
      expect(cliDoc, name).toContain(`### \`ofs ${name}`);
  });

  it("document every config field", () => {
    for (const field of [
      "factories",
      "checkouts",
      "adapters",
      "defaultHarness",
      "sources",
      "limits.parallelRuns",
      "limits.factories",
      "permissions",
      "acknowledgeLocalRunners",
      "gateNotes.staleMinutes",
      "resolve.auto",
      "resolve.fetchMinutes",
    ]) {
      expect(configDoc, field).toContain(`| \`${field}\` |`);
    }
  });

  it("hold no machine-specific paths", () => {
    for (const doc of [cliDoc, configDoc])
      expect(doc).not.toMatch(/\/Users\/|\/home\/|[A-Z]:\\/);
  });
});

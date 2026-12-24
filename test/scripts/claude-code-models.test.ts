/**
 * `scripts/claude-code-models.mjs` over made-up transcripts: a line for each session whose turns
 * name an alias and whose messages name one model, in the form `ofs correct-models` reads.
 */
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { aliasHome } from "../runtime/alias-home.js";
import { cli, personEnv, useTemp } from "../runtime/helpers.js";

const SCRIPT = fileURLToPath(
  new URL("../../scripts/claude-code-models.mjs", import.meta.url),
);
const temp = useTemp();

/** A transcript whose messages name these models, with lines that name none and one cut short. */
const transcript = (...models: string[]) =>
  [
    { type: "summary", summary: "work" },
    { type: "user", message: { role: "user", content: "go" } },
    ...models.map((model) => ({
      type: "assistant",
      message: { role: "assistant", model },
    })),
  ]
    .map((entry) => JSON.stringify(entry))
    .concat('{"type":"assistant","mess')
    .join("\n");

it("writes a line for a session with one model, and lists one with two and one without a transcript", async () => {
  const { home, factory, judged } = await aliasHome(temp, { unnamed: true });
  const transcripts = temp("transcripts");
  const write = (folder: string, session: string, text: string) => {
    mkdirSync(join(transcripts, folder), { recursive: true });
    writeFileSync(join(transcripts, folder, `${session}.jsonl`), text);
  };
  // A message the agent's program made itself names no model.
  write(
    "a",
    "s-one",
    transcript("claude-opus-5", "<synthetic>", "claude-opus-5"),
  );
  write("a", "s-two", transcript("claude-sonnet-5", "claude-haiku-4-5"));
  // Its turn names a version already, so it is not asked about.
  write("b", "s-new", transcript("claude-opus-5-6"));
  const out = join(temp("out"), "models.txt");
  const script = () =>
    spawnSync(
      process.execPath,
      [
        SCRIPT,
        "--home",
        home,
        "--factory",
        factory,
        "--transcripts",
        transcripts,
        "--out",
        out,
      ],
      { encoding: "utf8", env: personEnv({ OFS_HOME: home }) },
    );

  const first = script();
  expect(first.status, first.stderr).toBe(0);
  expect(readFileSync(out, "utf8")).toBe(
    "s-one, claude-opus-5, Claude Code's transcript of the session\n",
  );
  expect(first.stdout).toContain(
    "s-two: its messages name claude-sonnet-5 and claude-haiku-4-5",
  );
  expect(first.stdout).toContain("s-judge: no transcript");
  expect(first.stdout).toContain(
    `conversation ${judged}:lost of task ${judged}: no one session is recorded for it`,
  );
  expect(first.stdout).toContain("left out: 3\n");
  expect(first.stdout).not.toContain("s-new");

  // The command takes the file as it is.
  const added = await cli(
    ["correct-models", out, "--factory", factory, "--add"],
    { home },
  );
  expect(added.code, added.err).toBe(0);
  expect(added.out).toContain("opus -> claude-opus-5: 2 turns");
  // The turns' own events still name the alias, so the file comes out the same.
  expect(script().status).toBe(0);
  expect(readFileSync(out, "utf8")).toContain("s-one, claude-opus-5,");
});

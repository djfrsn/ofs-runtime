/** A factory with checkpoints and a task of it at its first gate, over a scratch home, with a fake agent. */
import {
  appendFileSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect } from "vitest";
import { reply } from "../../src/exec/fake-agent.js";
import { registerFactory } from "../../src/registry/registry.js";
import {
  cli,
  fakeDrivers,
  gateIdFrom,
  makeRepo,
  personEnv,
  sampleRules,
  taskIdFrom,
  writeFactory,
} from "../runtime/helpers.js";

const CHECKPOINTS = `    checkpoints:
      # Where a person looks at the text.
      - name: docs-done
        stage: docs
      - name: polished
        stage: polish
`;

/**
 * implement (gate `ship`), docs (gate `docs-ok`, which an approval answers; checkpoint
 * `docs-done`), polish (checkpoint `polished`), report (gate `sent`, which asks a person).
 */
export function withCheckpoints(dir: string) {
  const file = join(dir, "factory.yaml");
  const text = readFileSync(file, "utf8")
    .replace(
      "      to: report\n",
      `      to: docs
    docs:
      worker: implementer
      prompt: Write the docs.
      outputs: What was written.
      gates:
        docs-ok:
          prompt: Are the docs right?
          outputs: "'yes' or 'no'."
          x-ofs:
            answers: ["yes", "no"]
            preApprovable: "yes"
      to: polish
    polish:
      worker: implementer
      prompt: Polish it.
      outputs: What was polished.
      x-ofs:
        checks:
          - name: is-there
            run: test -f polished.txt
      to: report
`,
    )
    .concat(
      `      gates:
        sent:
          prompt: Is the report right?
          outputs: Any words.
  x-ofs:
${CHECKPOINTS}`,
    );
  writeFileSync(file, text);
}

/** The same stages and gates as `withCheckpoints`, before anybody declared a checkpoint. */
export function withoutCheckpoints(dir: string) {
  withCheckpoints(dir);
  const file = join(dir, "factory.yaml");
  const text = readFileSync(file, "utf8");
  writeFileSync(file, text.replace(`  x-ofs:\n${CHECKPOINTS}`, ""));
}

/** Declares the checkpoints of `withCheckpoints` in a factory `withoutCheckpoints` wrote. */
export function addCheckpoints(dir: string) {
  appendFileSync(join(dir, "factory.yaml"), `  x-ofs:\n${CHECKPOINTS}`);
}

/** What the agent of a stage does: every one writes the same file. */
const said = (stage: string) => ({
  kind: "stage" as const,
  stage,
  reply: reply.done(
    { result: `${stage} done` },
    { files: { "polished.txt": `${stage}\n` } },
  ),
});

/** A task at its gate `ship`; `root` is the caller's to remove. */
export async function taskAtShip(change?: (dir: string) => void) {
  const root = mkdtempSync(join(tmpdir(), "ofs-checkpoints-"));
  const home = join(root, "home");
  const env = personEnv({ OFS_HOME: home });
  const dir = writeFactory(join(root, "factory"), {
    name: "stops-factory",
    repositories: [{ owner: "acme-test", name: "one" }],
  });
  change?.(dir);
  const checkout = makeRepo(
    join(root, "one"),
    "git@github.com:acme-test/one.git",
  );
  const { factory: entry } = await registerFactory(dir, {
    env,
    checkouts: { "acme-test/one": checkout },
  });
  const { factory: driverFactory } = fakeDrivers(
    sampleRules([said("docs"), said("polish")]),
  );
  const run = async (args: string[]) => {
    const done = await cli(args, { home, driverFactory });
    expect(done.code, done.err).toBe(0);
    return done.out;
  };
  const started = await run(["run", "make a change", "--factory", dir]);
  return {
    root,
    home,
    dir,
    env,
    run,
    factory: entry.id,
    id: taskIdFrom(started),
    ship: gateIdFrom(started),
  };
}

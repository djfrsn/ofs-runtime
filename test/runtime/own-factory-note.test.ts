/**
 * The rule of this repository's own factory about the note at its `ship` gate: it starts with the
 * pull request `deliver` gave and says something after it. The stage's settings are the ones in
 * `factory/factory.yaml`, in a small factory with a stand-in for `deliver`; the check runs as it
 * does for a task, with this build's `ofs` on its path, and the scripted agent writes the notes.
 */
import { writeFileSync } from "node:fs";
import { delimiter, join } from "node:path";
import { describe, expect, it } from "vitest";
import { stringify } from "yaml";
import { reply } from "../../src/exec/fake-agent.js";
import { readTaskLog } from "../../src/exec/log.js";
import { Store } from "../../src/exec/store.js";
import type { JsonObject } from "../../src/model/types.js";
import { useBuiltCli } from "../helpers/built-cli.js";
import { ownFactoryStages } from "./own-factory-yaml.js";
import {
  cli,
  fakeDrivers,
  present,
  taskIdFrom,
  useTemp,
  writeFactory,
} from "./helpers.js";

const temp = useTemp();
const built = useBuiltCli("quick");

const PR_URL = "https://github.com/gigabrain-os/ofs-runtime/pull/42";
const MADE_UP = "https://github.com/another-organisation/placeholder";
const NOTE = `${PR_URL}\n\nAdds greet() and its test.`;

/** A factory of two stages: one that ends as `deliver` does, and this factory's `ship`. */
function smallFactory(): string {
  const dir = writeFactory(temp("factory"), {
    name: "notes",
    repositories: [],
  });
  const ship = present(ownFactoryStages()["ship"], "the stage ship");
  const stage = { worker: "implementer", prompt: "Do it.", outputs: "Words." };
  writeFileSync(
    join(dir, "factory.yaml"),
    stringify({
      schemaVersion: "0.2.0",
      name: "notes",
      repositories: [],
      workerDefaults: { model: "test-model" },
      blueprint: {
        worker: "foreman",
        start: { to: "deliver" },
        stages: {
          deliver: { ...stage, to: "ship" },
          ship: { ...stage, "x-ofs": ship["x-ofs"], to: "end" },
        },
      },
    }),
  );
  return dir;
}

/** The environment with this build's `ofs` first on the path, as a built runner gives a check. */
function withOfs(): NodeJS.ProcessEnv {
  const bin = temp("bin");
  const run = `"${process.execPath}" "${built.entry()}"`;
  writeFileSync(join(bin, "ofs"), `#!/bin/sh\nexec ${run} "$@"\n`, {
    mode: 0o755,
  });
  writeFileSync(join(bin, "ofs.cmd"), `@${run} %*\r\n`);
  const path = `${bin}${delimiter}${process.env["PATH"] ?? ""}`;
  return { ...process.env, PATH: path, Path: path };
}

/** Runs a task whose `ship` answers with these notes, one for each time it is asked. */
async function noted(
  delivered: JsonObject,
  notes: readonly string[],
  files: Record<string, string> = {},
) {
  const home = temp("home");
  const root = smallFactory();
  const registered = await cli(["register", root], { home });
  expect(registered.code, registered.out + registered.err).toBe(0);
  const drivers = fakeDrivers([
    {
      kind: "stage",
      stage: "deliver",
      reply: reply.done(delivered, { files }),
    },
    {
      kind: "stage",
      stage: "ship",
      reply: (turn) =>
        reply.done({
          note: present(notes[(turn.meta.attempt ?? 1) - 1], "another note"),
        }),
    },
  ]);
  const run = await cli(["run", "Add greet()."], {
    home,
    cwd: root,
    driverFactory: drivers.factory,
    env: withOfs(),
  });
  const store = Store.open(
    { name: "notes", root },
    { env: { OFS_HOME: home } },
  );
  const events = readTaskLog(store, taskIdFrom(run.out));
  store.close();
  return {
    /** The first prompt of the stage, and what it was told after each rejected note. */
    told: drivers
      .calls()
      .flatMap((c) => (c.meta.stage === "ship" ? [c.prompt] : [])),
    accepted: events.flatMap((e) =>
      e.type === "output.accepted" && e.stage === "ship"
        ? [e.payload.outputs]
        : [],
    ),
  };
}

describe("the note of the stage ship", () => {
  it("is asked for again, with the reason, until it is the task's pull request and a summary", async () => {
    const { told, accepted } = await noted({ pullRequest: PR_URL }, [
      `${MADE_UP}\n\nAdds greet() and its test.`,
      PR_URL,
      NOTE,
    ]);
    expect(told).toHaveLength(3);
    expect(told[1]).toContain(
      `the address of the pull request of this task and nothing else: ${PR_URL}`,
    );
    expect(told[2]).toContain("\nThe note has nothing after the address.");
    expect(accepted).toEqual([{ note: NOTE }]);
  });

  it("AC2: is asked for again until it says below the address what opens the gate", async () => {
    const line = "Not landed on its review alone: it deletes a test";
    const right = `${PR_URL}\n${line}\n\nAdds greet() and its test.`;
    const { told, accepted } = await noted(
      { pullRequest: PR_URL },
      [NOTE, right],
      { "factory/ship/facts.mjs": `console.log(${JSON.stringify(line)});\n` },
    );
    expect(told).toHaveLength(2);
    expect(told[1]).toContain("The first line of the note below the address");
    expect(told[1]).toContain(line);
    expect(accepted).toEqual([{ note: right }]);
  });

  it("is a text without an address when the task has no pull request", async () => {
    const text = "Adds greet() and its test.";
    const { told, accepted } = await noted({ title: "Add greet()" }, [
      " \n",
      `${MADE_UP}\n\n${text}`,
      text,
    ]);
    expect(told).toHaveLength(3);
    expect(told[1]).toContain("\nThe note is empty.");
    expect(told[2]).toContain("\nThis task has no pull request");
    expect(accepted).toEqual([{ note: text }]);
  });
});

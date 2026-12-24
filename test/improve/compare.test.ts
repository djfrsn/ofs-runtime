/**
 * Evals of `ofs improve compare` and `ofs improve diff`, with the scripted fake agent (no model):
 * - compare runs the benchmark on the factory as it is and on the proposed one from any folder,
 *   writes both reports beside the proposal's record and leaves nothing registered;
 * - a registration an earlier compare left behind is removed, one a person made is kept;
 * - compare is a person's command; diff only reads and prints the change of a branch or a patch;
 * - an id is found across the registered factories, and one in two of them is an error.
 */
import {
  cpSync,
  existsSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { COMPARE_REGISTRATION } from "../../src/cli/actions/improve-compare.js";
import type { FakeRule } from "../../src/exec/fake-agent.js";
import { listProposals, proposalFolder } from "../../src/improve/read.js";
import type { ProposalRecord } from "../../src/improve/records.js";
import { readConfig } from "../../src/registry/config.js";
import { BESIDE } from "../helpers/beside.js";
import { cli, fakeDrivers, personEnv, useTemp } from "../runtime/helpers.js";
import {
  GOOD,
  GOOD_PROMPT,
  NAME,
  proposalReply,
  setupIn,
  WORK,
  type Setup,
} from "./propose-helpers.js";

// The tests run beside each other: most of their time is spent waiting for programs.
const temp = useTemp("file");

interface Proposed {
  s: Setup;
  record: ProposalRecord;
  folder: string;
  /** The record's file as `ofs improve` wrote it. */
  written: string;
  env: NodeJS.ProcessEnv;
}

/** A factory with an open proposal, and where its record is. */
async function proposed(options: { git?: boolean } = {}): Promise<Proposed> {
  const s = await setupIn(temp, options);
  const rules: FakeRule[] =
    options.git === false
      ? [
          {
            kind: "stage",
            stage: "improve",
            reply: proposalReply({
              files: { "workers/implementer/worker.md": GOOD_PROMPT },
            }),
          },
        ]
      : [GOOD];
  const run = await cli(["improve", "--factory", NAME], {
    home: s.home,
    driverFactory: fakeDrivers([...rules, ...WORK]).factory,
  });
  expect(run.code, run.err).toBe(0);
  const env = personEnv({ OFS_HOME: s.home });
  const [entry] = readConfig(env).factories;
  if (entry === undefined) throw new Error("no factory is registered");
  const [record] = listProposals(entry, env);
  if (record === undefined) throw new Error("ofs improve made no proposal");
  const folder = proposalFolder(entry, env, record.id);
  const written = readFileSync(join(folder, "proposal.json"), "utf8");
  return { s, record, env, folder, written };
}

/** `ofs improve compare`, run in a folder that is in no factory. */
const compare = (
  p: Proposed,
  extra: string[] = [],
  env: NodeJS.ProcessEnv = {},
) =>
  cli(["improve", "compare", p.record.id, ...extra], {
    home: p.s.home,
    cwd: temp("elsewhere"),
    driverFactory: fakeDrivers(WORK).factory,
    env,
  });

const registeredPaths = (p: Proposed) =>
  readConfig(p.env).factories.map((f) => f.path);

describe("ofs improve compare", BESIDE, () => {
  it("runs the benchmark on both factories from any folder, writes both reports beside the record and leaves nothing registered", async () => {
    const p = await proposed();
    const before = registeredPaths(p);
    const done = await compare(p);
    expect(done.code, done.err).toBe(0);
    for (const name of ["bench-current-core.md", "bench-proposed-core.md"])
      expect(readFileSync(join(p.folder, name), "utf8")).toContain("pass");
    expect(done.err).toContain(`core: the factory as it is (${NAME})`);
    expect(done.err).toContain(
      `core: the factory as proposed (${p.record.id})`,
    );
    expect(done.err).toContain(
      `written: ${join(p.folder, "bench-proposed-core.md")}`,
    );
    expect(registeredPaths(p)).toEqual(before);
    expect(existsSync(join(p.folder, COMPARE_REGISTRATION))).toBe(false);
    // The record itself is as it was: the reports are files beside it.
    expect(readFileSync(join(p.folder, "proposal.json"), "utf8")).toBe(
      p.written,
    );
  });

  it("removes the registration an earlier compare left behind, and only that", async () => {
    const p = await proposed();
    const before = registeredPaths(p);
    const folder = p.record.git?.proposedFactory ?? "";
    const left = await cli(["register", folder], { home: p.s.home });
    expect(left.code, left.err).toBe(0);
    const entry = readConfig(p.env).factories.find(
      (f) => !before.includes(f.path),
    );
    writeFileSync(join(p.folder, COMPARE_REGISTRATION), `${entry?.id ?? ""}\n`);
    const done = await compare(p);
    expect(done.code, done.err).toBe(0);
    expect(registeredPaths(p)).toEqual(before);
  });

  it("uses a registration a person made and keeps it", async () => {
    const p = await proposed();
    const folder = p.record.git?.proposedFactory ?? "";
    expect((await cli(["register", folder], { home: p.s.home })).code).toBe(0);
    const theirs = registeredPaths(p);
    const done = await compare(p);
    expect(done.code, done.err).toBe(0);
    expect(registeredPaths(p)).toEqual(theirs);
    expect(theirs).toHaveLength(2);
  });

  it("does not run the proposed factory when the run on the factory as it is did not complete", async () => {
    const p = await proposed();
    const before = registeredPaths(p);
    rmSync(join(p.s.factory, "benchmarks"), { recursive: true });
    const done = await compare(p);
    expect(done.code).toBe(1);
    expect(done.err).toContain(
      "core: the factory as it is did not complete, so the proposed one was not run",
    );
    expect(done.err).not.toContain("written:");
    expect(existsSync(join(p.folder, "bench-proposed-core.md"))).toBe(false);
    expect(registeredPaths(p)).toEqual(before);
  });

  it("is a person's command, names its suites and says when there is nothing to compare", async () => {
    const p = await proposed();
    const agent = await compare(p, [], { CLAUDECODE: "1" });
    expect(agent.code).toBe(2);
    expect(agent.err).toContain(
      "refusing to compare a factory proposal on a benchmark",
    );
    const suite = await compare(p, ["--suite", "other"]);
    expect(suite.code).toBe(2);
    expect(suite.err).toContain('has no suite "other"; its suites: core');
    const unknown = await cli(["improve", "compare", "p-00000000-1"], {
      home: p.s.home,
      cwd: temp("nowhere"),
    });
    expect(unknown.code).toBe(2);
    expect(unknown.err).toContain(
      "no registered factory has a proposal p-00000000-1",
    );
    expect(existsSync(join(p.folder, "bench-current-core.md"))).toBe(false);
  });
});

describe("ofs improve dismiss", BESIDE, () => {
  it("finds the proposal's factory from any folder", async () => {
    const p = await proposed({ git: false });
    const done = await cli(["improve", "dismiss", p.record.id], {
      home: p.s.home,
      cwd: temp("elsewhere"),
    });
    expect(done.code, done.err).toBe(0);
    expect(done.out).toContain(`dismissed proposal ${p.record.id}`);
  });
});

describe("ofs improve diff", BESIDE, () => {
  it("prints the change of a branch from any folder, inside an agent too", async () => {
    const p = await proposed();
    const done = await cli(["improve", "diff", p.record.id], {
      home: p.s.home,
      cwd: temp("elsewhere"),
      env: { CLAUDECODE: "1" },
      interactive: false,
    });
    expect(done.code, done.err).toBe(0);
    expect(done.out).toContain(
      "diff --git a/factory/workers/implementer/worker.md b/factory/workers/implementer/worker.md",
    );
    expect(done.out).toContain("+You implement changes. Before you finish");
  });

  it("prints the patch of a factory that is not in git", async () => {
    const p = await proposed({ git: false });
    const done = await cli(["improve", "diff", p.record.id], {
      home: p.s.home,
      cwd: temp("elsewhere"),
    });
    expect(done.code, done.err).toBe(0);
    expect(done.out).toBe(readFileSync(p.record.patch?.file ?? "", "utf8"));
  });

  it("an id that two registered factories have is an error naming both, and --factory chooses", async () => {
    const p = await proposed({ git: false });
    // A second factory of another name, with a record of the same id.
    const other = temp("other");
    cpSync(p.s.factory, other, { recursive: true });
    const yaml = join(other, "factory.yaml");
    writeFileSync(
      yaml,
      readFileSync(yaml, "utf8").replace(
        `name: ${NAME}`,
        "name: other-factory",
      ),
    );
    expect((await cli(["register", other], { home: p.s.home })).code).toBe(0);
    const second = readConfig(p.env).factories.find(
      (f) => f.name === "other-factory",
    );
    if (second === undefined) throw new Error("the second factory is missing");
    cpSync(p.folder, proposalFolder(second, p.env, p.record.id), {
      recursive: true,
    });
    const both = await cli(["improve", "diff", p.record.id], {
      home: p.s.home,
      cwd: temp("elsewhere"),
    });
    expect(both.code).toBe(2);
    expect(both.err).toMatch(
      new RegExp(
        `proposal ${p.record.id} is in more than one registered factory: ${NAME} \\(.+\\) and other-factory \\(.+\\); pass --factory <id>`,
      ),
    );
    const one = await cli(
      ["improve", "diff", p.record.id, "--factory", second.id],
      { home: p.s.home, cwd: temp("elsewhere") },
    );
    expect(one.code, one.err).toBe(0);
    expect(one.out).toContain("+You implement changes. Before you finish");
  });
});

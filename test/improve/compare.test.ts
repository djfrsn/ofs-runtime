/**
 * Evals of `ofs improve compare` and `ofs improve diff`, with the scripted fake agent (no model):
 * - compare queues the benchmark for the factory as it is and the proposed one from any folder, and
 *   writes both reports beside the proposal's record;
 * - compare is a person's command; diff only reads and prints the change of a branch or a patch;
 * - an id is found across the registered factories, and one in two of them is an error.
 */
import { cpSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { proposalFolder } from "../../src/improve/read.js";
import type { ProposalRecord } from "../../src/improve/records.js";
import { readConfig, updateConfig } from "../../src/registry/config.js";
import { listBenchRuns } from "../../src/runtime/bench-read.js";
import { openRuntime } from "../../src/runtime/runtime.js";
import { runStartLoop } from "../../src/runtime/start.js";
import { BESIDE } from "../helpers/beside.js";
import { passChecks } from "../runtime/bench-suite-kit.js";
import {
  cli,
  closeBeforeRemoval,
  fakeDrivers,
  personEnv,
  useTemp,
} from "../runtime/helpers.js";
import {
  NAME,
  setupIn,
  WORK,
  writeOldProposal,
  type Setup,
} from "./propose-helpers.js";

// The tests run beside each other: most of their time is spent waiting for programs.
const temp = useTemp("file");

interface Proposed {
  s: Setup;
  record: ProposalRecord;
  folder: string;
  /** The record's file as it was written. */
  written: string;
  env: NodeJS.ProcessEnv;
}

/** A factory with an open proposal, and where its record is. */
async function proposed(
  options: { git?: boolean; suiteTasks?: number } = {},
): Promise<Proposed> {
  const s = await setupIn(temp, options);
  const record = await writeOldProposal(s);
  const env = personEnv({ OFS_HOME: s.home });
  const [entry] = readConfig(env).factories;
  if (entry === undefined) throw new Error("no factory is registered");
  const folder = proposalFolder(entry, env, record.id);
  const written = readFileSync(join(folder, "proposal.json"), "utf8");
  return { s, record, env, folder, written };
}

/** The proposal of a suite whose tasks passed their checks, so that it can be compared. */
async function comparable(): Promise<Proposed> {
  const p = await proposed({ suiteTasks: 20 });
  const [entry] = readConfig(p.env).factories;
  if (entry === undefined) throw new Error("no factory is registered");
  await passChecks(entry, p.env);
  return p;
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

/** A runner over the proposal's home; `stop` ends it. */
async function runner(p: Proposed) {
  await updateConfig(p.env, (config) => {
    config.limits.parallelRuns = 12;
  });
  const runtime = openRuntime({
    env: p.env,
    driverFactory: fakeDrivers(WORK).factory,
    pollMs: 10,
    onNotice: () => {},
  });
  const stop = new AbortController();
  const ended = runStartLoop(runtime, { signal: stop.signal, log: () => {} });
  const close = async () => {
    stop.abort();
    await ended;
    await runtime.close();
  };
  closeBeforeRemoval(close);
  return close;
}

const runsOf = (p: Proposed) => {
  const [entry] = readConfig(p.env).factories;
  if (entry === undefined) throw new Error("no factory is registered");
  return listBenchRuns(entry, p.env).filter(
    ({ plan }) => plan.kind === "comparison",
  );
};

describe("ofs improve compare", BESIDE, () => {
  it("queues the benchmark for the factory as it is and as proposed, from any folder, and writes both reports beside the record", async () => {
    const p = await comparable();
    const before = readConfig(p.env).factories;
    const stop = await runner(p);
    const done = await compare(p);
    await stop();
    expect(done.code, done.err).toBe(0);
    for (const name of ["bench-current-core.md", "bench-proposed-core.md"])
      expect(readFileSync(join(p.folder, name), "utf8")).toContain("60/60");
    expect(done.err).toContain(`core: the factory as it is (${NAME})`);
    expect(done.err).toContain(
      `core: the factory as proposed (${p.record.id})`,
    );
    expect(done.err).toContain(
      `written: ${join(p.folder, "bench-proposed-core.md")}`,
    );
    expect(runsOf(p).map(({ plan }) => plan.factory)).toEqual([
      { commit: p.record.git?.commit, branch: p.record.git?.branch },
      { commit: p.record.git?.base, branch: "main" },
    ]);
    expect(readConfig(p.env).factories).toEqual(before);
    // The record itself is as it was: the reports are files beside it.
    expect(readFileSync(join(p.folder, "proposal.json"), "utf8")).toBe(
      p.written,
    );
  });

  it("does not run the proposed factory when the run on the factory as it is did not complete", async () => {
    const p = await comparable();
    const comparing = compare(p);
    await vi.waitFor(() => expect(runsOf(p)).toHaveLength(2), {
      timeout: 20_000,
    });
    const current = runsOf(p).at(-1);
    await cli(["bench", "cancel", current?.runId ?? ""], { home: p.s.home });
    const done = await comparing;
    expect(done.code).toBe(1);
    expect(done.err).toContain(
      "the factory as it is did not complete, so the run of the proposed one was cancelled",
    );
    expect(done.err).not.toContain("written:");
    expect(runsOf(p).map(({ status }) => status)).toEqual([
      "cancelled",
      "cancelled",
    ]);
  });

  it("queues neither half when the suite is too small or the factory is in no git repository", async () => {
    const small = await proposed();
    const refused = await compare(small);
    expect(refused.code).toBe(2);
    expect(refused.err).toContain("at least 20 tasks and 3 trials");
    expect(runsOf(small)).toEqual([]);
    const plain = await proposed({ git: false });
    const outside = await compare(plain);
    expect(outside.code).toBe(2);
    expect(outside.err).toContain("is in no git repository");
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

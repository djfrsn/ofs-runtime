/**
 * The work of `ofs improve compare` and `ofs improve diff`; `src/cli/commands/improve.ts`
 * declares them. Both take a proposal's id alone and work from any folder: the factory, the
 * proposed factory and the repository are read from the proposal's record.
 */
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { compareFiles } from "../../improve/bench-commands.js";
import { findProposal, type FoundProposal } from "../../improve/find.js";
import { ImproveError } from "../../improve/record-write.js";
import type { MeasureDeps } from "../../measure/deps.js";
import { readConfig, type RegisteredFactory } from "../../registry/config.js";
import { git, realPath } from "../../registry/git.js";
import { registerFactory, unregisterFactory } from "../../registry/registry.js";
import type { CliContext } from "../context.js";
import { EXIT } from "../exit.js";
import { benchRunAction } from "./bench.js";

export interface ImproveCompareFlags {
  suite?: string;
  factory?: string;
}

export interface ImproveDiffFlags {
  factory?: string;
}

/**
 * In the folder of a proposal's record while `ofs improve compare` has the proposed factory
 * registered: the id it was registered under. Only a registration this file says was made by
 * compare is ever removed by it.
 */
export const COMPARE_REGISTRATION = "compare-registered";

const envOf = (context: CliContext) => context.options.env ?? process.env;

/** The proposed factory's folder, which a refused proposal does not have. */
function proposedFolder({ proposal }: FoundProposal): string {
  const folder = proposal.git?.proposedFactory ?? proposal.patch?.copy;
  if (proposal.state === "refused" || folder === undefined)
    throw new ImproveError(
      `proposal ${proposal.id} was refused: it kept no proposed factory to compare`,
    );
  if (!existsSync(folder))
    throw new ImproveError(
      `the proposed factory of proposal ${proposal.id} is gone (its worktree or copy was removed), so there is nothing to compare`,
    );
  return folder;
}

/** The suites to compare on: the one asked for, or every suite the record names. */
function suitesOf({ proposal }: FoundProposal, asked?: string): string[] {
  const { suites, note } = proposal.bench;
  if (suites.length === 0)
    throw new ImproveError(
      `proposal ${proposal.id} has nothing to compare on: ${note ?? "its record names no benchmark suite"}`,
    );
  if (asked === undefined) return suites;
  if (!suites.includes(asked))
    throw new ImproveError(
      `proposal ${proposal.id} has no suite ${JSON.stringify(asked)}; its suites: ${suites.join(", ")}`,
    );
  return [asked];
}

const registeredAt = (env: NodeJS.ProcessEnv, folder: string) =>
  readConfig(env).factories.find((f) => f.path === realPath(folder));

/**
 * The proposed factory, registered for the time of `fn`. A registration an earlier compare left
 * behind (its file is in the record's folder) is removed first; one a person made is used as it
 * is and stays.
 */
async function withProposed(
  env: NodeJS.ProcessEnv,
  found: FoundProposal,
  fn: (proposed: RegisteredFactory) => Promise<void>,
): Promise<void> {
  const folder = proposedFolder(found);
  const made = join(found.folder, COMPARE_REGISTRATION);
  if (existsSync(made)) {
    const left = registeredAt(env, folder);
    if (left !== undefined && left.id === readFileSync(made, "utf8").trim())
      await unregisterFactory(left.id, env);
    rmSync(made);
  }
  const theirs = registeredAt(env, folder);
  if (theirs !== undefined) {
    await fn(theirs);
    return;
  }
  const { factory } = await registerFactory(folder, { env });
  writeFileSync(made, `${factory.id}\n`);
  try {
    await fn(factory);
  } finally {
    await unregisterFactory(factory.id, env);
    rmSync(made, { force: true });
  }
}

/**
 * `ofs improve compare <proposal>`: the benchmark on the factory as it is and on the proposed
 * one, each suite's two reports written beside the proposal's record. It runs agents, so it is a
 * person's command.
 */
export async function improveCompareAction(
  context: CliContext,
  deps: MeasureDeps | undefined,
  id: string,
  opts: ImproveCompareFlags,
): Promise<void> {
  const { io } = context;
  const env = envOf(context);
  /** One benchmark run, its report written to `out`; the exit code it would have set. */
  const run = async (
    suite: string,
    factory: RegisteredFactory,
    out: string,
  ) => {
    let code: number = EXIT.ok;
    await benchRunAction(
      { ...context, setExitCode: (set) => void (code = set) },
      deps,
      suite,
      { configuration: [], task: [], factory: factory.id, out },
    );
    if (existsSync(out)) io.stderr(`written: ${out}\n`);
    return code;
  };
  try {
    const { humanTerminal } = await import("../human-terminal.js");
    humanTerminal(
      context,
      { env },
      "compare a factory proposal on a benchmark",
    );
    const found = findProposal(id, env, opts.factory);
    const suites = suitesOf(found, opts.suite);
    let worst: number = EXIT.ok;
    await withProposed(env, found, async (proposed) => {
      for (const suite of suites) {
        const files = compareFiles(found.folder, suite);
        // Reports of an earlier compare are not left to be read as this one's.
        for (const file of [files.current, files.proposed])
          rmSync(file, { force: true });
        io.stderr(`${suite}: the factory as it is (${found.entry.name})\n`);
        const current = await run(suite, found.entry, files.current);
        worst = Math.max(worst, current);
        // Without the first half there is nothing to compare the second with: it is not spent.
        if (current !== EXIT.ok) {
          io.stderr(
            `${suite}: the factory as it is did not complete, so the proposed one was not run\n`,
          );
          continue;
        }
        io.stderr(`${suite}: the factory as proposed (${id})\n`);
        worst = Math.max(worst, await run(suite, proposed, files.proposed));
      }
    });
    context.setExitCode(worst);
  } catch (error) {
    const { reportError } = await import("../report-error.js");
    context.setExitCode(reportError(io, error));
  }
}

/** The change of a proposal as text: its patch file, or the diff of its commit, read from git. */
async function diffOf({ proposal }: FoundProposal): Promise<string> {
  if (proposal.patch !== undefined && existsSync(proposal.patch.file))
    return readFileSync(proposal.patch.file, "utf8");
  const where = proposal.git;
  if (where?.commit === undefined)
    throw new ImproveError(
      `proposal ${proposal.id} kept no change to show (it was refused, or its patch file is gone)`,
    );
  const diff = await git(where.repository, ["diff", where.base, where.commit]);
  if (diff.code !== 0)
    throw new ImproveError(
      `could not read the diff of proposal ${proposal.id} in ${where.repository}: ${diff.stderr.trim() || `git diff exit ${diff.code}`}`,
    );
  return diff.stdout;
}

/** `ofs improve diff <proposal>`: prints the proposal's change. Read-only; anyone may run it. */
export async function improveDiffAction(
  context: CliContext,
  id: string,
  opts: ImproveDiffFlags,
): Promise<void> {
  try {
    const found = findProposal(id, envOf(context), opts.factory);
    context.io.stdout(await diffOf(found));
    context.setExitCode(EXIT.ok);
  } catch (error) {
    const { reportError } = await import("../report-error.js");
    context.setExitCode(reportError(context.io, error));
  }
}

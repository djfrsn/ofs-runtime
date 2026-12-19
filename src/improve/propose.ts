/**
 * One proposal: an agent session changes the factory's files in a worktree of the repository
 * that holds the factory folder (or in a copy, when the folder is not in git), the runtime checks
 * the change mechanically, and the result is a branch with one commit (or a patch file) and a
 * proposal record. Nothing is merged, pushed or opened as a pull request.
 *
 * The commit message holds ids only (proposal, pattern, tasks, events): a factory folder can be
 * in a public repository and the log's text stays on this machine.
 */
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { join, relative, sep } from "node:path";
import type { ValidateResult } from "../load/index.js";
import type {
  AgentDriver,
  EffectiveFactory,
  EffectiveWorker,
} from "../model/types.js";
import { git, gitOk, realPath, workTreeRoot } from "../registry/git.js";
import { FALLBACK_IDENTITY } from "../registry/worktrees.js";
import {
  checkLoosening,
  checkPaths,
  promptFiles,
  type ChangedPath,
  type Refusal,
} from "./loosen.js";
import type { Pattern } from "./patterns.js";
import {
  firstPrompt,
  readProposalReply,
  retryPrompt,
  type ProposalResult,
} from "./prompt.js";
import { ImproveError, nextProposalId, writeProposal } from "./record-write.js";
import {
  proposalDir,
  type ProposalCost,
  type ProposalRecord,
  type ProposalTurn,
} from "./records.js";

/** Never run the person's git hooks. */
const NO_HOOKS = ["-c", "core.hooksPath=/dev/null"];
/** Most event ids listed in a commit message. */
const MAX_IDS = 100;

export interface ProposeInput {
  entry: { id: string; name: string; path: string };
  /** `$OFS_HOME/factories/<id>`. */
  stateDir: string;
  pattern: Pattern;
  driver: AgentDriver;
  /** The worker whose harness runs the session (its prompt is replaced by the improve prompt). */
  worker: EffectiveWorker;
  /** The factory's worker id it was made from (`x-ofs.improve.worker`, else the foreman). */
  workerId: string;
  maxTurns: number;
  /** Validates a factory folder (with this machine's component sources). */
  validate: (root: string) => Promise<ValidateResult>;
  who: { by: string; channel: string; interactive: boolean };
  now?: () => Date;
  onProgress?: (line: string) => void;
}

/** Quotes a word for a POSIX shell when needed. */
function shellQuote(s: string): string {
  return /^[A-Za-z0-9_./:@=+-]+$/.test(s) ? s : `'${s.replace(/'/g, `'\\''`)}'`;
}

const posix = (p: string) => p.split(sep).join("/");

/** Files of a folder, factory-relative with `/`, without `.git` and `node_modules`, at most `limit`. */
function listFiles(root: string, limit = 300): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir).toSorted()) {
      if (out.length >= limit) return;
      if (name === ".git" || name === "node_modules") continue;
      const full = join(dir, name);
      const st = statSync(full, { throwIfNoEntry: false });
      if (!st) continue;
      if (st.isDirectory()) walk(full);
      else out.push(posix(relative(root, full)));
    }
  };
  walk(root);
  return out;
}

/** Paths whose content differs between two folders (added, changed or removed). */
function diffFolders(a: string, b: string): string[] {
  const fa = new Set(listFiles(a, Number.MAX_SAFE_INTEGER));
  const fb = new Set(listFiles(b, Number.MAX_SAFE_INTEGER));
  const out: string[] = [];
  for (const p of new Set([...fa, ...fb])) {
    if (!fa.has(p) || !fb.has(p)) out.push(p);
    else if (!readFileSync(join(a, p)).equals(readFileSync(join(b, p))))
      out.push(p);
  }
  return out.toSorted();
}

interface Workspace {
  mode: "git" | "patch";
  /** Where the agent works: the factory folder in the worktree, or the copy. */
  factoryDir: string;
  changed(): Promise<ChangedPath[]>;
  /** Records the change (one commit, or a patch file); returns what to put in the record. */
  finish(
    id: string,
    pattern: Pattern,
  ): Promise<Pick<ProposalRecord, "git" | "patch">>;
  /** Removes the worktree and branch (or the copies) after a refusal. */
  discard(): Promise<void>;
  record(): Pick<ProposalRecord, "git" | "patch">;
}

/** The commit message of a proposal: ids and counts only, never text from the log. */
export function commitMessage(
  id: string,
  pattern: Pick<Pattern, "id" | "count" | "taskIds" | "eventIds">,
): string {
  const events = pattern.eventIds.slice(0, MAX_IDS);
  const more = pattern.eventIds.length - events.length;
  return [
    `ofs improve: proposal ${id} (pattern ${pattern.id})`,
    "",
    `Signals: ${pattern.count} from ${pattern.taskIds.length} tasks`,
    `Tasks: ${pattern.taskIds.join(", ")}`,
    `Events: ${events.join(", ")}${more > 0 ? ` and ${more} more` : ""}`,
    "",
  ].join("\n");
}

async function gitWorkspace(
  repo: string,
  factoryRel: string,
  dir: string,
  id: string,
): Promise<Workspace> {
  const base = (await gitOk(repo, ["rev-parse", "HEAD"])).trim();
  const branch = `ofs/improve-${id}`;
  if (
    (
      await git(repo, [
        "rev-parse",
        "--verify",
        "--quiet",
        `refs/heads/${branch}`,
      ])
    ).code === 0
  ) {
    throw new ImproveError(
      `branch ${branch} already exists in ${repo}; delete it or dismiss the proposal first`,
    );
  }
  const worktree = join(dir, "worktree");
  mkdirSync(dir, { recursive: true });
  const added = await git(repo, [
    ...NO_HOOKS,
    "worktree",
    "add",
    "-q",
    "-b",
    branch,
    worktree,
    base,
  ]);
  if (added.code !== 0)
    throw new ImproveError(
      `could not add a worktree for the proposal: ${added.stderr.trim().split("\n").slice(-2).join(" ")}`,
    );
  const factoryDir = factoryRel === "" ? worktree : join(worktree, factoryRel);
  const info = (commit?: string): Pick<ProposalRecord, "git"> => {
    const gitInfo: NonNullable<ProposalRecord["git"]> = {
      repository: repo,
      factoryDir: factoryRel,
      branch,
      base,
      worktree,
      proposedFactory: factoryDir,
    };
    if (commit !== undefined) gitInfo.commit = commit;
    return { git: gitInfo };
  };
  return {
    mode: "git",
    factoryDir,
    async changed() {
      // Against the base: the working tree (and any commit the agent made), plus untracked files.
      const tracked = (
        await gitOk(worktree, ["diff", "--name-only", "-z", base])
      ).split("\0");
      const untracked = (
        await gitOk(worktree, [
          "ls-files",
          "--others",
          "--exclude-standard",
          "-z",
        ])
      ).split("\0");
      const all = [
        ...new Set([...tracked, ...untracked].filter((p) => p !== "")),
      ].toSorted();
      return all.map((p) => {
        if (factoryRel === "") return { path: p, outside: false };
        return p.startsWith(`${factoryRel}/`)
          ? { path: p.slice(factoryRel.length + 1), outside: false }
          : { path: p, outside: true };
      });
    },
    async finish(pid, pattern) {
      // One commit on the base, whatever the agent did with git: its tree is the final tree.
      await gitOk(worktree, ["reset", "-q", "--soft", base]);
      await gitOk(worktree, ["add", "-A"]);
      if ((await git(worktree, ["diff", "--cached", "--quiet"])).code === 0)
        throw new ImproveError(
          "the change is empty for git (only ignored files changed)",
        );
      const identity: string[] = [];
      const name = (await git(worktree, ["config", "user.name"])).stdout.trim();
      const email = (
        await git(worktree, ["config", "user.email"])
      ).stdout.trim();
      if (name === "" || email === "")
        identity.push(
          "-c",
          `user.name=${FALLBACK_IDENTITY.name}`,
          "-c",
          `user.email=${FALLBACK_IDENTITY.email}`,
        );
      const committed = await git(worktree, [
        ...NO_HOOKS,
        ...identity,
        "-c",
        "commit.gpgsign=false",
        "commit",
        "-q",
        "--no-verify",
        "-m",
        commitMessage(pid, pattern),
      ]);
      if (committed.code !== 0)
        throw new ImproveError(
          `could not commit the proposal: ${committed.stderr.trim().split("\n").slice(-2).join(" ")}`,
        );
      const commit = (await gitOk(worktree, ["rev-parse", "HEAD"])).trim();
      return info(commit);
    },
    async discard() {
      await git(repo, ["worktree", "remove", "--force", worktree]);
      await git(repo, ["branch", "-D", branch]);
      rmSync(worktree, { recursive: true, force: true });
    },
    record: () => info(),
  };
}

/** Whether a path copied into a patch workspace is outside `.git` and `node_modules`. */
const notGitOrModules = (src: string) =>
  !src.split(sep).some((part) => part === ".git" || part === "node_modules");

function patchWorkspace(root: string, dir: string): Workspace {
  const base = join(dir, "base");
  const copy = join(dir, "factory");
  const file = join(dir, "proposal.patch");
  mkdirSync(dir, { recursive: true });
  cpSync(root, base, { recursive: true, filter: notGitOrModules });
  cpSync(root, copy, { recursive: true, filter: notGitOrModules });
  return {
    mode: "patch",
    factoryDir: copy,
    async changed() {
      return diffFolders(base, copy).map((path) => ({ path, outside: false }));
    },
    async finish() {
      const diff = await git(dir, [
        "diff",
        "--no-index",
        "--binary",
        "--no-prefix",
        "base",
        "factory",
      ]);
      if (diff.code !== 1)
        throw new ImproveError(
          `could not write the patch: ${diff.stderr.trim() || `git diff exit ${diff.code}`}`,
        );
      // `base/x` -> `a/x`, `factory/x` -> `b/x`: the patch applies with `git apply` (or `patch -p1`) in the factory folder.
      const text = diff.stdout
        .split("\n")
        .map((line) =>
          line.startsWith("diff --git ")
            ? line.replace(
                /^diff --git base\/(.*) factory\/(.*)$/,
                "diff --git a/$1 b/$2",
              )
            : line.startsWith("--- base/")
              ? `--- a/${line.slice("--- base/".length)}`
              : line.startsWith("+++ factory/")
                ? `+++ b/${line.slice("+++ factory/".length)}`
                : line,
        )
        .join("\n");
      writeFileSync(file, text);
      rmSync(base, { recursive: true, force: true });
      return { patch: { file, copy } };
    },
    async discard() {
      rmSync(base, { recursive: true, force: true });
      rmSync(copy, { recursive: true, force: true });
    },
    record: () => ({ patch: { file, copy } }),
  };
}

/** The workspace: a worktree when factory.yaml is tracked in the repository's HEAD, else a copy. */
async function openWorkspace(
  factoryRoot: string,
  dir: string,
  id: string,
): Promise<Workspace> {
  const root = realPath(factoryRoot);
  const repo = await workTreeRoot(root);
  if (repo !== undefined) {
    const rel = posix(relative(repo, root));
    const tracked = await git(repo, [
      "cat-file",
      "-e",
      `HEAD:${rel === "" ? "" : `${rel}/`}factory.yaml`,
    ]);
    if (tracked.code === 0) return gitWorkspace(repo, rel, dir, id);
  }
  return patchWorkspace(root, dir);
}

/** The exact commands that compare the current factory with the proposed one on each suite. */
export function benchCommands(
  current: string,
  proposed: string,
  suites: readonly string[],
  outDir: string,
): ProposalRecord["bench"] {
  if (suites.length === 0) {
    return {
      suites: [],
      commands: [],
      note: "the factory has no benchmark suite (benchmarks/<suite>/suite.yaml), so there is nothing to compare the two on; read the diff, or add a suite to the factory first",
    };
  }
  const q = shellQuote;
  const commands: string[] = [];
  for (const s of suites)
    commands.push(
      `ofs bench ${q(s)} --factory ${q(current)} --out ${q(join(outDir, `bench-current-${s}.md`))}`,
    );
  commands.push(`ofs register ${q(proposed)}`);
  for (const s of suites)
    commands.push(
      `ofs bench ${q(s)} --factory ${q(proposed)} --out ${q(join(outDir, `bench-proposed-${s}.md`))}`,
    );
  commands.push(`ofs unregister ${q(proposed)}`);
  return { suites: [...suites], commands };
}

function addCost(
  turns: Array<
    | { costUsd?: number; inputTokens?: number; outputTokens?: number }
    | undefined
  >,
): ProposalCost {
  let reported = 0;
  const out: ProposalCost = { reported: false, text: "not reported" };
  for (const u of turns) {
    if (u?.costUsd !== undefined) {
      out.costUsd = (out.costUsd ?? 0) + u.costUsd;
      reported += 1;
    }
    if (u?.inputTokens !== undefined)
      out.inputTokens = (out.inputTokens ?? 0) + u.inputTokens;
    if (u?.outputTokens !== undefined)
      out.outputTokens = (out.outputTokens ?? 0) + u.outputTokens;
  }
  if (reported > 0 && out.costUsd !== undefined) {
    out.costUsd = Math.round(out.costUsd * 1e6) / 1e6;
    out.reported = reported === turns.length;
    out.text = `$${out.costUsd.toFixed(4)}${reported < turns.length ? ` (${reported} of ${turns.length} turns reported a cost)` : ""}`;
  }
  return out;
}

function diagnosticsText(result: ValidateResult): string[] {
  return result.diagnostics
    .filter((d) => d.severity === "error")
    .slice(0, 10)
    .map(
      (d) =>
        `the changed factory is not valid: ${d.file ?? "."}${d.pointer ? `:${d.pointer}` : ""} ${d.code} ${d.message}`,
    );
}

/** The pattern as the record keeps it; the signals come last, after a roll-up's members. */
function recordedPattern(p: Pattern): ProposalRecord["pattern"] {
  const pattern: Omit<ProposalRecord["pattern"], "signals"> = {
    id: p.id,
    key: p.key,
    label: p.label,
    count: p.count,
    taskIds: p.taskIds,
    eventIds: p.eventIds,
    why: p.why ?? "threshold",
  };
  if (p.rollup) pattern.rollup = p.rollup;
  return Object.assign(pattern, { signals: p.signals });
}

/** Runs the session and records the proposal (state `open`, or `refused` after the bound). */
export async function propose(input: ProposeInput): Promise<ProposalRecord> {
  const now = input.now ?? (() => new Date());
  const say = input.onProgress ?? (() => undefined);
  const id = nextProposalId(input.stateDir, input.pattern.id);
  const dir = proposalDir(input.stateDir, id);
  const ws = await openWorkspace(input.entry.path, dir, id);
  say(`candidate ${input.pattern.id}: ${input.pattern.label}`);
  say(
    ws.mode === "git"
      ? `proposal ${id}: working on branch ${ws.record().git?.branch} in ${ws.factoryDir}`
      : `proposal ${id}: the factory is not in git; working on a copy in ${ws.factoryDir}`,
  );

  const turns: ProposalTurn[] = [];
  const usage: Array<
    | { costUsd?: number; inputTokens?: number; outputTokens?: number }
    | undefined
  > = [];
  let accepted: { result: ProposalResult; files: string[] } | undefined;
  let finished: Pick<ProposalRecord, "git" | "patch"> | undefined;
  let suites: string[] | undefined;
  try {
    const before = await input.validate(ws.factoryDir);
    if (!before.effective)
      throw new ImproveError(
        `the factory is not valid now; fix it first (ofs validate ${input.entry.path})`,
      );
    const beforeFactory: EffectiveFactory = before.effective;
    suites = Object.keys(beforeFactory.loaded.benchmarks).toSorted();
    // A prompt file the changed blueprint names may change only when it is new: pointing a stage at an
    // existing file (a script a check runs, say) and then editing it must not pass as a prompt change.
    const existing = new Set(listFiles(ws.factoryDir, Number.MAX_SAFE_INTEGER));
    let prompt = firstPrompt({
      factoryName: input.entry.name,
      pattern: input.pattern,
      files: listFiles(ws.factoryDir),
      factoryYaml: readFileSync(join(ws.factoryDir, "factory.yaml"), "utf8"),
      maxTurns: input.maxTurns,
    });
    const sessionKey = `improve:${id}`;
    for (
      let turn = 1;
      turn <= input.maxTurns && accepted === undefined;
      turn += 1
    ) {
      say(`  turn ${turn} of ${input.maxTurns}`);
      const result = await input.driver.runTurn({
        taskId: `improve-${id}`,
        kind: "stage",
        worker: input.worker,
        sessionKey,
        cwd: ws.factoryDir,
        prompt,
        meta: { stage: "improve", attempt: turn },
      });
      usage.push(result.usage);
      const reasons: Refusal[] = [];
      const reply = readProposalReply(result.text);
      if (!reply.ok) reasons.push({ rule: "result", message: reply.error });
      const changed = await ws.changed();
      if (changed.length === 0)
        reasons.push({ rule: "empty", message: "no file changed" });
      const prompts = new Set(promptFiles(beforeFactory.loaded.factory.data));
      const after =
        changed.length > 0 ? await input.validate(ws.factoryDir) : undefined;
      if (after?.loaded)
        for (const p of promptFiles(after.loaded.factory.data))
          if (!existing.has(p)) prompts.add(p);
      const pathRefusals = checkPaths(changed, prompts);
      reasons.push(...pathRefusals);
      if (after && pathRefusals.length === 0) {
        if (!after.effective)
          reasons.push(
            ...diagnosticsText(after).map((message) => ({
              rule: "invalid",
              message,
            })),
          );
        else reasons.push(...checkLoosening(beforeFactory, after.effective));
      }
      if (reasons.length === 0 && reply.ok) {
        turns.push({ turn });
        accepted = { result: reply.value, files: changed.map((c) => c.path) };
      } else {
        turns.push({ turn, refused: reasons });
        say(`  refused: ${reasons.map((r) => r.message).join("; ")}`);
        prompt = retryPrompt(
          reasons.map((r) => r.message),
          turn + 1,
          input.maxTurns,
        );
      }
    }
    if (accepted) finished = await ws.finish(id, input.pattern);
    else await ws.discard();
  } catch (error) {
    await ws.discard().catch(() => undefined);
    rmSync(dir, { recursive: true, force: true });
    throw error;
  }

  const proposedFactory =
    finished?.git?.proposedFactory ?? finished?.patch?.copy ?? ws.factoryDir;
  const p = input.pattern;
  const record: ProposalRecord = {
    schemaVersion: 1,
    id,
    factory: { id: input.entry.id, name: input.entry.name },
    createdAt: now().toISOString(),
    by: input.who.by,
    channel: input.who.channel,
    interactive: input.who.interactive,
    state: accepted ? "open" : "refused",
    pattern: recordedPattern(p),
    session: {
      worker: input.workerId,
      adapter: input.worker.harness.type,
      model: input.worker.harness.model,
      maxTurns: input.maxTurns,
    },
    turns,
    cost: addCost(usage),
    mode: ws.mode,
    ...(finished ?? ws.record()),
    files: accepted?.files ?? [],
    summary: accepted?.result.summary ?? "",
    changes: accepted?.result.changes ?? [],
    bench: accepted
      ? benchCommands(input.entry.path, proposedFactory, suites ?? [], dir)
      : {
          suites: suites ?? [],
          commands: [],
          note: "refused: no proposal to compare",
        },
  };
  if (!accepted && record.git) delete record.git.commit;
  writeProposal(input.stateDir, record);
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  return record;
}

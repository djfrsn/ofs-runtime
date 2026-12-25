/**
 * A factory file drafted in the control room: validating the factory with it, and publishing it
 * (docs/ui.md, "A factory file drafted on the page"). Neither touches the person's working copy.
 * A check validates a copy of the factory's folder, made in the home, with the file added, and
 * removes the copy.
 * Publishing makes a branch from the repository's target branch in a worktree of the runtime's
 * own, commits the one file there, pushes the branch and opens a pull request, the way a task is
 * delivered; without a remote it leaves the branch. It never merges, never forces a push, and
 * never writes over a file. Publishing acts for a person and refuses inside an agent's session.
 */
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { createPullRequest } from "../deliver/pr.js";
import {
  programPath,
  tail,
  TOOL_ENV,
  withoutCredentials,
} from "../deliver/programs.js";
import { pushTaskBranch } from "../deliver/push.js";
import {
  chooseRemoteName,
  remoteNames,
  stopped,
  toolRunner,
  type DeliveryTarget,
} from "../deliver/target.js";
import { buildCommandEnv } from "../exec/command-env.js";
import { factoryPaths } from "../exec/home.js";
import { shortId } from "../exec/ids.js";
import { hasErrors } from "../load/codes.js";
import { validateFactory } from "../load/index.js";
import type { Diagnostic, EffectiveFactory } from "../model/types.js";
import { componentSourceOptions } from "../registry/config.js";
import { describeRemote, parseRemoteUrl } from "../registry/remote.js";
import { git, hasIdentity, realPath, workTreeRoot } from "../registry/git.js";
import { FALLBACK_IDENTITY } from "../registry/worktrees.js";
import { chooseFactory } from "./choose-factory.js";
import { assertHuman, type HumanActor } from "./human.js";
import type { Runtime } from "./runtime.js";

/** Never run the person's git hooks. */
const NO_HOOKS = ["-c", "core.hooksPath=/dev/null"];

/** A draft that cannot be checked or published as it is; the message names no folder. */
export class DraftError extends Error {}

/** The factory with the draft does not validate. */
export class DraftInvalidError extends DraftError {
  constructor(diagnostics: readonly Diagnostic[]) {
    super(
      `the factory does not validate with the draft: ${diagnostics
        .filter((d) => d.severity === "error")
        .map((d) => d.message)
        .join("; ")}`,
    );
  }
}

/** A file of the factory, at a path the factory format defines, with its text. */
export interface DraftFile {
  /** Factory-relative, with `/`. The caller composes it; it is checked again here. */
  path: string;
  text: string;
  /** What the commit and the pull request are called. */
  title: string;
  /** The branch the runtime makes for it. */
  branch: string;
}

export interface DraftCheck {
  exists: boolean;
  diagnostics: Array<Diagnostic & { before: boolean }>;
  /** The factory with the file, where it loads. */
  effective: EffectiveFactory | undefined;
}

export interface Published {
  branch: string;
  commit: string;
  base: string;
  pushed: boolean;
  pullRequest?: string;
  note?: string;
}

/** The kinds of file the factory format defines, at the paths it defines; nothing else is written. */
const DEFINED = [
  /^scorers\/[a-z0-9][a-z0-9-]{0,62}\/scorer\.md$/,
  /^automations\/[a-z0-9][a-z0-9-]{0,62}\/automation\.md$/,
];

function assertDefined(file: DraftFile): void {
  if (!DEFINED.some((path) => path.test(file.path)))
    throw new DraftError(
      `${file.path} is not a file the factory format defines a place for`,
    );
}

const validation = (runtime: Runtime) => {
  const config = runtime.config();
  return {
    defaultHarnessType: config.defaultHarness,
    ...componentSourceOptions(config, runtime.env),
    offline: true,
  };
};

const keyOf = (d: Diagnostic) =>
  JSON.stringify([d.severity, d.code, d.file, d.pointer, d.message]);

/** Validates a copy of the factory with the file added. The copy is removed before it returns. */
export async function checkDraft(
  runtime: Runtime,
  factory: string,
  file: DraftFile,
): Promise<DraftCheck> {
  assertDefined(file);
  const entry = await chooseFactory(runtime, factory);
  if (!existsSync(join(entry.path, "factory.yaml")))
    throw new DraftError(
      "the factory has no folder with its files on this machine (it is read from a branch), so a draft cannot be validated with it here",
    );
  // In the home, as a publish's worktree is: nothing of a draft is left in the system's folder.
  const drafts = join(
    factoryPaths({ name: entry.name, root: entry.path }, runtime.env).dir,
    "drafts",
  );
  mkdirSync(drafts, { recursive: true });
  const copy = mkdtempSync(join(drafts, "check-"));
  try {
    cpSync(entry.path, copy, {
      recursive: true,
      filter: (source) => {
        const name = source.split(sep).at(-1);
        return name !== ".git" && name !== "node_modules";
      },
    });
    // Shared components beside the factory are not in the copy: they are read where they are.
    const options = { ...validation(runtime), relativeTo: entry.path };
    // What the factory had before the draft is not the draft's.
    const had = new Set(
      (await validateFactory(copy, options)).diagnostics.map(keyOf),
    );
    const target = join(copy, file.path);
    const exists = existsSync(target);
    if (!exists) {
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, file.text);
    }
    const { diagnostics, effective } = await validateFactory(copy, options);
    return {
      exists,
      effective,
      diagnostics: diagnostics.map((d) => ({
        ...d,
        before: had.has(keyOf(d)),
      })),
    };
  } finally {
    rmSync(copy, { recursive: true, force: true });
  }
}

interface Tools {
  git: string;
  env: NodeJS.ProcessEnv;
}

/** The last lines of what git said, without credentials and without the folders it names. */
const said = (text: string, folders: readonly string[]) => {
  let out = tail(withoutCredentials(text));
  for (const folder of folders)
    if (folder !== "") out = out.replaceAll(folder, "<folder>");
  return out;
};

/** The target branch of the repository: the remote's default, as the clone recorded it. */
async function targetOf(
  repo: string,
  remote: string | undefined,
): Promise<{ ref: string; name: string }> {
  if (remote !== undefined) {
    const head = await git(repo, [
      "symbolic-ref",
      "--short",
      `refs/remotes/${remote}/HEAD`,
    ]);
    const ref = head.stdout.trim();
    if (head.code === 0 && ref.startsWith(`${remote}/`))
      return { ref, name: ref.slice(remote.length + 1) };
    throw new DraftError(
      `the remote ${remote} does not say which branch is its default, so the runtime does not know which branch to start from; run: git remote set-head ${remote} --auto`,
    );
  }
  const current = (await git(repo, ["branch", "--show-current"])).stdout.trim();
  if (current === "")
    throw new DraftError(
      "the factory's repository has no remote and no branch checked out, so there is no branch to start from",
    );
  return { ref: current, name: current };
}

/** `host/owner/name` of the address the remote pushes to, when it is a forge's. */
async function forgeOf(
  repo: string,
  remote: string,
): Promise<{ host?: string; repo?: string }> {
  const url = await git(repo, ["remote", "get-url", "--push", remote]);
  const parsed = url.code === 0 ? parseRemoteUrl(url.stdout.trim()) : undefined;
  return parsed === undefined
    ? {}
    : { host: parsed.host, repo: describeRemote(parsed) };
}

async function commitFile(
  worktree: string,
  path: string,
  message: string,
  folders: readonly string[],
): Promise<string> {
  const added = await git(worktree, ["add", "--", path]);
  if (added.code !== 0)
    throw new DraftError(
      `git could not add the file: ${said(added.stderr, folders)}`,
    );
  const identity = (await hasIdentity(worktree))
    ? []
    : [
        "-c",
        `user.name=${FALLBACK_IDENTITY.name}`,
        "-c",
        `user.email=${FALLBACK_IDENTITY.email}`,
      ];
  const committed = await git(worktree, [
    ...NO_HOOKS,
    ...identity,
    "-c",
    "commit.gpgsign=false",
    "commit",
    "-q",
    "--no-verify",
    "-m",
    message,
  ]);
  if (committed.code !== 0)
    throw new DraftError(
      `git could not commit the file: ${said(committed.stderr, folders)}`,
    );
  return (await git(worktree, ["rev-parse", "HEAD"])).stdout.trim();
}

/** Pushes the branch and opens the pull request; what was not done is said, never thrown. */
async function deliverBranch(input: {
  tools: Tools;
  target: DeliveryTarget;
  commit: string;
  title: string;
  body: string;
  dir: string;
  folders: readonly string[];
}): Promise<Pick<Published, "pushed" | "pullRequest" | "note">> {
  const { tools, target, commit, folders } = input;
  const run = toolRunner(tools.env);
  const pushed = await pushTaskBranch(tools.git, target, run, {
    commit,
    source: commit,
  });
  if (stopped(pushed))
    return {
      pushed: false,
      note: `The branch is in the repository on this machine and was not pushed: ${said(pushed.problem.reason, folders)}. Push it yourself, in the factory's repository: git push ${target.remote} ${target.branch}`,
    };
  const gh = programPath("gh", tools.env);
  if (gh === undefined)
    return {
      pushed: true,
      note: "The branch is pushed. No pull request was opened: the GitHub CLI (gh) is not on the PATH of the commands the runtime runs. Open one for the branch on the forge.",
    };
  const bodyFile = join(input.dir, "body.md");
  writeFileSync(bodyFile, input.body);
  const opened = await createPullRequest({
    gh,
    target,
    title: input.title,
    bodyFile,
    draft: false,
    run,
  });
  if (stopped(opened))
    return {
      pushed: true,
      note: `The branch is pushed. No pull request was opened: ${said(opened.problem.reason, folders)}`,
    };
  return { pushed: true, pullRequest: opened.url };
}

/** Where a draft is published: the repository, its remote and target branch, and the tools. */
async function placeOf(runtime: Runtime, folder: string, branch: string) {
  const repo = await workTreeRoot(folder);
  if (repo === undefined)
    throw new DraftError(
      "the factory's folder is not in a git repository, so there is no branch to publish to; write the file into the folder yourself",
    );
  const factoryRel = relative(realPath(repo), realPath(folder))
    .split(sep)
    .join("/");
  const env = buildCommandEnv(
    { parent: runtime.env, pass: runtime.config().commands.env.pass },
    TOOL_ENV,
  );
  const gitPath = programPath("git", env);
  if (gitPath === undefined)
    throw new DraftError(
      "git is not on the PATH of the commands the runtime runs",
    );
  const names = remoteNames((await git(repo, ["remote"])).stdout);
  const remote = chooseRemoteName(names);
  if (remote === undefined && names.length > 0)
    throw new DraftError(
      `the factory's repository has several remotes (${names.join(", ")}) and none named origin, so the runtime cannot tell which one to push to`,
    );
  const base = await targetOf(repo, remote);
  const branchRef = `refs/heads/${branch}`;
  if (
    (await git(repo, ["rev-parse", "--verify", "--quiet", branchRef])).code ===
    0
  )
    throw new DraftError(
      `the branch ${branch} already exists in the factory's repository: a draft of this name was published before. Delete the branch, or give the draft another name`,
    );
  return { repo, factoryRel, env, gitPath, remote, base };
}

/**
 * Publishes the file: one commit on a new branch from the repository's target branch, pushed,
 * with a pull request. The person's working copy and its branch are not touched.
 */
export async function publishDraft(
  runtime: Runtime,
  factory: string,
  file: DraftFile,
  who: HumanActor = {},
): Promise<Published> {
  assertHuman(runtime, "publish a factory file");
  assertDefined(file);
  const entry = await chooseFactory(runtime, factory);
  const { repo, factoryRel, env, gitPath, remote, base } = await placeOf(
    runtime,
    entry.path,
    file.branch,
  );
  const paths = factoryPaths(
    { name: entry.name, root: entry.path },
    runtime.env,
  );
  const dir = join(paths.dir, "drafts", shortId("d"));
  const worktree = join(dir, "worktree");
  const folders = [realPath(repo), repo, dir, runtime.home];
  mkdirSync(dir, { recursive: true });
  const added = await git(repo, [
    ...NO_HOOKS,
    "worktree",
    "add",
    "-q",
    "-b",
    file.branch,
    worktree,
    base.ref,
  ]);
  if (added.code !== 0) {
    rmSync(dir, { recursive: true, force: true });
    throw new DraftError(
      `git could not make a worktree for the draft: ${said(added.stderr, folders)}`,
    );
  }
  let committed = false;
  try {
    const root = factoryRel === "" ? worktree : join(worktree, factoryRel);
    const target = join(root, file.path);
    if (existsSync(target))
      throw new DraftError(
        `${file.path} is already a file of the factory on ${base.name}: a draft adds a file and never writes over one`,
      );
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, file.text);
    // Never an earlier check: the factory as the target branch has it, with the file.
    const { diagnostics } = await validateFactory(root, validation(runtime));
    if (hasErrors(diagnostics)) throw new DraftInvalidError(diagnostics);
    const by = who.name === undefined ? "" : ` by ${who.name}`;
    const commit = await commitFile(
      worktree,
      factoryRel === "" ? file.path : `${factoryRel}/${file.path}`,
      `${file.title}\n\nDrafted in the control room${by} and published by the runtime.\n`,
      folders,
    );
    committed = true;
    const published: Published = {
      branch: file.branch,
      commit,
      base: base.name,
      pushed: false,
    };
    if (remote === undefined)
      return {
        ...published,
        note: "The factory's repository has no remote, so the branch was left in it and no pull request was opened. Merge the branch yourself.",
      };
    const pushTarget: DeliveryTarget = {
      dir: worktree,
      repository: entry.name,
      branch: file.branch,
      remote,
      base: base.name,
      ...(await forgeOf(repo, remote)),
    };
    return {
      ...published,
      ...(await deliverBranch({
        tools: { git: gitPath, env },
        target: pushTarget,
        commit,
        title: file.title,
        body: `Adds \`${factoryRel === "" ? file.path : `${factoryRel}/${file.path}`}\`.\n\nDrafted in the control room${by}; the factory validates with it. Published by the runtime, which does not merge.\n`,
        dir,
        folders,
      })),
    };
  } finally {
    await git(repo, ["worktree", "remove", "--force", worktree]);
    rmSync(dir, { recursive: true, force: true });
    await git(repo, ["worktree", "prune"]);
    // A branch with no commit of the draft is of no use, and would refuse the next try.
    if (!committed) await git(repo, ["branch", "-D", file.branch]);
  }
}

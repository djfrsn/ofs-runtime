/**
 * The setup of the delivery tests (docs/delivery.md): a local bare repository as the remote, a
 * clone of it as the machine's checkout, a factory that delivers, and the fake `gh` on the PATH
 * of the commands the runtime runs. No test reaches the network or the real GitHub CLI.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { readConfig, writeConfig } from "../../src/registry/config.js";
import { fakeGh, type FakeGh, type GhReply } from "./fake-gh.js";

const IDENTITY = [
  "-c",
  "user.name=ofs-test",
  "-c",
  "user.email=ofs-test@example.invalid",
  "-c",
  "commit.gpgsign=false",
];

/** Runs git in `dir` with a fixed identity and no hooks. */
export function git(dir: string, ...args: string[]): string {
  return execFileSync("git", [...IDENTITY, ...args], {
    cwd: dir,
    encoding: "utf8",
    stdio: "pipe",
  }).trim();
}

/** Every ref of a repository as `<name> <sha>` lines, sorted: what a push may and may not change. */
export function refsOf(repo: string): string[] {
  const out = git(repo, "for-each-ref", "--format=%(refname) %(objectname)");
  return out === "" ? [] : out.split("\n").toSorted();
}

/** A bare repository that stands in for the remote, with `main` and one commit on it. */
export function makeRemote(dir: string, files: Record<string, string>): string {
  const bare = join(dir, "demo-app.git");
  mkdirSync(bare, { recursive: true });
  git(bare, "init", "--bare", "-q", "-b", "main");
  const seed = join(dir, "seed");
  mkdirSync(seed, { recursive: true });
  git(seed, "init", "-q", "-b", "main");
  for (const [name, text] of Object.entries(files))
    writeFileSync(join(seed, name), text);
  git(seed, "add", ".");
  git(seed, "commit", "-q", "-m", "initial");
  git(seed, "remote", "add", "origin", bare);
  git(seed, "push", "-q", "origin", "main");
  return bare;
}

/**
 * A clone of the remote as this machine's checkout. A clone is what a person has, and it is what
 * sets `refs/remotes/origin/HEAD`, from which the runtime takes the default target branch.
 */
export function cloneCheckout(dir: string, remote: string): string {
  const checkout = join(dir, "demo-app");
  git(dir, "clone", "-q", remote, checkout);
  return checkout;
}

/** A commit on a branch of the remote, as another person's push would leave it. */
export function commitOnRemote(
  dir: string,
  remote: string,
  branch: string,
): string {
  const work = join(dir, `other-${branch.replace(/\W+/g, "-")}`);
  git(dir, "clone", "-q", remote, work);
  git(work, "checkout", "-q", "-b", branch);
  writeFileSync(join(work, "other.txt"), "from somebody else\n");
  git(work, "add", ".");
  git(work, "commit", "-q", "-m", "other work");
  git(work, "push", "-q", "origin", branch);
  return git(work, "rev-parse", "HEAD");
}

/**
 * A factory that delivers, with no role on any worker (so this machine needs no role mapping):
 * implement -> deliver -> verify, and `verify` can send the task back to `deliver` once, which
 * is how a second visit of a delivering stage is tested.
 */
export function writeDeliverFactory(
  dir: string,
  options: {
    name: string;
    draft?: boolean;
    /** The forge the repository declares; the delivery then checks the remote's forge too. */
    forge?: string;
  },
): string {
  const write = (rel: string, text: string) => {
    mkdirSync(dirname(join(dir, rel)), { recursive: true });
    writeFileSync(join(dir, rel), text);
  };
  mkdirSync(dir, { recursive: true });
  write(
    "factory.yaml",
    `schemaVersion: "0.2.0"
name: ${options.name}
codeForges:
  - ${options.forge ?? "github"}
repositories:
  - owner: example
    name: demo-app${options.forge === undefined ? "" : `\n    codeForge: ${options.forge}`}
workerDefaults:
  model: test-model
blueprint:
  worker: foreman
  start:
    to: implement
  stages:
    implement:
      worker: implementer
      prompt: Make the change.
      outputs: A summary of the change.
      to: deliver
    deliver:
      worker: implementer
      prompt: Write the title and the summary of the pull request.
      outputs: The title and the summary.
      x-ofs:
        deliver:
          base: main
          draft: ${options.draft === true ? "true" : "false"}
      to: verify
    verify:
      worker: foreman
      prompt: Say whether the pull request has to be delivered again.
      outputs: '{ "status": "again" or "done" }'
      x-ofs:
        outputSchema:
          type: object
          required: [status]
          properties:
            status: { enum: [again, done] }
      to:
        - stage: deliver
          when: The pull request has to be delivered again.
          x-ofs:
            when: { output: status, equals: again }
        - stage: end
          when: Nothing more to deliver.
          x-ofs:
            when: { output: status, equals: done }
`,
  );
  write(
    "workers/foreman/worker.md",
    "---\nworkerRole: foreman\n---\nYou run the factory.\n",
  );
  write(
    "workers/implementer/worker.md",
    "---\ndescription: Implements changes.\n---\nYou implement changes.\n",
  );
  return dir;
}

/**
 * Maps every role the example factory's workers declare, as docs/review.md does. Written before
 * the factory is registered, which refuses a role this machine does not map.
 */
export function mapRoles(home: string): void {
  const env = { OFS_HOME: home };
  const config = readConfig(env);
  config.roles = {
    foreman: { adapter: "claude-code", model: "sonnet" },
    worker: { adapter: "claude-code", model: "opus" },
    reviewer: { adapter: "claude-code", model: "sonnet" },
  };
  writeConfig(config, env);
}

/**
 * Lets the commands the runtime runs see the fake `gh` and its two settings
 * (`commands.env.pass`, docs/config.md). Called after the factory is registered, which writes
 * the machine config.
 */
export function passFakeGh(home: string, gh: FakeGh): void {
  const env = { OFS_HOME: home };
  const config = readConfig(env);
  config.commands.env.pass = [...config.commands.env.pass, ...gh.passNames];
  writeConfig(config, env);
}

/** The fake `gh` and the machine config entry that lets the runtime's commands find it. */
export function setupGh(
  dir: string,
  home: string,
  replies: readonly GhReply[],
  options: { found?: boolean } = {},
): FakeGh {
  const gh = fakeGh(dir, replies, options);
  passFakeGh(home, gh);
  return gh;
}

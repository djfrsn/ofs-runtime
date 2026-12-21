/**
 * The setup of the delivery tests (docs/delivery.md): a local bare repository as the remote, a
 * clone of it as the machine's checkout, a factory that delivers, and the fake `gh` on the PATH
 * of the commands the runtime runs. No test reaches the network or the real GitHub CLI.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { readConfig, writeConfig } from "../../src/registry/config.js";
import { copyCheckout, copyRemote } from "./repo-template.js";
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
export function makeRemote(
  dir: string,
  files: Record<string, string>,
  name = "demo-app",
): string {
  const bare = join(dir, `${name}.git`);
  return copyRemote(bare, files);
}

/**
 * A clone of the remote as this machine's checkout. A clone is what a person has, and it is what
 * sets `refs/remotes/origin/HEAD`, from which the runtime takes the default target branch.
 */
export function cloneCheckout(
  dir: string,
  remote: string,
  name = "demo-app",
): string {
  const checkout = join(dir, name);
  git(dir, "clone", "-q", remote, checkout);
  return checkout;
}

/** Independent copies of a bare remote and its initial clone, with Git's branch tracking. */
export function makeDeliveryRepos(
  remoteDir: string,
  checkoutDir: string,
  files: Record<string, string>,
  name = "demo-app",
) {
  const remote = makeRemote(remoteDir, files, name);
  const checkout = copyCheckout(join(checkoutDir, name), files, remote);
  return { remote, checkout };
}

/**
 * A clone of the remote as this machine's checkout. A clone is what a person has, and it is what
 * sets `refs/remotes/origin/HEAD`, from which the runtime takes the default target branch.
 */
export function cloneCheckout(
  dir: string,
  remote: string,
  name = "demo-app",
): string {
  const checkout = join(dir, name);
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

/** The `review` stage of a factory that has its change reviewed before it delivers. */
const REVIEW_STAGE = `    review:
      worker: reviewer
      prompt: Pay attention to inputs the tests do not cover.
      x-ofs:
        review: true
      to: deliver
`;

/** A gate on `implement`, so a task waits for a person before anything is delivered. */
const GATE = `      gates:
        ship:
          prompt: Ship the change?
          outputs: approve or reject
          x-ofs:
            answers: [approve, reject]
`;

/**
 * A factory that delivers: implement -> deliver -> verify, and `verify` can send the task back to
 * `deliver` once, which is how a second visit of a delivering stage is tested. Without
 * `reviewStage` no worker declares a role, so the machine needs no role mapping; with it, the
 * reviewer declares one and the test maps the roles (`mapRoles`).
 */
export function writeDeliverFactory(
  dir: string,
  options: {
    name: string;
    draft?: boolean;
    /** The forge the repository declares; the delivery then checks the remote's forge too. */
    forge?: string;
    /** The tracker the factory names (`x-ofs.tracker`). */
    tracker?: { name: string; url: string };
    /** Close the description with the outcome of the factory's own review. */
    deliverReview?: boolean;
    /**
     * Leave `x-ofs.deliver.base` out, so the target branch is the remote's default one — or, for
     * a task on top of another, the parent's branch (docs/delivery.md).
     */
    noBase?: boolean;
    /** Have the change reviewed between `implement` and `deliver`. */
    reviewStage?: boolean;
    /**
     * A gate on `implement`, so a task stops before it delivers: how a task that has not been
     * delivered yet is tested (docs/delivery.md).
     */
    gate?: boolean;
    /** `x-ofs.maxAttempts` of the delivering stage (default: the factory's). */
    maxAttempts?: number;
    /** `x-ofs.deliver.as`: the identity the delivery's `gh` commands act as. */
    as?: string;
    /**
     * `x-ofs.deliver.artifacts`: which documents of the task the delivery publishes on the pull
     * request. Left out, the stage publishes none, which is the default (docs/delivery.md).
     */
    artifacts?:
      | true
      | { evidence?: boolean; review?: boolean; documents?: boolean };
    /**
     * A check of the `implement` stage. How a test says what a command the runtime runs is given:
     * a delivery's token reaches the one `gh` process and nothing else (docs/delivery.md).
     */
    check?: string;
  },
): string {
  const write = (rel: string, text: string) => {
    mkdirSync(dirname(join(dir, rel)), { recursive: true });
    writeFileSync(join(dir, rel), text);
  };
  mkdirSync(dir, { recursive: true });
  const artifacts =
    options.artifacts === undefined
      ? ""
      : options.artifacts === true
        ? "          artifacts: true\n"
        : `          artifacts:\n${Object.entries(options.artifacts)
            .map(([kind, on]) => `            ${kind}: ${on}\n`)
            .join("")}`;
  const tracker =
    options.tracker === undefined
      ? ""
      : `x-ofs:
  tracker:
    name: ${options.tracker.name}
    url: "${options.tracker.url}"
`;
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
${tracker}blueprint:
  worker: foreman
  start:
    to: implement
  stages:
    implement:
      worker: implementer
      prompt: Make the change.
      outputs: A summary of the change.
${
  options.check === undefined
    ? ""
    : `      x-ofs:
        checks:
          - name: env
            run: ${options.check}
`
}${options.gate === true ? GATE : ""}      to: ${options.reviewStage === true ? "review" : "deliver"}
${options.reviewStage === true ? REVIEW_STAGE : ""}    deliver:
      worker: implementer
      prompt: Write the pull request's description.
      outputs: The parts of the description the runtime asks for.
      x-ofs:
${options.maxAttempts === undefined ? "" : `        maxAttempts: ${options.maxAttempts}\n`}        deliver:
${options.noBase === true ? "" : "          base: main\n"}${options.as === undefined ? "" : `          as: ${options.as}\n`}          draft: ${options.draft === true ? "true" : "false"}
          review: ${options.deliverReview === true ? "true" : "false"}
${artifacts}      to: verify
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
  if (options.reviewStage === true)
    write(
      "workers/reviewer/worker.md",
      "---\ndescription: Reviews changes.\nx-role: reviewer\n---\nYou review changes.\n",
    );
  return dir;
}

/**
 * Maps every role the example factory's workers declare, as docs/review.md does. Written before
 * the factory is registered, which refuses a role this machine does not map.
 */
export function mapRoles(home: string, extra: string[] = []): void {
  const env = { OFS_HOME: home };
  const config = readConfig(env);
  config.roles = {
    foreman: { adapter: "claude-code", model: "sonnet" },
    worker: { adapter: "claude-code", model: "opus" },
    reviewer: { adapter: "claude-code", model: "sonnet" },
  };
  // A factory with more roles than the example's (this repository's own has a reporter).
  for (const role of extra)
    config.roles[role] = { adapter: "claude-code", model: "haiku" };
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

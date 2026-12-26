/** The files of the fixture: git repositories and the factory folders, written as a person would. */
import { execFile, execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import { stringify } from "yaml";

const GIT_ENV = {
  GIT_AUTHOR_NAME: "fixture",
  GIT_AUTHOR_EMAIL: "fixture@example.invalid",
  GIT_COMMITTER_NAME: "fixture",
  GIT_COMMITTER_EMAIL: "fixture@example.invalid",
  GIT_AUTHOR_DATE: "2026-03-01T08:00:00Z",
  GIT_COMMITTER_DATE: "2026-03-01T08:00:00Z",
  GIT_CONFIG_NOSYSTEM: "1",
};

const command = (args: string[]) => [
  "-c",
  "commit.gpgsign=false",
  "-c",
  "init.defaultBranch=main",
  ...args,
];

export function git(dir: string, ...args: string[]): string {
  return execFileSync("git", command(args), {
    cwd: dir,
    encoding: "utf8",
    stdio: "pipe",
    env: { ...process.env, ...GIT_ENV },
  }).trim();
}

export function write(root: string, files: Record<string, string>): void {
  for (const [rel, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, rel)), { recursive: true });
    writeFileSync(join(root, rel), text);
  }
}

/** A repository with one commit; it waits for git, so several can be made beside each other. */
export async function makeRepo(
  dir: string,
  remote: string,
  files: Record<string, string>,
): Promise<string> {
  const run = (...args: string[]) =>
    promisify(execFile)("git", command(args), {
      cwd: dir,
      env: { ...process.env, ...GIT_ENV },
    });
  mkdirSync(dir, { recursive: true });
  await run("init", "-q", "-b", "main");
  write(dir, files);
  await run("add", ".");
  await run("commit", "-q", "-m", "initial");
  await run("remote", "add", "origin", remote);
  return dir;
}

export function storefrontFactory(dir: string): string {
  write(dir, {
    "factory.yaml": stringify({
      schemaVersion: "0.2.0",
      name: "storefront",
      description:
        "Changes to the shop front end, approved by a person before they ship.",
      repositories: [{ owner: "example-org", name: "storefront" }],
      workerDefaults: { model: "fixture-model" },
      blueprint: {
        worker: "foreman",
        start: { to: "plan" },
        stages: {
          // Its agent writes two documents and declares them, so every task of this factory
          // carries a design and a mock-up the page shows and the later stages are given.
          plan: {
            worker: "planner",
            prompt:
              "Write a short plan for the request, a design and a mock-up.",
            outputs: "A plan.",
            "x-ofs": {
              documents: [{ path: "design.html" }, { path: "mock.html" }],
            },
            to: "implement",
          },
          implement: {
            worker: "implementer",
            prompt: "Make the change and write change.txt.",
            outputs: "A summary of the change.",
            "x-ofs": {
              maxAttempts: 2,
              checks: [{ name: "change-file", run: "test -f change.txt" }],
              outputSchema: {
                type: "object",
                required: ["summary"],
                properties: { summary: { type: "string" } },
              },
            },
            gates: {
              ship: {
                prompt: "Ship this change to the storefront?",
                outputs: "approve or reject",
                "x-ofs": { answers: ["approve", "reject"] },
              },
            },
            to: [
              {
                stage: "plan",
                when: "A person rejected the change at the ship gate.",
              },
              { stage: "report", when: "A person approved the change." },
            ],
          },
          report: {
            worker: "foreman",
            prompt: "Report what was done in one line.",
            outputs: "A one-line report.",
            to: "end",
          },
        },
      },
    }),
    "workers/foreman/worker.md":
      "---\nworkerRole: foreman\n---\nYou run the storefront factory.\n",
    "workers/planner/worker.md":
      "---\ndescription: Plans changes.\n---\nYou plan changes.\n",
    "workers/implementer/worker.md":
      "---\ndescription: Implements changes.\n---\nYou implement changes.\n",
  });
  return dir;
}

export function docsFactory(dir: string): string {
  write(dir, {
    "factory.yaml": stringify({
      schemaVersion: "0.2.0",
      name: "docs-site",
      description:
        "Documentation changes with a proof plan and an independent review.",
      repositories: [{ owner: "example-org", name: "docs" }],
      workerDefaults: { model: "fixture-model" },
      scorerDefaults: { model: "fixture-judge" },
      "x-ofs": { risk: { default: "medium" } },
      blueprint: {
        worker: "foreman",
        start: { to: "plan" },
        stages: {
          plan: {
            worker: "planner",
            prompt:
              "Write the acceptance criteria and how each will be proven.",
            outputs: "The acceptance criteria and their proofs.",
            "x-ofs": { proofPlan: { gate: "approve-plan" }, maxAttempts: 1 },
            gates: {
              "approve-plan": {
                prompt: "Approve the proof plan?",
                outputs: "approve or revise",
                "x-ofs": { answers: ["approve", "revise"] },
              },
            },
            to: "implement",
          },
          implement: {
            worker: "implementer",
            prompt: "Make the change.",
            outputs: "A summary.",
            "x-ofs": { evidence: "collect", maxAttempts: 1 },
            // A gate after the evidence is collected: its task has an evidence sheet to read.
            gates: {
              publish: {
                prompt: "Publish this documentation change?",
                outputs: "publish or revise",
                "x-ofs": { answers: ["publish", "revise"] },
              },
            },
            to: "review",
          },
          review: {
            worker: "reviewer",
            prompt: "Check that the page reads well.",
            "x-ofs": { review: true },
            to: [
              { stage: "implement", when: "The review requested changes." },
              { stage: "end", when: "The review approved the change." },
            ],
          },
        },
      },
    }),
    "workers/foreman/worker.md":
      "---\nworkerRole: foreman\n---\nYou run the docs factory.\n",
    "workers/planner/worker.md":
      "---\ndescription: Plans changes.\n---\nYou plan changes.\n",
    "workers/implementer/worker.md":
      "---\ndescription: Writes documentation.\nx-role: implementer\n---\nYou write documentation.\n",
    "workers/reviewer/worker.md":
      "---\ndescription: Reviews changes.\nx-role: reviewer\n---\nYou review changes.\n",
    "scorers/docs-quality/scorer.md": [
      "---",
      "name: Docs quality",
      "description: Whether the change is correct and verified.",
      "workers:",
      "  - implementer",
      "labels:",
      "  - value: solid",
      "    score: 1",
      "    description: Correct, in scope, verified.",
      "  - value: weak",
      "    score: 0",
      "    description: Wrong or unverified.",
      "passingScore: 0.75",
      "samplingRate: 100",
      "x-ofs:",
      "  validation:",
      "    minSamples: 1",
      "    minAgreement: 0.5",
      "---",
      "Judge whether the documentation change is correct and verified.",
      "",
    ].join("\n"),
    "scorers/clarity/scorer.md": [
      "---",
      "name: Clarity",
      "description: Whether the page reads clearly.",
      "workers:",
      "  - implementer",
      "labels:",
      "  - value: clear",
      "    score: 1",
      "    description: Reads clearly.",
      "  - value: unclear",
      "    score: 0",
      "    description: Hard to follow.",
      "passingScore: 0.5",
      "samplingRate: 100",
      "---",
      "Judge whether the page reads clearly.",
      "",
    ].join("\n"),
    // Two exercises and three configurations, so a run compares models over the same tasks: one
    // that does both, one that misses the second, and one the provider refuses on the second.
    "benchmarks/smoke/suite.yaml": stringify({
      name: "Smoke",
      description: "Two tiny exercises, three configurations.",
      worker: "implementer",
      configurations: [
        {
          name: "careful",
          workers: [{ worker: "implementer", model: "fixture-careful" }],
        },
        {
          name: "thrifty",
          workers: [{ worker: "implementer", model: "fixture-thrifty" }],
        },
        {
          name: "fast",
          workers: [{ worker: "implementer", model: "fixture-fast" }],
        },
      ],
      tasks: ["hello", "greeting"],
    }),
    "benchmarks/smoke/tasks/hello.yaml": stringify({
      title: "Write a hello page",
      prompt: "Write hello.md with a greeting.",
      successCriteria: "hello.md exists.",
      "x-ofs": { checks: [{ name: "page", run: "test -f hello.md" }] },
    }),
    "benchmarks/smoke/tasks/greeting.yaml": stringify({
      title: "Write a greeting for a new reader",
      prompt: "Write greeting.md with a greeting for a first-time reader.",
      successCriteria: "greeting.md exists and greets the reader.",
      "x-ofs": { checks: [{ name: "page", run: "test -f greeting.md" }] },
    }),
  });
  return dir;
}

export function bulkFactory(dir: string): string {
  write(dir, {
    "factory.yaml": stringify({
      schemaVersion: "0.2.0",
      name: "bulk-imports",
      description: "A factory with many tasks (the large fixture).",
      repositories: [],
      workerDefaults: { model: "fixture-model" },
      blueprint: {
        worker: "foreman",
        start: { to: "import" },
        stages: {
          import: {
            worker: "foreman",
            prompt: "Import one batch.",
            outputs: "A count.",
            to: "end",
          },
        },
      },
    }),
    "workers/foreman/worker.md":
      "---\nworkerRole: foreman\n---\nYou import batches.\n",
  });
  return dir;
}

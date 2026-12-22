/**
 * Small component registries for resolver tests, written into temporary directories.
 * All component text here is original test text.
 */
import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { stringify } from "yaml";
import type { JsonObject } from "../../src/model/types.js";

export class RegistryWriter {
  readonly root: string;

  constructor(root: string) {
    this.root = root;
  }

  write(rel: string, text: string): this {
    const path = join(this.root, ...rel.split("/"));
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text);
    return this;
  }

  /** `blueprints/<dir>/blueprint.yaml` plus prompt files relative to it. */
  blueprint(
    dir: string,
    version: string,
    blueprint: unknown,
    files: Record<string, string> = {},
  ): this {
    this.write(
      `blueprints/${dir}/blueprint.yaml`,
      stringify({ version, blueprint }),
    );
    for (const [rel, text] of Object.entries(files))
      this.write(`blueprints/${dir}/${rel}`, text);
    return this;
  }

  /** `workers/<roster>/<dir>/agent.md`. */
  worker(path: string, frontmatter: JsonObject, body: string): this {
    return this.write(
      `workers/${path}/agent.md`,
      `---\n${stringify(frontmatter)}---\n${body}`,
    );
  }
}

const PLAN_PROMPT = `Write a plan for the request.

<slot name="focus" description="What the plan concentrates on.">
<default>
Concentrate on the files that change.
</default>
</slot>

<choice name="depth" default="shallow" description="How deep the plan goes.">
<when value="shallow" description="One line per step.">
- One line per step.
</when>
<when value="deep" description="Every step with its risks.">
- Every step with its risks.
</when>
</choice>

<slot name="additional_instructions" description="Extra guidance."/>
`;

const BUILD_PROMPT = `Build what the plan says.
<slot name="extra" description="Extra build guidance."/>
`;

const MAKER_BODY = `You build things.

<choice name="style" default="plain" description="Report style.">
<when value="plain" description="Plain.">
Report plainly.
</when>
<when value="fancy" description="Fancy.">
Report with flourish.
</when>
</choice>

<slot name="checklist" description="Checks before reporting.">
<default>
- Run the tests.
</default>
</slot>

<slot name="additional_instructions" description="Extra guidance."/>
`;

/** `warp/loop` 2.0.0 (current line): plan -> build -> check, with gates. */
export function loopV2() {
  return {
    worker: "warp/crew/boss@^1",
    start: { to: "plan" },
    stages: {
      plan: {
        worker: "warp/crew/maker@^1",
        outputs: "plan: the plan",
        prompt: { file: "stages/plan.md" },
        to: "build",
        requires: ["an extra field components may carry"],
      },
      build: {
        worker: "warp/crew/maker@^1",
        prompt: BUILD_PROMPT,
        gates: {
          approve: {
            when: "The change is big.",
            prompt: "Approve the big change?",
            outputs: "yes or no",
          },
        },
        to: "check",
      },
      check: {
        worker: "warp/crew/maker@^1",
        prompt: "Check the build.",
        gates: { qa: { prompt: "Did QA pass?", outputs: "pass or fail" } },
        to: [
          { stage: "build", when: "Checks failed." },
          { stage: "end", when: "Checks passed." },
        ],
      },
    },
  };
}

/** Writes the standard test registry used by the resolver tests. */
export function writeTestRegistry(root: string): RegistryWriter {
  const r = new RegistryWriter(root);
  r.blueprint("loop", "2.0.0", loopV2(), { "stages/plan.md": PLAN_PROMPT });
  r.blueprint("loop@1", "1.3.0", {
    worker: "warp/crew/boss@^1",
    start: { to: "build" },
    stages: {
      build: {
        worker: "warp/crew/maker@^1",
        prompt: BUILD_PROMPT,
        to: "check",
      },
      check: {
        worker: "warp/crew/maker@^1",
        prompt: "Check the build.",
        to: "end",
      },
    },
  });
  // A blueprint that imports `loop` inside one of its own stages (driven by helper, so boss
  // does not contain a scope staffed by itself).
  r.blueprint("outer", "1.0.0", {
    worker: "warp/crew/boss@^1",
    start: { to: "prep" },
    stages: {
      prep: {
        worker: "warp/crew/helper@^1",
        prompt: "Prepare the workspace.",
        to: "inner",
      },
      inner: {
        extends: "warp/loop@^2",
        staffing: { foreman: "warp/crew/helper@^1" },
        params: { build: { extra: "Build from the prepared workspace." } },
        to: "end",
      },
    },
  });
  // A blueprint whose root extends another one, with its own customisation.
  r.blueprint("rooted", "1.0.0", {
    extends: "warp/loop@^1",
    gateOverrides: {
      check: { review: { prompt: "Review it?", outputs: "ok or not" } },
    },
  });
  // A cycle: cyc-a imports cyc-b, which imports cyc-a.
  r.blueprint("cyc-a", "1.0.0", {
    worker: "warp/crew/boss@^1",
    start: { to: "a1" },
    stages: { a1: { extends: "warp/cyc-b@^1", to: "end" } },
  });
  r.blueprint("cyc-b", "1.0.0", {
    worker: "warp/crew/boss@^1",
    start: { to: "b1" },
    stages: { b1: { extends: "warp/cyc-a@^1", to: "end" } },
  });
  // A component with a malformed prompt (an unclosed slot).
  r.blueprint("broken", "1.0.0", {
    worker: "warp/crew/boss@^1",
    start: { to: "x" },
    stages: {
      x: {
        worker: "warp/crew/maker@^1",
        prompt: '<slot name="open">\n<default>\nnever closed\n',
        to: "end",
      },
    },
  });

  r.worker(
    "crew/boss",
    {
      version: "1.0.0",
      description: "Drives the loop.",
      agentType: "FOREMAN",
      model: "boss-model",
    },
    'You drive the loop.\n\n<slot name="additional_instructions" description="Extra."/>\n',
  );
  r.worker(
    "crew/maker",
    {
      version: "1.1.0",
      description: "Builds things.",
      agentType: "CUSTOM",
      harness: {
        type: "claude-code",
        model: "maker-model",
        reasoningLevel: "medium",
        auth: { source: "environment" },
      },
      mcpServers: { tools: { command: "tool-server" } },
      hooks: [{ format: "cursor", path: "/opt/never-inherited" }],
    },
    MAKER_BODY,
  );
  r.worker(
    "crew/maker@0",
    {
      version: "0.9.0",
      description: "Builds things (old line).",
      agentType: "CUSTOM",
      model: "old-maker-model",
    },
    "You build things the old way.\n",
  );
  r.worker(
    "crew/helper",
    {
      version: "1.0.0",
      description: "Helps.",
      agentType: "CUSTOM",
      model: "helper-model",
    },
    "You help.\n",
  );
  return r;
}

/**
 * Runs git with a neutral identity and no global or system configuration, and so without the
 * suite's `maintenance.auto=false` (no-default-home.ts), which it gives itself.
 */
export function git(args: string[], cwd: string): string {
  const result = spawnSync("git", ["-c", "maintenance.auto=false", ...args], {
    cwd,
    encoding: "utf8",
    env: {
      ...process.env,
      GIT_CONFIG_GLOBAL: "/dev/null",
      GIT_CONFIG_NOSYSTEM: "1",
      GIT_AUTHOR_NAME: "Test",
      GIT_AUTHOR_EMAIL: "test@example.invalid",
      GIT_COMMITTER_NAME: "Test",
      GIT_COMMITTER_EMAIL: "test@example.invalid",
    },
  });
  if (result.status !== 0)
    throw new Error(`git ${args.join(" ")} failed: ${result.stderr}`);
  return result.stdout.trim();
}

/** Makes `dir` a git repository with one commit of its current contents on branch `main`. */
export function commitAll(dir: string, message: string, init = false): string {
  if (init) git(["init", "--quiet", "--initial-branch=main", "."], dir);
  git(["add", "-A"], dir);
  git(["-c", "commit.gpgsign=false", "commit", "--quiet", "-m", message], dir);
  return git(["rev-parse", "HEAD"], dir);
}

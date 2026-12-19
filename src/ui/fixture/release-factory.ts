/** The fixture's third factory, registered but never run, and the local component registry it extends from. */
import { stringify } from "yaml";
import { write } from "./files.js";

/** The blueprint of release-train: triage, a nested build scope with its loops, and the release gates. */
const RELEASE_BLUEPRINT = {
  worker: "foreman",
  start: {
    to: [
      {
        stage: "triage",
        when: "The request asks for a change to the platform.",
      },
      {
        stage: "answer",
        when: "The request is a question and needs no change.",
      },
    ],
  },
  stages: {
    triage: {
      worker: "triager",
      prompt:
        "Sort the request into a lane and write down what the build must produce.",
      outputs: "The lane and the acceptance criteria.",
      "x-ofs": { maxVisits: 3 },
      to: [
        { stage: "build", when: "The request is ready to build." },
        {
          stage: "clarify",
          when: "The request is missing something the build needs.",
        },
      ],
    },
    clarify: {
      worker: "foreman",
      prompt: "Ask the requester for the missing detail and record the answer.",
      outputs: "The missing detail, or a note that the request was dropped.",
      gates: {
        detail: {
          prompt:
            "The request is missing a detail. Add it, or drop the request.",
          outputs: "added or drop",
          "x-ofs": { answers: ["added", "drop"] },
        },
      },
      to: [
        { stage: "triage", when: "A person added the missing detail." },
        { stage: "end", when: "A person dropped the request." },
      ],
    },
    // A nested scope: the builder drives it, and one of its stages runs on another worker.
    build: {
      worker: "builder",
      inputs: "The acceptance criteria from triage.",
      outputs: "The build result and what proved it.",
      start: { to: "compile" },
      stages: {
        compile: {
          worker: "builder",
          prompt: "Make the change and build the platform.",
          outputs: "A summary of the change.",
          "x-ofs": {
            checks: [
              {
                name: "build",
                run: "test -f build.ok",
                timeoutSeconds: 300,
              },
            ],
            maxVisits: 4,
          },
          to: "verify",
        },
        verify: {
          worker: "verifier",
          prompt:
            "Run the acceptance checks against the build and say which criteria passed.",
          outputs: "Which criteria passed, and the evidence for each.",
          "x-ofs": {
            session: "fresh",
            checks: [{ name: "acceptance", run: "test -f verified.ok" }],
          },
          gates: {
            waiver: {
              when: "A criterion failed and the release still has to go out today.",
              prompt: "One criterion failed. Waive it, or send the build back?",
              outputs: "waive or rework",
              "x-ofs": { answers: ["waive", "rework"] },
            },
          },
          to: [
            {
              stage: "compile",
              when: "A criterion failed and nobody waived it.",
            },
            {
              stage: "end",
              when: "Every criterion passed, or a person waived the one that failed.",
            },
          ],
        },
      },
      to: "release",
    },
    release: {
      worker: "foreman",
      prompt: "Cut the release and write the notes.",
      outputs: "The release notes.",
      gates: {
        // A gate a command opens, not a person's judgement and not the scope worker's.
        cut: {
          prompt: "Cut the release?",
          outputs: "release or hold",
          "x-ofs": {
            answers: ["release", "hold"],
            openIf: { run: "test -f build.ok" },
          },
        },
      },
      to: [
        { stage: "build", when: "A person held the release." },
        {
          stage: "announce",
          when: "A person cut the release, or the gate never opened.",
        },
      ],
    },
    announce: {
      worker: "foreman",
      prompt: "Announce what shipped, in one paragraph.",
      outputs: "The announcement.",
      to: "end",
    },
    answer: {
      worker: "foreman",
      prompt: "Answer the question directly.",
      outputs: "The answer.",
      to: "end",
    },
  },
};

/**
 * A local component registry beside the factories, so one factory can `extends` a shared worker
 * without a network: `components/workers/<roster>/<name>/agent.md`.
 */
export function componentRegistry(dir: string): string {
  write(dir, {
    "workers/core/triage/agent.md": [
      "---",
      "version: 1.0.0",
      "description: Sorts a request into a lane and says what the build must produce.",
      "agentType: CUSTOM",
      "harness:",
      "  type: claude-code",
      "  model: fixture-model",
      "---",
      "You sort each request into a lane and write down what the build has to produce.",
      "",
      '<slot name="additional_instructions" description="Extra guidance from the factory."/>',
      "",
    ].join("\n"),
  });
  return dir;
}

/**
 * The third factory: a nested build scope, three loops, a gate that a command opens, per-stage
 * visit limits and a worker that extends a shared component. It is registered but never run, so
 * the map view has a blueprint with structure in it while the other two carry the live tasks.
 */
export function releaseFactory(dir: string): string {
  write(dir, {
    "factory.yaml": stringify({
      schemaVersion: "0.2.0",
      name: "release-train",
      description:
        "Triage, a nested build scope with a rework loop, and a release a person cuts.",
      repositories: [{ owner: "example-org", name: "platform" }],
      workerDefaults: { model: "fixture-model" },
      "x-ofs": {
        sources: [{ path: "../../components" }],
        defaults: { maxAttempts: 2, maxVisits: 4 },
        // A factory rule on top of the runtime's policy: the map shows where each rule came from.
        permissions: {
          rules: [
            {
              action: "deny",
              kinds: ["execute"],
              commands: ["\\bnpm\\b[^;&|\\n]*\\bpublish\\b"],
              reason:
                "publishing a package is a person’s decision, not an agent’s",
            },
          ],
        },
      },
      blueprint: RELEASE_BLUEPRINT,
    }),
    "workers/foreman/worker.md":
      "---\nworkerRole: foreman\n---\nYou run the release train.\n",
    "workers/triager/worker.md":
      "---\nextends: warp/core/triage@^1\ndescription: Sorts requests into lanes.\n---\nYou also name the repository each lane touches.\n",
    "workers/builder/worker.md":
      "---\ndescription: Builds the platform.\n---\nYou build the platform and keep the build green.\n",
    "workers/verifier/worker.md":
      "---\ndescription: Checks a build against the acceptance criteria.\nx-role: reviewer\n---\nYou check a build against its acceptance criteria.\n",
  });
  return dir;
}

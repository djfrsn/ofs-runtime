import { join } from "node:path";
import type { EffectiveFactory, TurnRequest } from "../../src/model/types.js";
import {
  reply,
  scriptTable,
  type FakeReply,
  type FakeRule,
  type FakeScript,
} from "../../src/exec/fake-agent.js";
import { makeFactory } from "./helpers.js";

/**
 * The sample blueprint "lamplighter" (original text, written for these tests).
 *
 *   root (foreman)
 *     start --(code change)--> assess          --(question)--> answer --> end
 *     assess   foreman, output schema, conditional gate `risky` (model decides)      --> build
 *     build    nested scope driven by builder
 *       start --> implement
 *       implement  builder inline; output schema, then checks; gate `clarify` (can be asked mid-work) --> review
 *       review     critic, child run, fresh session, maxVisits 3
 *                  --(changes requested)--> implement   --(approved)--> end
 *     build --> ship
 *     ship     foreman; gate `hold` (openIf: a hold.flag file exists),
 *              gate `go_live` (unconditional, answers: ship | rework)
 *              --(go_live answered ship)--> end   --(go_live answered rework)--> assess
 *     answer   foreman --> end
 */
export function sampleFactory(
  home: string,
  name = "lamplighter",
): EffectiveFactory {
  return makeFactory({
    name,
    root: join(home, "checkouts", name),
    workers: { foreman: { role: "foreman" }, builder: {}, critic: {} },
    blueprint: {
      worker: "foreman",
      start: [
        { to: "assess", when: "The request asks for a change to the code." },
        { to: "answer", when: "The request is only a question." },
      ],
      stages: {
        assess: {
          worker: "foreman",
          inputs: "The request as written.",
          outputs: "A short plan and a risk level.",
          prompt:
            "Read the request and write a plan of at most five steps. Rate the risk.",
          x: {
            outputSchema: {
              type: "object",
              required: ["plan", "risk"],
              properties: {
                plan: { type: "string" },
                risk: { enum: ["low", "high"] },
              },
            },
          },
          gates: {
            risky: {
              when: "The plan is rated high risk.",
              prompt:
                "The plan is risky. Confirm it may go ahead, or say what to change.",
              outputs: "Free text: go ahead, or the change to make.",
            },
          },
          to: "build",
        },
        build: {
          worker: "builder",
          outputs: "The change and the review verdict.",
          to: "ship",
          scope: {
            start: "implement",
            stages: {
              implement: {
                worker: "builder",
                inputs: "The plan from assess.",
                outputs: "A summary of the change.",
                prompt:
                  "Make the change described in the plan. Write it to change.txt.",
                x: {
                  maxAttempts: 2,
                  outputSchema: {
                    type: "object",
                    required: ["summary"],
                    properties: { summary: { type: "string", minLength: 1 } },
                  },
                  checks: [
                    { name: "artifact", run: "test -f change.txt" },
                    { name: "content", run: "grep -q ready change.txt" },
                  ],
                },
                gates: {
                  clarify: {
                    when: "The request is ambiguous in a way the implementer cannot resolve alone.",
                    prompt: "The implementer needs a decision before going on.",
                    outputs: "Free text: the decision.",
                  },
                },
                to: "review",
              },
              review: {
                worker: "critic",
                outputs:
                  "A verdict: approved, or changes requested with reasons.",
                prompt: "Review change.txt against the plan.",
                x: { session: "fresh", maxVisits: 3 },
                to: [
                  { to: "implement", when: "The verdict requests changes." },
                  { to: "end", when: "The verdict is approved." },
                ],
              },
            },
          },
        },
        ship: {
          worker: "foreman",
          outputs: "Release notes.",
          prompt: "Write two lines of release notes.",
          gates: {
            hold: {
              prompt:
                "A hold flag is present in the workspace. Decide whether to keep going.",
              outputs: "Free text.",
              x: { openIf: { run: "test -f hold.flag" } },
            },
            go_live: {
              prompt: "Approve the release, or send it back for rework.",
              outputs: "'ship' to release, 'rework' to plan again.",
              x: { answers: ["ship", "rework"] },
            },
          },
          to: [
            { to: "end", when: "Gate go_live was answered 'ship'." },
            { to: "assess", when: "Gate go_live was answered 'rework'." },
          ],
        },
        answer: {
          worker: "foreman",
          outputs: "The answer to the question.",
          prompt: "Answer the question directly.",
          to: "end",
        },
      },
    },
  });
}

/** Default behaviour of every agent on the happy path. Overrides come first and win. */
export function sampleScript(overrides: FakeRule[] = []): FakeScript {
  const base: FakeRule[] = [
    { kind: "edge", start: true, reply: reply.edge(1) },
    {
      kind: "stage",
      stage: "assess",
      reply: reply.done({ plan: "Add the --quiet flag.", risk: "low" }),
    },
    { kind: "gate", gate: "risky", reply: reply.gate(false) },
    {
      kind: "stage",
      stage: "implement",
      reply: reply.done(
        { summary: "Added the flag." },
        { files: { "change.txt": "ready\n" } },
      ),
    },
    { kind: "gate", gate: "clarify", reply: reply.gate(false) },
    {
      kind: "stage",
      stage: "review",
      reply: reply.done({ verdict: "approved" }),
    },
    { kind: "edge", stage: "review", reply: reply.edge(2) },
    {
      kind: "stage",
      stage: "ship",
      reply: reply.done({ notes: "Adds --quiet." }),
    },
    {
      kind: "edge",
      stage: "ship",
      reply: (t: TurnRequest): FakeReply =>
        reply.edge(t.prompt.includes('choice "rework"') ? 2 : 1),
    },
    { kind: "stage", stage: "answer", reply: reply.done({ answer: "Yes." }) },
  ];
  return scriptTable([...overrides, ...base]);
}

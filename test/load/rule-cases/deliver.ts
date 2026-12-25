/**
 * Rule cases of `x-ofs.deliver`, the delivery step of a leaf stage (docs/delivery.md,
 * docs/validation.md): what it cannot be combined with, and that the factory drives one
 * repository.
 */
import type { Fixture } from "../../helpers/fixture.js";
import { F, CODE, DELIVER, STAGES, allRoles, type Case } from "./support.js";

/**
 * The `full` fixture drives two repositories a task works in; a delivery needs exactly one, so
 * the second one is deferred (it stays attached to the factory, which its hooks and automations
 * name, but no worktree of a task holds it).
 */
function oneRepository(f: Fixture): Fixture {
  return f.set(F, ["repositories", 2, "deferred"], true);
}

/** The delivering stage `wrapup` with this value of `x-ofs.deliver.artifacts.documents`. */
function publishing(f: Fixture, documents: unknown): Fixture {
  return oneRepository(f).set(F, [...STAGES, "wrapup", "x-ofs"], {
    deliver: { artifacts: { documents } },
  });
}

export const DELIVER_CASES: Case[] = [
  {
    name: "readOnly: next to a delivery, true or false, and next to a review",
    base: "full",
    mutate: (f) =>
      oneRepository(allRoles(f))
        .set(F, [...CODE, "x-ofs"], { readOnly: true, review: true })
        .set(F, [...STAGES, "wrapup", "x-ofs"], {
          readOnly: false,
          deliver: true,
        }),
    expect: [["x-ofs/read-only-without-effect", F]],
    warningsOnly: true,
  },
  {
    // What the diagnostic says, and what is valid: `when-delivered.test.ts`.
    name: "when: delivered of a delivering stage compared with a value it never has",
    base: "full",
    mutate: (f) =>
      publishing(f, true)
        .set(F, [...STAGES, "triage", "to", 0, "x-ofs"], {
          when: { output: "delivered", of: "wrapup", equals: "all" },
        })
        .set(F, [...STAGES, "triage", "to", 1, "x-ofs"], {
          when: { output: "risk", equals: "high" },
        }),
    expect: [["x-ofs/when-delivered", F]],
  },
  {
    name: "deliver: rework requires an actual delivery check",
    base: "full",
    mutate: (f) =>
      oneRepository(f).set(F, [...STAGES, "wrapup", "x-ofs"], {
        deliver: { rework: "triage" },
      }),
    expect: [["x-ofs/deliver-rework", F]],
  },
  {
    name: "deliver: a read-only sibling cannot repair the failed change",
    base: "full",
    mutate: (f) =>
      oneRepository(f)
        .set(F, [...STAGES, "triage", "x-ofs"], { readOnly: true })
        .set(F, [...STAGES, "wrapup", "x-ofs"], {
          checks: [{ name: "gate", run: "npm test" }],
          deliver: { rework: "triage" },
        }),
    expect: [["x-ofs/deliver-rework", F]],
  },
  {
    name: "deliver: rework cannot jump into another scope",
    base: "full",
    mutate: (f) =>
      oneRepository(f).set(F, [...STAGES, "wrapup", "x-ofs"], {
        checks: [{ name: "gate", run: "npm test" }],
        deliver: { rework: "code" },
      }),
    expect: [["x-ofs/deliver-rework", F]],
  },
  {
    name: "deliver: a sync needs rework, where a conflict goes back to",
    base: "full",
    mutate: (f) =>
      oneRepository(f).set(F, [...STAGES, "wrapup", "x-ofs"], {
        checks: [{ name: "gate", run: "npm test" }],
        deliver: { sync: true },
      }),
    expect: [["x-ofs/deliver-sync", F]],
  },
  {
    name: "deliver: a sync beside rework, with checks, is valid",
    base: "full",
    mutate: (f) =>
      oneRepository(f).set(F, [...STAGES, "wrapup", "x-ofs"], {
        checks: [{ name: "gate", run: "npm test" }],
        deliver: { rework: "triage", sync: true, base: "main" },
      }),
    expect: [],
  },
  {
    name: "deliver: sync off needs nothing",
    base: "full",
    mutate: (f) =>
      oneRepository(f).set(F, [...STAGES, "wrapup", "x-ofs"], {
        deliver: { sync: false },
      }),
    expect: [],
  },
  {
    name: "deliver: sync is true or false",
    base: "full",
    mutate: (f) =>
      oneRepository(f).set(F, [...STAGES, "wrapup", "x-ofs"], {
        deliver: { sync: "yes" },
      }),
    expect: [["schema/type", F]],
  },
  {
    name: "deliver: a delivering leaf stage of a one-repository factory is valid",
    base: "full",
    mutate: (f) =>
      oneRepository(f).set(F, [...STAGES, "wrapup", "x-ofs"], {
        deliver: { base: "main", draft: true },
      }),
    expect: [],
  },
  {
    name: "deliver: true is the same as a mapping with nothing in it",
    base: "full",
    mutate: (f) =>
      oneRepository(f).set(F, [...STAGES, "wrapup", "x-ofs"], {
        deliver: true,
      }),
    expect: [],
  },
  {
    name: "deliver: an unknown key",
    base: "full",
    mutate: (f) =>
      oneRepository(f).set(F, [...STAGES, "wrapup", "x-ofs"], {
        deliver: { base: "main", squash: true },
      }),
    expect: [["schema/unknown-property", F]],
  },
  {
    name: "deliver: the kinds of artifacts it publishes are valid",
    base: "full",
    mutate: (f) =>
      oneRepository(f).set(F, [...STAGES, "wrapup", "x-ofs"], {
        deliver: {
          artifacts: { evidence: true, review: true, documents: false },
        },
      }),
    expect: [],
  },
  {
    name: "deliver: artifacts: true is every kind",
    base: "full",
    mutate: (f) =>
      oneRepository(f).set(F, [...STAGES, "wrapup", "x-ofs"], {
        deliver: { artifacts: true },
      }),
    expect: [],
  },
  {
    name: "deliver: an unknown kind of artifact",
    base: "full",
    mutate: (f) =>
      oneRepository(f).set(F, [...STAGES, "wrapup", "x-ofs"], {
        deliver: { artifacts: { review: true, proofs: true } },
      }),
    expect: [["schema/unknown-property", F]],
  },
  {
    name: "deliver: artifacts that are neither a switch nor a mapping of kinds",
    base: "full",
    mutate: (f) =>
      oneRepository(f).set(F, [...STAGES, "wrapup", "x-ofs"], {
        deliver: { artifacts: "all" },
      }),
    expect: [["schema/type", F]],
  },
  {
    name: "deliver: the documents to publish, by name",
    base: "full",
    mutate: (f) => publishing(f, ["walkthrough.html", "spec.md"]),
    expect: [],
  },
  {
    name: "deliver: an empty list of documents is none",
    base: "full",
    mutate: (f) => publishing(f, []),
    expect: [],
  },
  // The path each of these four is refused at: test/deliver/artifact-documents.test.ts.
  {
    name: "deliver: documents as a number",
    base: "full",
    mutate: (f) => publishing(f, 3),
    expect: [["schema/type", F]],
  },
  {
    name: "deliver: documents as a mapping",
    base: "full",
    mutate: (f) => publishing(f, { a: true }),
    expect: [["schema/type", F]],
  },
  {
    name: "deliver: a document name that is no string",
    base: "full",
    mutate: (f) => publishing(f, ["a", 3]),
    expect: [["schema/type", F]],
  },
  {
    name: "deliver: the same document name twice",
    base: "full",
    mutate: (f) => publishing(f, ["a", "a"]),
    expect: [["schema/unique-items", F]],
  },
  {
    name: "deliver: on a stage that holds nested stages",
    base: "full",
    mutate: (f) =>
      oneRepository(f).set(F, [...DELIVER, "x-ofs"], { deliver: true }),
    expect: [["x-ofs/deliver-on-scope-stage", F]],
  },
  {
    name: "deliver: next to a command",
    base: "full",
    mutate: (f) =>
      oneRepository(f).set(F, [...STAGES, "wrapup", "x-ofs"], {
        deliver: true,
        run: { shell: "sh", command: "report --task" },
      }),
    expect: [["x-ofs/deliver-with-run", F]],
  },
  {
    name: "deliver: next to review",
    base: "full",
    mutate: (f) =>
      allRoles(oneRepository(f)).set(F, [...STAGES, "wrapup", "x-ofs"], {
        deliver: true,
        review: true,
      }),
    expect: [["x-ofs/deliver-with-review", F]],
  },
  {
    name: "deliver: next to an output schema",
    base: "full",
    mutate: (f) => oneRepository(f).set(F, [...CODE, "x-ofs", "deliver"], true),
    expect: [["x-ofs/deliver-with-output-schema", F]],
  },
  {
    // The `full` fixture drives two non-deferred repositories.
    name: "deliver: in a factory that drives several repositories",
    base: "full",
    mutate: (f) => f.set(F, [...STAGES, "wrapup", "x-ofs"], { deliver: true }),
    expect: [["x-ofs/deliver-several-repositories", F]],
  },
  {
    name: "tracker: a name and an https address with one {key} is valid",
    base: "full",
    mutate: (f) =>
      f.set(F, ["x-ofs", "tracker"], {
        name: "Jira",
        url: "https://example.atlassian.net/browse/{key}",
      }),
    expect: [],
  },
  {
    name: "tracker: an address without the key's place",
    base: "full",
    mutate: (f) =>
      f.set(F, ["x-ofs", "tracker"], {
        name: "Jira",
        url: "https://example.atlassian.net/browse/",
      }),
    expect: [["x-ofs/invalid-tracker", F]],
  },
  {
    name: "tracker: an address that is not https",
    base: "full",
    mutate: (f) =>
      f.set(F, ["x-ofs", "tracker"], {
        name: "Jira",
        url: "http://example.atlassian.net/browse/{key}",
      }),
    expect: [["x-ofs/invalid-tracker", F]],
  },
  {
    name: "taskTag: letters, digits and hyphens are valid",
    base: "full",
    mutate: (f) => f.set(F, ["x-ofs", "taskTag"], "Acme-task-2"),
    expect: [],
  },
  {
    // The other values it refuses, and what it says: test/load/task-tag.test.ts.
    name: "taskTag: a space is refused",
    base: "full",
    mutate: (f) => f.set(F, ["x-ofs", "taskTag"], "acme task"),
    expect: [["x-ofs/invalid-task-tag", F]],
  },
];

/**
 * Rule cases: This runtime's `x-ofs` extension, `x-improve` and the review policy. Command
 * stages and edges decided by output have their own file (`commands.ts`).
 */
import {
  F,
  IMPL,
  REVIEWER,
  QUALITY,
  CODE,
  CHECK,
  DELIVER,
  STAGES,
  allRoles,
  type Case,
} from "./support.js";

export const XOFS_CASES: Case[] = [
  // ----- x-ofs ---------------------------------------------------------------
  {
    name: "x-ofs: unknown stage key",
    base: "full",
    mutate: (f) => f.set(F, [...CODE, "x-ofs", "retries"], 2),
    expect: [["schema/unknown-property", F]],
  },
  {
    name: "x-ofs: bad session value",
    base: "full",
    mutate: (f) => f.set(F, [...CODE, "x-ofs", "session"], "sometimes"),
    expect: [["schema/enum", F]],
  },
  {
    name: "x-ofs: maxVisits below 1",
    base: "full",
    mutate: (f) => f.set(F, [...CODE, "x-ofs", "maxVisits"], 0),
    expect: [["schema/minimum", F]],
  },
  {
    name: "x-ofs: check without run",
    base: "full",
    mutate: (f) => f.del(F, [...CODE, "x-ofs", "checks", 0, "run"]),
    expect: [["schema/required", F]],
  },
  {
    name: "x-ofs: empty gate answers",
    base: "full",
    mutate: (f) =>
      f.set(F, [...CHECK, "gates", "signoff", "x-ofs", "answers"], []),
    expect: [["schema/min-items", F]],
  },
  {
    // `person` is the only answerer a gate may name (docs/execution.md, 332).
    name: "x-ofs: gate answeredBy other than person",
    base: "full",
    mutate: (f) =>
      f.set(F, [...CHECK, "gates", "signoff", "x-ofs", "answeredBy"], "anyone"),
    expect: [["schema/enum", F]],
  },
  {
    name: "x-ofs: gate answeredBy that is not a string",
    base: "full",
    mutate: (f) =>
      f.set(F, [...CHECK, "gates", "signoff", "x-ofs", "answeredBy"], true),
    expect: [["schema/enum", F]],
  },
  {
    name: "x-ofs: stage keys at factory level",
    base: "full",
    mutate: (f) => f.set(F, ["x-ofs", "session"], "fresh"),
    expect: [["schema/unknown-property", F]],
  },
  {
    name: "x-ofs: source without git or path",
    base: "full",
    mutate: (f) => f.set(F, ["x-ofs", "sources", 1], { ref: "main" }),
    expect: [["schema/one-of", F]],
  },
  {
    name: "x-ofs: absolute source path",
    base: "full",
    mutate: (f) =>
      f.set(F, ["x-ofs", "sources", 1], { path: "/srv/components" }),
    expect: [["schema/pattern", F]],
  },
  {
    name: "x-ofs: permissions not an object",
    base: "full",
    mutate: (f) => f.set(F, ["x-ofs", "permissions"], ["read"]),
    expect: [["schema/type", F]],
  },
  {
    name: "x-ofs: permissions with an unknown key",
    base: "full",
    mutate: (f) => f.set(F, ["x-ofs", "permissions", "allow"], ["read"]),
    expect: [["schema/unknown-property", F]],
  },
  {
    name: "x-ofs: permission rule without action",
    base: "full",
    mutate: (f) => f.del(F, ["x-ofs", "permissions", "rules", 0, "action"]),
    expect: [["schema/required", F]],
  },
  {
    name: "x-ofs: permission rule with a bad location",
    base: "full",
    mutate: (f) =>
      f.set(F, ["x-ofs", "permissions", "rules", 0, "location"], "nearby"),
    expect: [["schema/enum", F]],
  },
  {
    name: "x-ofs: unknown MCP transport",
    base: "full",
    mutate: (f) =>
      f.set(F, ["mcpServers", "docs", "x-ofs", "transport"], "websocket"),
    expect: [["schema/enum", F]],
  },
  {
    name: "x-ofs: unknown key on a worker MCP server",
    base: "full",
    mutate: (f) =>
      f.set(IMPL, ["mcpServers"], {
        tracker: { command: "tracker-mcp", "x-ofs": { retries: 2 } },
      }),
    expect: [["schema/unknown-property", IMPL]],
  },
  {
    name: "x-ofs: duplicate check names",
    base: "full",
    mutate: (f) =>
      f.set(F, [...CODE, "x-ofs", "checks", 1], {
        name: "unit",
        run: "npm run lint",
      }),
    expect: [["x-ofs/duplicate-check-name", F]],
  },
  {
    // Only a leaf stage runs checks; `deliver` holds nested stages (docs/validation.md).
    name: "x-ofs: checks on a stage that holds nested stages",
    base: "full",
    mutate: (f) =>
      f.set(
        F,
        [...DELIVER, "x-ofs", "checks"],
        [{ name: "unit", run: "npm test" }],
      ),
    expect: [["x-ofs/checks-on-scope-stage", F]],
  },
  {
    name: "x-ofs: outputSchema is not a JSON Schema",
    base: "full",
    mutate: (f) => f.set(F, [...CODE, "x-ofs", "outputSchema"], { type: 12 }),
    expect: [["x-ofs/invalid-output-schema", F]],
  },
  {
    name: "x-ofs: outputSchema has an unresolved reference",
    base: "full",
    mutate: (f) =>
      f.set(F, [...CODE, "x-ofs", "outputSchema"], { $ref: "#/$defs/missing" }),
    expect: [["x-ofs/invalid-output-schema", F]],
  },
  {
    name: "x-ofs: separate output schemas can use the same identifier",
    base: "full",
    mutate: (f) => {
      const $id = "urn:ofs:rule-output";
      f.set(F, [...CODE, "x-ofs", "outputSchema"], { $id, type: "object" });
      f.set(F, [...CHECK, "x-ofs", "outputSchema"], { $id, type: "string" });
    },
    expect: [],
  },
  {
    name: "x-ofs: turn limits on a stage and as a factory default are valid",
    base: "full",
    mutate: (f) => {
      f.set(F, ["x-ofs", "defaults", "turn"], { stallSeconds: 600 });
      f.set(F, [...CODE, "x-ofs", "turn"], {
        stallSeconds: 3600,
        maxSeconds: 7200,
      });
    },
    expect: [],
  },
  {
    name: "x-ofs: unknown key under turn",
    base: "full",
    mutate: (f) =>
      f.set(F, [...CODE, "x-ofs", "turn"], {
        stallSeconds: 1800,
        timeoutSeconds: 1800,
      }),
    expect: [["x-ofs/unknown-turn-key", F]],
  },
  {
    name: "x-ofs: a turn limit that is not a whole number of seconds",
    base: "full",
    mutate: (f) => f.set(F, [...CODE, "x-ofs", "turn"], { stallSeconds: 90.5 }),
    expect: [["x-ofs/invalid-turn-seconds", F]],
  },
  {
    name: "x-ofs: turn.stallSeconds under a minute",
    base: "full",
    mutate: (f) =>
      f.set(F, ["x-ofs", "defaults", "turn"], { stallSeconds: 30 }),
    expect: [["x-ofs/turn-stall-too-short", F]],
  },
  {
    name: "x-ofs: turn.maxSeconds under a minute",
    base: "full",
    mutate: (f) => f.set(F, [...CODE, "x-ofs", "turn"], { maxSeconds: 59 }),
    expect: [["x-ofs/turn-max-too-short", F]],
  },
  {
    name: "x-ofs: a turn limit written with no value at all",
    base: "full",
    mutate: (f) => f.set(F, [...CODE, "x-ofs", "turn"], { stallSeconds: null }),
    expect: [["x-ofs/invalid-turn-seconds", F]],
  },
  {
    name: "x-ofs: turn.maxSeconds below the factory's stall limit",
    base: "full",
    mutate: (f) => {
      f.set(F, ["x-ofs", "defaults", "turn"], { stallSeconds: 600 });
      f.set(F, [...CODE, "x-ofs", "turn"], { maxSeconds: 300 });
    },
    expect: [["x-ofs/turn-max-below-stall", F]],
  },
  {
    // The maximum in effect is the factory's; the stage raises only its own stall limit over it.
    name: "x-ofs: a stage's stallSeconds above the factory's maxSeconds",
    base: "full",
    mutate: (f) => {
      f.set(F, ["x-ofs", "defaults", "turn"], {
        stallSeconds: 600,
        maxSeconds: 900,
      });
      f.set(F, [...CODE, "x-ofs", "turn"], { stallSeconds: 1200 });
    },
    expect: [["x-ofs/turn-max-below-stall", F]],
  },
  {
    name: "gate with both when and x-ofs.openIf",
    base: "full",
    mutate: (f) => f.set(F, [...CHECK, "gates", "auto", "when"], "Sometimes."),
    expect: [["gate/openif-with-when", F]],
  },
  {
    name: "proof: plan gate not declared on the stage",
    base: "full",
    mutate: (f) => f.set(F, [...CHECK, "x-ofs", "proofPlan"], { gate: "nope" }),
    expect: [["proof/invalid-plan-gate", F]],
  },
  {
    name: "proof: plan gate opens by a command",
    base: "full",
    mutate: (f) => f.set(F, [...CHECK, "x-ofs", "proofPlan"], { gate: "auto" }),
    expect: [["proof/invalid-plan-gate", F]],
  },
  {
    name: "proof: plan gate approve is not an answer",
    base: "full",
    mutate: (f) =>
      f.set(F, [...CHECK, "x-ofs", "proofPlan"], {
        gate: "signoff",
        approve: ["maybe"],
      }),
    expect: [["proof/invalid-plan-gate", F]],
  },
  {
    name: "proof: evidence without a plan stage",
    base: "full",
    mutate: (f) => f.set(F, [...CODE, "x-ofs", "evidence"], "collect"),
    expect: [["proof/invalid-evidence-stage", F]],
  },
  {
    name: "proof: x-ofs.evidence has an unknown value",
    base: "full",
    mutate: (f) => f.set(F, [...CODE, "x-ofs", "evidence"], "later"),
    expect: [["schema/enum", F]],
  },

  // ----- x-ofs improve (docs/improve.md) -------------------------------------------
  {
    name: "improve: settings and an opted-in scorer are valid",
    base: "full",
    mutate: (f) =>
      f
        .set(F, ["x-ofs", "improve"], {
          minSignals: 4,
          minTasks: 3,
        })
        .set(QUALITY, ["x-improve"], true),
    expect: [],
  },
  {
    name: "improve: x-improve is not a boolean",
    base: "full",
    mutate: (f) => f.set(QUALITY, ["x-improve"], "yes"),
    expect: [["x-ofs/invalid-x-improve", QUALITY]],
  },
  {
    name: "improve: a setting of the session there was",
    base: "full",
    mutate: (f) =>
      f.set(F, ["x-ofs", "improve"], { worker: "ghost", maxTurns: 2 }),
    expect: [
      ["x-ofs/unused-improve-setting", F],
      ["x-ofs/unused-improve-setting", F],
    ],
  },
  {
    name: "improve: an unknown settings key",
    base: "full",
    mutate: (f) => f.set(F, ["x-ofs", "improve"], { schedule: "daily" }),
    expect: [["schema/unknown-property", F]],
  },
  {
    name: "improve: zero turns",
    base: "full",
    mutate: (f) => f.set(F, ["x-ofs", "improve"], { maxTurns: 0 }),
    expect: [
      ["schema/minimum", F],
      ["x-ofs/unused-improve-setting", F],
    ],
  },
  // Warp's own key stays refused: the open spec has no field for it (docs/improve.md says how the two map).
  {
    name: "improve: Warp's selfImprovement key on a scorer",
    base: "full",
    mutate: (f) => f.set(QUALITY, ["selfImprovement"], true),
    expect: [["schema/unknown-property", QUALITY]],
  },

  // ----- x-ofs review policy (docs/review.md) ----------------------------------
  {
    name: "review: a role on every worker and a review stage are valid",
    base: "full",
    mutate: (f) =>
      allRoles(f)
        .set(F, [...CHECK, "x-ofs", "review"], true)
        .set(F, ["x-ofs", "risk"], {
          default: "medium",
          rules: [{ tier: "high", paths: ["migrations/**"] }],
        }),
    expect: [],
  },
  {
    name: "review: roles on some workers but not on all",
    base: "full",
    mutate: (f) =>
      f.set(IMPL, ["x-role"], "worker").set(REVIEWER, ["x-role"], "reviewer"),
    expect: [["roles/partial", F]],
    warningsOnly: true,
  },
  {
    name: "review: x-role is not a role name",
    base: "full",
    mutate: (f) => allRoles(f).set(REVIEWER, ["x-role"], "code reviewer"),
    expect: [["x-ofs/invalid-role", REVIEWER]],
  },
  {
    name: "review: x-role and x-ofs.role disagree",
    base: "full",
    mutate: (f) => allRoles(f).set(REVIEWER, ["x-ofs"], { role: "worker" }),
    expect: [["x-ofs/invalid-role", REVIEWER]],
  },
  {
    name: "review: unknown key in a worker x-ofs",
    base: "full",
    mutate: (f) => f.set(REVIEWER, ["x-ofs"], { rol: "reviewer" }),
    expect: [["schema/unknown-property", REVIEWER]],
  },
  {
    name: "review: review stage staffed by a worker without a role",
    base: "full",
    mutate: (f) => f.set(F, [...CHECK, "x-ofs", "review"], true),
    expect: [["x-ofs/review-without-role", F]],
  },
  {
    name: "review: review stage with an outputSchema",
    base: "full",
    mutate: (f) => allRoles(f).set(F, [...CODE, "x-ofs", "review"], true),
    expect: [["x-ofs/invalid-review", F]],
  },
  {
    name: "review: review author is not a worker",
    base: "full",
    mutate: (f) =>
      allRoles(f).set(F, [...CHECK, "x-ofs", "review"], { author: "ghost" }),
    expect: [["x-ofs/invalid-review", F]],
  },
  {
    name: "review: risk rule without a condition",
    base: "full",
    mutate: (f) => f.set(F, ["x-ofs", "risk"], { rules: [{ tier: "high" }] }),
    expect: [["schema/any-of", F]],
  },
  {
    name: "review: risk rule with an unknown tier",
    base: "full",
    mutate: (f) => f.set(F, ["x-ofs", "risk"], { default: "critical" }),
    expect: [["schema/enum", F]],
  },

  // ----- x-ofs.documents: files a stage attaches to its task ------------------
  {
    name: "documents: a leaf stage attaching two files is valid",
    base: "full",
    mutate: (f) =>
      f.set(
        F,
        [...CODE, "x-ofs", "documents"],
        [{ path: "design.html" }, { path: "docs/notes.md", name: "notes.md" }],
      ),
    expect: [],
  },
  {
    name: "documents: on a stage that holds nested stages",
    base: "full",
    mutate: (f) =>
      f.set(F, [...DELIVER, "x-ofs"], { documents: [{ path: "design.html" }] }),
    expect: [["x-ofs/documents-on-scope-stage", F]],
  },
  {
    name: "documents: next to a command stage is valid",
    base: "full",
    mutate: (f) =>
      f.set(F, [...STAGES, "wrapup", "x-ofs"], {
        run: { shell: "sh", command: "report --task" },
        documents: [{ path: "design.html" }],
      }),
    expect: [],
  },
  {
    name: "documents: an absolute path",
    base: "full",
    mutate: (f) =>
      f.set(F, [...CODE, "x-ofs", "documents"], [{ path: "/etc/passwd" }]),
    expect: [["schema/pattern", F]],
  },
  {
    name: "documents: a path that leaves the stage's folder",
    base: "full",
    mutate: (f) =>
      f.set(F, [...CODE, "x-ofs", "documents"], [{ path: "../design.html" }]),
    expect: [["schema/pattern", F]],
  },
  {
    name: "documents: an entry without a path",
    base: "full",
    mutate: (f) =>
      f.set(F, [...CODE, "x-ofs", "documents"], [{ name: "design.html" }]),
    expect: [["schema/required", F]],
  },

  // ----- x-ofs.readOnly ------------------------------------------------------
  {
    name: "readOnly: a leaf stage whose turn may not change files is valid",
    base: "full",
    mutate: (f) => f.set(F, [...CODE, "x-ofs", "readOnly"], true),
    expect: [],
  },
  {
    name: "readOnly: on a stage that holds nested stages",
    base: "full",
    mutate: (f) => f.set(F, [...DELIVER, "x-ofs"], { readOnly: true }),
    expect: [["x-ofs/read-only-on-scope-stage", F]],
  },
  {
    name: "readOnly: next to a command stage",
    base: "full",
    mutate: (f) =>
      f.set(F, [...STAGES, "wrapup", "x-ofs"], {
        readOnly: true,
        run: { shell: "sh", command: "report --task" },
      }),
    expect: [["x-ofs/read-only-with-run", F]],
  },
  {
    name: "decisions: on a stage that holds nested stages",
    base: "full",
    mutate: (f) => f.set(F, [...DELIVER, "x-ofs"], { decisions: true }),
    expect: [["x-ofs/decisions-misplaced", F]],
  },
  {
    name: "decisions: next to a command stage",
    base: "full",
    mutate: (f) =>
      f.set(F, [...STAGES, "wrapup", "x-ofs"], {
        decisions: true,
        run: { shell: "sh", command: "report --task" },
      }),
    expect: [["x-ofs/decisions-misplaced", F]],
  },
  {
    name: "readOnly: not a boolean",
    base: "full",
    mutate: (f) => f.set(F, [...CODE, "x-ofs", "readOnly"], "yes"),
    expect: [["schema/type", F]],
  },
];

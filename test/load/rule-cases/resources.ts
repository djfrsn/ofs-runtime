/** Rule cases: Automations, webhooks, scorers and benchmarks (§5.4–§5.8). */
import {
  NIGHTLY,
  INTAKE,
  ALERTS,
  QUALITY,
  DEPTH,
  CORE,
  STAGE_BENCH,
  type Case,
} from "./support.js";

export const RESOURCE_CASES: Case[] = [
  // ----- §5.4 automations --------------------------------------------------------
  {
    name: "automation worker missing",
    base: "full",
    mutate: (f) => f.set(NIGHTLY, ["worker"], "ghost"),
    expect: [["automations/unknown-worker", NIGHTLY]],
  },
  {
    name: "automation stage without a blueprint",
    base: "minimal",
    mutate: (f) =>
      f.write(
        "automations/a/automation.md",
        "---\nstage: triage\ntriggers:\n  - provider: github\n    event: push\n---\nGo.\n",
      ),
    expect: [
      ["automations/stage-without-blueprint", "automations/a/automation.md"],
    ],
  },
  {
    name: "automation stage missing",
    base: "full",
    mutate: (f) => f.set(INTAKE, ["stage"], "ghost"),
    expect: [["automations/unknown-stage", INTAKE]],
  },
  {
    name: "automation targets a nested stage",
    base: "full",
    mutate: (f) => f.set(INTAKE, ["stage"], "code"),
    expect: [],
  },
  {
    name: "two unnamed schedules",
    base: "full",
    mutate: (f) =>
      f.set(NIGHTLY, ["triggers", 3], {
        provider: "schedule",
        event: "cron_fired",
        schedule: { name: null, cron: "@daily" },
      }),
    expect: [["automations/multiple-unnamed-schedules", NIGHTLY]],
  },
  {
    name: "two schedules with one name",
    base: "full",
    mutate: (f) =>
      f.set(NIGHTLY, ["triggers", 3], {
        provider: "schedule",
        event: "cron_fired",
        schedule: { name: "weekly", cron: "@daily" },
      }),
    expect: [["automations/duplicate-schedule-name", NIGHTLY]],
  },
  {
    name: "a poll trigger on schedules this runtime can read",
    base: "full",
    mutate: (f) =>
      f
        .set(NIGHTLY, ["x-ofs"], { poll: { run: "./list.sh", maxItems: 5 } })
        .set(
          NIGHTLY,
          ["triggers", 0, "schedule", "cron"],
          "*/15 9-17 * 1,6 1-5",
        ),
    expect: [],
  },
  {
    name: "a poll trigger whose cron this runtime cannot read",
    base: "full",
    mutate: (f) =>
      f
        .set(NIGHTLY, ["x-ofs"], { poll: { run: "./list.sh" } })
        .set(NIGHTLY, ["triggers", 1, "schedule", "cron"], "@every 1h"),
    expect: [["automations/poll-cron-unreadable", NIGHTLY]],
  },
  {
    name: "a poll trigger whose cron has a minute out of range",
    base: "full",
    mutate: (f) =>
      f
        .set(NIGHTLY, ["x-ofs"], { poll: { run: "./list.sh" } })
        .set(NIGHTLY, ["triggers", 0, "schedule", "cron"], "61 * * * *"),
    expect: [["automations/poll-cron-unreadable", NIGHTLY]],
  },
  {
    name: "a poll trigger without a command",
    base: "full",
    mutate: (f) => f.set(NIGHTLY, ["x-ofs"], { poll: { maxItems: 3 } }),
    expect: [["automations/poll-without-command", NIGHTLY]],
  },
  {
    name: "a poll trigger whose claim is not a command",
    base: "full",
    mutate: (f) =>
      f.set(NIGHTLY, ["x-ofs"], { poll: { run: "./list.sh", claim: " " } }),
    expect: [["automations/poll-claim-not-command", NIGHTLY]],
  },
  {
    name: "a poll trigger whose claim has a lease that is not a number of seconds",
    base: "full",
    mutate: (f) =>
      f.set(NIGHTLY, ["x-ofs"], {
        poll: {
          run: "./list.sh",
          claim: { run: "./claim.sh", leaseSeconds: 1.5 },
        },
      }),
    expect: [
      ["automations/poll-claim-not-command", NIGHTLY],
      ["schema/minimum", NIGHTLY],
      ["schema/type", NIGHTLY],
    ],
  },
  {
    name: "a poll trigger without a schedule trigger",
    base: "full",
    mutate: (f) => f.set(INTAKE, ["x-ofs"], { poll: { run: "./list.sh" } }),
    expect: [["automations/poll-without-schedule", INTAKE]],
  },
  {
    name: "a poll trigger whose cron does not fit the spec's pattern still gets its own code",
    base: "full",
    mutate: (f) =>
      f
        .set(NIGHTLY, ["x-ofs"], { poll: { run: "./list.sh" } })
        .set(NIGHTLY, ["triggers", 0, "schedule", "cron"], "* * * *"),
    expect: [
      ["schema/pattern", NIGHTLY],
      ["automations/poll-cron-unreadable", NIGHTLY],
    ],
  },
  {
    name: "a poll trigger with a setting it does not have",
    base: "full",
    mutate: (f) =>
      f.set(NIGHTLY, ["x-ofs"], { poll: { run: "./list.sh", every: 5 } }),
    expect: [["schema/unknown-property", NIGHTLY]],
  },
  {
    name: "a poll trigger whose tasks go first",
    base: "full",
    mutate: (f) =>
      f.set(NIGHTLY, ["x-ofs"], { poll: { run: "./list.sh", urgent: true } }),
    expect: [],
  },
  {
    name: "a poll trigger whose `urgent` is not a boolean",
    base: "full",
    mutate: (f) =>
      f.set(NIGHTLY, ["x-ofs"], { poll: { run: "./list.sh", urgent: "yes" } }),
    expect: [["schema/type", NIGHTLY]],
  },
  {
    name: "a loop that watches a problem at a stage",
    base: "full",
    mutate: (f) =>
      f.set(NIGHTLY, ["x-ofs"], {
        loop: "self-improvement",
        poll: {
          watch: {
            problems: "check-failed",
            at: "code",
            min: 3,
            tasks: 2,
            days: 14,
          },
          maxOpen: 1,
        },
      }),
    expect: [],
  },
  {
    name: "a loop that watches the tasks a scorer failed",
    base: "full",
    mutate: (f) =>
      f.set(NIGHTLY, ["x-ofs"], {
        loop: "qa",
        poll: { watch: { grades: "code-quality" } },
      }),
    expect: [],
  },
  {
    name: "a loop with a name there is not",
    base: "full",
    mutate: (f) => f.set(NIGHTLY, ["x-ofs"], { loop: "self-healing" }),
    expect: [["automations/unknown-loop", NIGHTLY]],
  },
  {
    name: "a poll trigger with both a command and a watch",
    base: "full",
    mutate: (f) =>
      f.set(NIGHTLY, ["x-ofs"], {
        poll: { run: "./list.sh", watch: { problems: "check-failed" } },
      }),
    expect: [["automations/poll-run-and-watch", NIGHTLY]],
  },
  {
    name: "a watch with a claim",
    base: "full",
    mutate: (f) =>
      f.set(NIGHTLY, ["x-ofs"], {
        poll: { claim: "./claim.sh", watch: { problems: "check-failed" } },
      }),
    expect: [["automations/watch-with-claim", NIGHTLY]],
  },
  {
    name: "a watch of both a problem and a scorer",
    base: "full",
    mutate: (f) =>
      f.set(NIGHTLY, ["x-ofs"], {
        poll: { watch: { problems: "check-failed", grades: "code-quality" } },
      }),
    expect: [["automations/watch-not-one", NIGHTLY]],
  },
  {
    name: "a watch of nothing",
    base: "full",
    mutate: (f) => f.set(NIGHTLY, ["x-ofs"], { poll: { watch: { min: 3 } } }),
    expect: [["automations/watch-not-one", NIGHTLY]],
  },
  {
    name: "a watch of a problem there is not",
    base: "full",
    mutate: (f) =>
      f.set(NIGHTLY, ["x-ofs"], { poll: { watch: { problems: "slow" } } }),
    expect: [["automations/watch-unknown-problem", NIGHTLY]],
  },
  {
    name: "a watch at a stage there is not",
    base: "full",
    mutate: (f) =>
      f.set(NIGHTLY, ["x-ofs"], {
        poll: { watch: { problems: "check-failed", at: "ghost" } },
      }),
    expect: [["automations/watch-unknown-stage", NIGHTLY]],
  },
  {
    name: "a watch of a scorer there is not",
    base: "full",
    mutate: (f) =>
      f.set(NIGHTLY, ["x-ofs"], { poll: { watch: { grades: "ghost" } } }),
    expect: [["automations/watch-unknown-scorer", NIGHTLY]],
  },
  {
    name: "a watch whose number is not a whole one",
    base: "full",
    mutate: (f) =>
      f.set(NIGHTLY, ["x-ofs"], {
        poll: { watch: { problems: "check-failed", min: 0 }, maxOpen: 0 },
      }),
    expect: [
      ["schema/minimum", NIGHTLY],
      ["schema/minimum", NIGHTLY],
    ],
  },
  {
    name: "a loop without a poll: its one key is read, so nothing is warned of",
    base: "full",
    mutate: (f) => f.set(NIGHTLY, ["x-ofs"], { loop: "self-improvement" }),
    expect: [],
  },
  {
    name: "an automation whose poll is misspelled is warned of and still valid",
    base: "full",
    mutate: (f) => f.set(NIGHTLY, ["x-ofs"], { pol: { run: "./list.sh" } }),
    expect: [["automations/unknown-setting", NIGHTLY]],
    warningsOnly: true,
  },
  {
    name: "a poll trigger with an unknown key beside it",
    base: "full",
    mutate: (f) =>
      f.set(NIGHTLY, ["x-ofs"], { poll: { run: "./list.sh" }, owner: "team" }),
    expect: [["automations/unknown-setting", NIGHTLY]],
    warningsOnly: true,
  },
  {
    name: "an automation without x-ofs.poll is warned of a cron no schedule fires by",
    base: "full",
    mutate: (f) =>
      f.set(NIGHTLY, ["triggers", 1, "schedule", "cron"], "@every 1h"),
    expect: [["automations/schedule-cron-unreadable", NIGHTLY]],
  },

  // ----- §5.6 webhooks -----------------------------------------------------------
  {
    name: "delivery id header not a header name",
    base: "full",
    mutate: (f) => f.set(ALERTS, ["deliveryIdHeader"], "X Delivery"),
    expect: [["webhooks/invalid-header-name", ALERTS]],
  },
  {
    name: "delivery id header is Authorization",
    base: "full",
    mutate: (f) => f.set(ALERTS, ["deliveryIdHeader"], "Authorization"),
    expect: [["webhooks/credential-header", ALERTS]],
  },
  {
    name: "delivery id header carries an API key",
    base: "full",
    mutate: (f) => f.set(ALERTS, ["deliveryIdHeader"], "X-Api-Key"),
    expect: [["webhooks/credential-header", ALERTS]],
  },
  {
    name: "delivery id header that looks like a token (warning only)",
    base: "full",
    mutate: (f) => f.set(ALERTS, ["deliveryIdHeader"], "X-Idempotency-Token"),
    expect: [["webhooks/credential-header", ALERTS]],
    warningsOnly: true,
  },

  // ----- §5.7 scorers ------------------------------------------------------------
  {
    name: "scorer rubric empty",
    base: "full",
    mutate: (f) => f.body(QUALITY, "  \n\n"),
    expect: [["scorers/empty-rubric", QUALITY]],
  },
  {
    name: "scorer names not unique",
    base: "full",
    mutate: (f) => f.set(DEPTH, ["name"], "Code quality"),
    expect: [["scorers/duplicate-name", DEPTH]],
  },
  {
    name: "scorer label values not unique",
    base: "full",
    mutate: (f) => f.set(QUALITY, ["labels", 1, "value"], "good"),
    expect: [["scorers/duplicate-label", QUALITY]],
  },
  {
    name: "no passing label",
    base: "full",
    mutate: (f) => f.set(QUALITY, ["labels", 0, "score"], 0.4),
    expect: [["scorers/no-passing-label", QUALITY]],
  },
  {
    name: "no failing label",
    base: "full",
    mutate: (f) => f.set(QUALITY, ["labels", 1, "score"], 0.5),
    expect: [["scorers/no-failing-label", QUALITY]],
  },
  {
    name: "scorer worker missing",
    base: "full",
    mutate: (f) => f.set(QUALITY, ["workers"], ["implementer", "ghost"]),
    expect: [["scorers/unknown-worker", QUALITY]],
  },
  {
    name: "scorer stages without a blueprint",
    base: "minimal",
    mutate: (f) =>
      f.write(
        "scorers/s/scorer.md",
        "---\nname: S\nstages: [x]\nlabels:\n  - {value: a, score: 1}\n  - {value: b, score: 0}\npassingScore: 0.5\n---\nRubric.\n",
      ),
    expect: [["scorers/stage-without-blueprint", "scorers/s/scorer.md"]],
  },
  {
    name: "scorer stage missing",
    base: "full",
    mutate: (f) => f.set(DEPTH, ["stages"], ["check", "ghost"]),
    expect: [["scorers/unknown-stage", DEPTH]],
  },

  // ----- §5.8 benchmarks ---------------------------------------------------------
  {
    name: "suite names not unique",
    base: "full",
    mutate: (f) => f.set(STAGE_BENCH, ["name"], "Core"),
    expect: [["benchmarks/duplicate-suite-name", STAGE_BENCH]],
  },
  {
    name: "suite worker missing",
    base: "full",
    mutate: (f) => f.set(CORE, ["worker"], "ghost"),
    expect: [["benchmarks/unknown-worker", CORE]],
  },
  {
    name: "suite stage without a blueprint",
    base: "minimal",
    mutate: (f) => f.write("benchmarks/b/suite.yaml", "name: B\nstage: x\n"),
    expect: [["benchmarks/stage-without-blueprint", "benchmarks/b/suite.yaml"]],
  },
  {
    name: "suite stage missing",
    base: "full",
    mutate: (f) => f.set(STAGE_BENCH, ["stage"], "ghost"),
    expect: [["benchmarks/unknown-stage", STAGE_BENCH]],
  },
  {
    name: "listed task without a file",
    base: "full",
    mutate: (f) => f.remove("benchmarks/core/tasks/second.yaml"),
    expect: [["benchmarks/missing-task-file", CORE]],
  },
  {
    name: "task file not listed",
    base: "full",
    mutate: (f) =>
      f.write(
        "benchmarks/core/tasks/third.yaml",
        "title: T\nprompt: P\nsuccessCriteria: S\n",
      ),
    expect: [
      ["benchmarks/unlisted-task-file", "benchmarks/core/tasks/third.yaml"],
    ],
  },
  {
    name: "task file present but suite has no tasks list",
    base: "full",
    mutate: (f) =>
      f.write(
        "benchmarks/whole-task/tasks/t.yaml",
        "title: T\nprompt: P\nsuccessCriteria: S\n",
      ),
    expect: [
      ["benchmarks/unlisted-task-file", "benchmarks/whole-task/tasks/t.yaml"],
    ],
  },
  {
    name: "configuration overrides a missing worker",
    base: "full",
    mutate: (f) =>
      f.set(CORE, ["configurations", 0, "workers", 0, "worker"], "ghost"),
    expect: [["benchmarks/unknown-configuration-worker", CORE]],
  },
  {
    name: "configuration names not unique",
    base: "full",
    mutate: (f) => f.set(CORE, ["configurations", 1, "name"], "small-model"),
    expect: [["benchmarks/duplicate-configuration-name", CORE]],
  },
];

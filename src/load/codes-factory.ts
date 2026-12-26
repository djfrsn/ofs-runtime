/**
 * Diagnostic codes of the factory's documents (§5): the factory, workers, blueprint, automations, webhooks, scorers and benchmarks.
 * Part of the registry of diagnostic codes; see `codes.ts`.
 */
import type { CodeInfo } from "./code-info.js";

export const FACTORY_CODES = {
  // --- §5.1 factory ----------------------------------------------------------
  "factory/repository-missing-forge": {
    section: "§5.1",
    by: "code",
    severity: "error",
    summary:
      "Several `codeForges` are listed but a repository omits `codeForge`.",
  },
  "factory/unknown-forge": {
    section: "§5.1",
    by: "code",
    severity: "warning",
    summary:
      "A repository names a `codeForge` that `codeForges` does not list.",
  },
  "factory/duplicate-repository": {
    section: "§5.1",
    by: "code",
    severity: "error",
    summary: "Two repository entries name the same owner, name and forge.",
  },
  "repos/unknown-required-repo": {
    section: "§5.1",
    by: "code",
    severity: "error",
    summary: "A `requiredRepos` entry matches no repository in `factory.yaml`.",
  },
  "repos/ambiguous-required-repo": {
    section: "§5.1",
    by: "code",
    severity: "error",
    summary:
      "A `requiredRepos` entry matches repositories on several forges; declare `codeForge`.",
  },

  // --- §5.2 workers ----------------------------------------------------------
  "workers/none": {
    section: "§5.2",
    by: "code",
    severity: "error",
    summary: "The factory has no effective worker.",
    postExpansion: true,
  },
  "workers/no-foreman": {
    section: "§5.2",
    by: "code",
    severity: "error",
    summary: "No effective worker has `workerRole: foreman`.",
    postExpansion: true,
  },
  "workers/multiple-foremen": {
    section: "§5.2",
    by: "code",
    severity: "error",
    summary: "More than one effective worker has `workerRole: foreman`.",
    postExpansion: true,
  },
  "workers/unknown-spawner": {
    section: "§5.2",
    by: "code",
    severity: "error",
    summary: "A `spawnableBy` name is not a directory under `workers/`.",
  },
  "workers/spawnable-by-with-blueprint": {
    section: "§5.2",
    by: "code",
    severity: "error",
    summary:
      "`spawnableBy` is declared while `factory.yaml` has a `blueprint`.",
  },
  "runner/not-found": {
    section: "§5.2",
    by: "code",
    severity: "error",
    summary: "A `runner` reference has no `runners/<name>.yaml`.",
  },

  // --- §5.3 blueprint --------------------------------------------------------
  "blueprint/prompt-file-missing": {
    section: "§5.3",
    by: "code",
    severity: "error",
    summary: "`prompt.file` does not exist or is not a regular file.",
  },
  "blueprint/prompt-file-outside-root": {
    section: "§5.3",
    by: "code",
    severity: "error",
    summary: "`prompt.file` is absolute or points outside the factory root.",
  },
  "blueprint/root-not-foreman": {
    section: "§5.3",
    by: "code",
    severity: "error",
    summary: "The root scope worker is not the factory foreman.",
    postExpansion: true,
  },
  "blueprint/unknown-worker": {
    section: "§5.3",
    by: "code",
    severity: "error",
    summary: "A scope or stage `worker` is not an effective worker.",
    postExpansion: true,
  },
  "blueprint/duplicate-stage-name": {
    section: "§5.3",
    by: "code",
    severity: "error",
    summary: "A stage name is used more than once across the blueprint.",
    postExpansion: true,
  },
  "blueprint/invalid-stage-name": {
    section: "§5.3",
    by: "code",
    severity: "error",
    summary:
      "A stage name is empty, contains `/`, or is `start`, `end` or `foreman` (expanded graphs; inline graphs fail the schema first).",
    postExpansion: true,
  },
  "blueprint/start-to-end": {
    section: "§5.3",
    by: "code",
    severity: "error",
    summary: "`start.to` targets `end`.",
    postExpansion: true,
  },
  "blueprint/unknown-target": {
    section: "§5.3",
    by: "code",
    severity: "error",
    summary:
      "An edge targets a stage that does not exist anywhere in the blueprint.",
    postExpansion: true,
  },
  "blueprint/target-not-sibling": {
    section: "§5.3",
    by: "code",
    severity: "error",
    summary: "An edge targets a stage of another scope.",
    postExpansion: true,
  },
  "blueprint/end-unreachable": {
    section: "§5.3",
    by: "code",
    severity: "error",
    summary: "`end` cannot be reached from `start` in a scope.",
    postExpansion: true,
  },
  "blueprint/containment-cycle": {
    section: "§5.3",
    by: "code",
    severity: "error",
    summary: "Worker containment across nested scopes is cyclic.",
    postExpansion: true,
  },
  "blueprint/foreman-in-nested-scope": {
    section: "§5.3",
    by: "code",
    severity: "error",
    summary: "The root foreman staffs a stage inside a nested scope.",
    postExpansion: true,
  },

  // --- §5.4 automations ------------------------------------------------------
  "automations/unknown-worker": {
    section: "§5.4",
    by: "code",
    severity: "error",
    summary: "The target `worker` is not a directory under `workers/`.",
  },
  "automations/stage-without-blueprint": {
    section: "§5.4",
    by: "code",
    severity: "error",
    summary:
      "The automation targets a `stage` but the factory has no blueprint.",
  },
  "automations/unknown-stage": {
    section: "§5.4",
    by: "code",
    severity: "error",
    summary: "The target `stage` is not a stage of the expanded blueprint.",
    postExpansion: true,
  },
  "automations/multiple-unnamed-schedules": {
    section: "§5.4",
    by: "code",
    severity: "error",
    summary: "More than one inline schedule omits `name`.",
  },
  "automations/duplicate-schedule-name": {
    section: "§5.4",
    by: "code",
    severity: "error",
    summary: "Two inline schedules of one automation share a `name`.",
  },
  "automations/poll-cron-unreadable": {
    section: "§5.4",
    by: "code",
    severity: "error",
    summary:
      "An automation with `x-ofs.poll` has a schedule `cron` this runtime cannot read: not five fields of numbers, `*`, lists, ranges and steps, and not `@hourly`, `@daily` or `@weekly`; or one no date matches.",
  },
  "automations/unknown-setting": {
    section: "x-ofs",
    by: "code",
    severity: "warning",
    summary:
      "The `x-ofs` of an automation holds a key other than `poll` and `loop`, the ones this runtime reads: it does nothing.",
  },
  "automations/schedule-cron-unreadable": {
    section: "§5.4",
    by: "code",
    severity: "warning",
    summary:
      "An automation without `x-ofs.poll` has a schedule `cron` this runtime cannot read (as for `automations/poll-cron-unreadable`). None of its schedules start a task; a person can still run it.",
  },
  "automations/poll-claim-not-command": {
    section: "§5.4",
    by: "code",
    severity: "error",
    summary:
      "`x-ofs.poll.claim` is not a command or `{ run, leaseSeconds }`: the command is blank or missing, or `leaseSeconds` is not a whole number of at least 60.",
  },
  "automations/poll-without-command": {
    section: "§5.4",
    by: "code",
    severity: "error",
    summary:
      "`x-ofs.poll` has nothing to list items from: `run` is missing or blank, and there is no `watch` and no `landed`.",
  },
  "automations/poll-without-schedule": {
    section: "§5.4",
    by: "code",
    severity: "error",
    summary:
      "An automation with `x-ofs.poll` has no trigger with `provider: schedule`, so it would never be polled.",
  },

  // --- §5.6 webhooks ---------------------------------------------------------
  "webhooks/invalid-header-name": {
    section: "§5.6",
    by: "code",
    severity: "error",
    summary: "`deliveryIdHeader` is not a valid HTTP header name.",
  },
  "webhooks/credential-header": {
    section: "§5.6",
    by: "code",
    severity: "error",
    summary:
      "`deliveryIdHeader` names a credential-bearing header (`Authorization`, `Cookie`, `X-Api-Key`, ...). A warning when the name only looks like one (contains `token`, `secret`, `auth`, ...).",
  },

  // --- §5.7 scorers ----------------------------------------------------------
  "scorers/empty-rubric": {
    section: "§5.7",
    by: "code",
    severity: "error",
    summary: "The scorer body (rubric) is empty.",
  },
  "scorers/duplicate-name": {
    section: "§5.7",
    by: "code",
    severity: "error",
    summary: "Two scorers share a `name`.",
  },
  "scorers/duplicate-label": {
    section: "§5.7",
    by: "code",
    severity: "error",
    summary: "Two labels share a `value`.",
  },
  "scorers/no-passing-label": {
    section: "§5.7",
    by: "code",
    severity: "error",
    summary: "No label has `score >= passingScore`.",
  },
  "scorers/no-failing-label": {
    section: "§5.7",
    by: "code",
    severity: "error",
    summary: "No label has `score < passingScore`.",
  },
  "scorers/unknown-worker": {
    section: "§5.7",
    by: "code",
    severity: "error",
    summary: "A `workers` entry is not a directory under `workers/`.",
  },
  "scorers/stage-without-blueprint": {
    section: "§5.7",
    by: "code",
    severity: "error",
    summary: "The scorer targets `stages` but the factory has no blueprint.",
  },
  "scorers/unknown-stage": {
    section: "§5.7",
    by: "code",
    severity: "error",
    summary: "A `stages` entry is not a stage of the expanded blueprint.",
    postExpansion: true,
  },

  // --- §5.8 benchmarks -------------------------------------------------------
  "benchmarks/duplicate-suite-name": {
    section: "§5.8",
    by: "code",
    severity: "error",
    summary: "Two suites share a `name`.",
  },
  "benchmarks/unknown-worker": {
    section: "§5.8",
    by: "code",
    severity: "error",
    summary: "The suite `worker` is not a directory under `workers/`.",
  },
  "benchmarks/stage-without-blueprint": {
    section: "§5.8",
    by: "code",
    severity: "error",
    summary: "The suite targets a `stage` but the factory has no blueprint.",
  },
  "benchmarks/unknown-stage": {
    section: "§5.8",
    by: "code",
    severity: "error",
    summary: "The suite `stage` is not a stage of the expanded blueprint.",
    postExpansion: true,
  },
  "benchmarks/missing-task-file": {
    section: "§5.8",
    by: "code",
    severity: "error",
    summary: "A slug in `tasks` has no `tasks/<slug>.yaml`.",
  },
  "benchmarks/unlisted-task-file": {
    section: "§5.8",
    by: "code",
    severity: "error",
    summary: "A `tasks/<slug>.yaml` file is not listed in `tasks`.",
  },
  "benchmarks/unknown-configuration-worker": {
    section: "§5.8",
    by: "code",
    severity: "error",
    summary:
      "A configuration overrides a worker that is not a directory under `workers/`.",
  },
  "benchmarks/duplicate-configuration-name": {
    section: "§5.8",
    by: "code",
    severity: "error",
    summary: "Two configurations of one suite share a `name`.",
  },
  // --- `x-ofs.setup` on the blueprint: the steps run once before a task's first stage
  // (docs/execution.md). They mirror the codes of `x-ofs.finally`; the env rules share the
  // codes of a command stage.
  "x-ofs/setup-unknown-key": {
    section: "x-ofs",
    by: "code",
    severity: "error",
    summary:
      "A key of an `x-ofs.setup` step other than `name`, `shell`, `command`, `cwd`, `timeoutSeconds` and `env`.",
  },
  "x-ofs/setup-missing-field": {
    section: "x-ofs",
    by: "code",
    severity: "error",
    summary:
      "An `x-ofs.setup` step without a `name`, a `shell` or a `command`.",
  },
  "x-ofs/setup-duplicate-name": {
    section: "x-ofs",
    by: "code",
    severity: "error",
    summary: "Two steps of `x-ofs.setup` share a name.",
  },
  "x-ofs/setup-placeholder-in-command": {
    section: "x-ofs",
    by: "code",
    severity: "error",
    summary:
      "`{{` in the `command` or `cwd` of an `x-ofs.setup` step: a value of the task reaches it through `env`, never as text.",
  },
  "x-ofs/setup-not-on-blueprint": {
    section: "x-ofs",
    by: "code",
    severity: "error",
    summary:
      "`x-ofs.setup` somewhere other than the blueprint: the steps run once for the whole task, before its first stage.",
  },
  "x-ofs/step-cwd-not-needed": {
    section: "x-ofs",
    by: "code",
    severity: "warning",
    summary:
      "The `cwd` of an `x-ofs.setup` or `x-ofs.finally` step is the folder of the factory's one repository, where the step starts without it.",
    postExpansion: true,
  },
  // `x-ofs.ui`: the icon and the tint of a stage or a gate in the control room's Blueprint
  // (docs/architecture.md). Here and not in a file of their own: every command loads the registry,
  // and a module more would be one more for each of them to load.
  "x-ofs/unknown-icon": {
    section: "x-ofs",
    by: "code",
    severity: "warning",
    summary:
      "`x-ofs.ui.icon` names an icon the control room does not have. The stage or gate is drawn with the icon it would have without the key; nothing a task does changes. Of a worker: the name is no icon of a worker, or the picture it names cannot be shown (not in the worker's folder, no `.svg` or `.png`, or too large), and the worker has the robot.",
  },
  "x-ofs/unknown-tint": {
    section: "x-ofs",
    by: "code",
    severity: "warning",
    summary:
      "`x-ofs.ui.tint` names a tint the control room does not have. The stage or gate is drawn with the tint it would have without the key.",
  },
} as const satisfies Record<string, CodeInfo>;

/**
 * Diagnostic codes of this runtime's `x-ofs` extension, hooks (§4) and shared components (§4.1).
 * Part of the registry of diagnostic codes; see `codes.ts`.
 */
import type { CodeInfo } from "./code-info.js";

export const COMPONENT_CODES = {
  // --- x-ofs semantics -------------------------------------------------------
  "x-ofs/duplicate-check-name": {
    section: "x-ofs",
    by: "code",
    severity: "error",
    summary:
      "Two `x-ofs.checks` entries of one stage or benchmark task share a name.",
  },
  "x-ofs/invalid-output-schema": {
    section: "x-ofs",
    by: "code",
    severity: "error",
    summary:
      "`x-ofs.outputSchema` is not a valid JSON Schema 2020-12 document.",
  },
  "x-ofs/checks-on-scope-stage": {
    section: "x-ofs",
    by: "code",
    severity: "error",
    summary:
      "`x-ofs.checks` on a stage that holds nested stages: only a leaf stage runs checks, so they would never run. Declare them on a stage inside the scope.",
    postExpansion: true,
  },
  "x-ofs/run-on-scope-stage": {
    section: "x-ofs",
    by: "code",
    severity: "error",
    summary:
      "`x-ofs.run` on a stage that holds nested stages: only a leaf stage runs work of its own.",
  },
  "x-ofs/run-with-checks": {
    section: "x-ofs",
    by: "code",
    severity: "error",
    summary:
      "`x-ofs.run` next to `x-ofs.checks`: a command stage is its own check, and a failed command fails the task.",
  },
  "x-ofs/run-with-review": {
    section: "x-ofs",
    by: "code",
    severity: "error",
    summary:
      "`x-ofs.run` next to `x-ofs.review`: a review stage is an agent turn.",
  },
  "x-ofs/run-with-evidence": {
    section: "x-ofs",
    by: "code",
    severity: "error",
    summary:
      "`x-ofs.run` next to `x-ofs.evidence`: evidence is collected after a stage an agent worked.",
  },
  "x-ofs/run-with-turn": {
    section: "x-ofs",
    by: "code",
    severity: "error",
    summary:
      "`x-ofs.run` next to `x-ofs.turn`: a command stage runs no turn, and its limit is `x-ofs.run.timeoutSeconds`.",
  },
  "x-ofs/run-placeholder-in-command": {
    section: "x-ofs",
    by: "code",
    severity: "error",
    summary:
      "`{{` in `x-ofs.run.command` or `x-ofs.run.cwd`: a value of the task reaches the command through `x-ofs.run.env`, never as text.",
  },
  "x-ofs/run-invalid-env-reference": {
    section: "x-ofs",
    by: "code",
    severity: "error",
    summary:
      "An `x-ofs.run.env` or `x-ofs.finally[].env` value holds `{{` but is not exactly one of `{{task.id}}`, `{{task.branch}}` and `{{outputs.<stage>.<key>}}`.",
  },
  "x-ofs/run-reserved-env-name": {
    section: "x-ofs",
    by: "code",
    severity: "error",
    summary:
      "An `x-ofs.run.env` or `x-ofs.finally[].env` entry names a variable the runtime sets for every command of that kind, or the agent-session marker.",
  },
  "x-ofs/run-unknown-env-stage": {
    section: "x-ofs",
    by: "code",
    severity: "error",
    summary:
      "An `x-ofs.run.env` or `x-ofs.finally[].env` value reads `{{outputs.<stage>.<key>}}` of a stage the blueprint does not have.",
    postExpansion: true,
  },
  "x-ofs/run-retry-without-code": {
    section: "x-ofs",
    by: "code",
    severity: "error",
    summary:
      "`x-ofs.run.retry` on a stage whose `exitCodes` maps nothing to `retry`: nothing would ever be run again.",
  },
  "x-ofs/run-retry-code-without-settings": {
    section: "x-ofs",
    by: "code",
    severity: "error",
    summary:
      "`x-ofs.run.exitCodes` maps a code to `retry` without `x-ofs.run.retry`: there is no interval and no limit.",
  },
  "x-ofs/run-retry-interval-too-short": {
    section: "x-ofs",
    by: "code",
    severity: "error",
    summary:
      "`x-ofs.run.retry.intervalSeconds` is not a whole number of seconds of at least 1.",
  },
  "x-ofs/run-retry-no-limit": {
    section: "x-ofs",
    by: "code",
    severity: "error",
    summary:
      "`x-ofs.run.retry` names none of `maxRuns`, `timeoutSeconds` and `unchangedSeconds`: the waiting would never end.",
  },
  "x-ofs/finally-unknown-key": {
    section: "x-ofs",
    by: "code",
    severity: "error",
    summary:
      "A key of an `x-ofs.finally` step other than `name`, `shell`, `command`, `cwd`, `timeoutSeconds` and `env`.",
  },
  "x-ofs/finally-missing-field": {
    section: "x-ofs",
    by: "code",
    severity: "error",
    summary:
      "An `x-ofs.finally` step without a `name`, a `shell` or a `command`.",
  },
  "x-ofs/finally-duplicate-name": {
    section: "x-ofs",
    by: "code",
    severity: "error",
    summary: "Two steps of `x-ofs.finally` share a name.",
  },
  "x-ofs/finally-placeholder-in-command": {
    section: "x-ofs",
    by: "code",
    severity: "error",
    summary:
      "`{{` in the `command` or `cwd` of an `x-ofs.finally` step: a value of the task reaches it through `env`, never as text.",
  },
  "x-ofs/finally-not-on-blueprint": {
    section: "x-ofs",
    by: "code",
    severity: "error",
    summary:
      "`x-ofs.finally` somewhere other than the blueprint: the steps belong to the whole task, not to a stage, a gate or the factory.",
  },
  "x-ofs/documents-on-scope-stage": {
    section: "x-ofs",
    by: "code",
    severity: "error",
    summary:
      "`x-ofs.documents` on a stage that holds nested stages: the runtime reads the files when a leaf stage's checks pass.",
  },
  "x-ofs/documents-with-run": {
    section: "x-ofs",
    by: "code",
    severity: "error",
    summary:
      "`x-ofs.documents` next to `x-ofs.run`: a document is written by an agent of the stage, and a command stage runs none.",
  },
  "x-ofs/when-unknown-key": {
    section: "x-ofs",
    by: "code",
    severity: "error",
    summary:
      "A key under an edge's `x-ofs.when` other than `output`, `gate`, `of`, `equals`, `in` and `workUnchanged`.",
  },
  "x-ofs/when-gate-or-output": {
    section: "x-ofs",
    by: "code",
    severity: "error",
    summary:
      "An edge's `x-ofs.when` reads both an `output` and a `gate`, or neither.",
  },
  "x-ofs/when-one-of-equals-in": {
    section: "x-ofs",
    by: "code",
    severity: "error",
    summary: "An edge's `x-ofs.when` sets both `equals` and `in`, or neither.",
  },
  "x-ofs/when-invalid-value": {
    section: "x-ofs",
    by: "code",
    severity: "error",
    summary:
      "An edge's `x-ofs.when` compares against something that is not a JSON scalar (or an empty `in` list).",
  },
  "x-ofs/when-without-sentence": {
    section: "x-ofs",
    by: "code",
    severity: "error",
    summary:
      "An edge with `x-ofs.when` has no `when` sentence; other tools read the sentence.",
  },
  "x-ofs/when-mixed-list": {
    section: "x-ofs",
    by: "code",
    severity: "error",
    summary:
      "One edge list where an edge other than the last carries no `x-ofs.when` while another does: either the runtime follows the list or the foreman does.",
  },
  "x-ofs/when-unknown-stage": {
    section: "x-ofs",
    by: "code",
    severity: "error",
    summary:
      "An edge's `x-ofs.when.of` is not a stage of the scope the edge is in (a `start` edge must name one).",
    postExpansion: true,
  },
  "x-ofs/when-unknown-gate": {
    section: "x-ofs",
    by: "code",
    severity: "error",
    summary:
      "An edge's `x-ofs.when.gate` is not a gate the stage it reads declares.",
    postExpansion: true,
  },
  "x-ofs/when-unknown-answer": {
    section: "x-ofs",
    by: "code",
    severity: "error",
    summary:
      "An edge's `x-ofs.when` compares a gate against something that is not one of the answers the gate declares (`x-ofs.answers`).",
    postExpansion: true,
  },
  "x-ofs/when-answers-uncovered": {
    section: "x-ofs",
    by: "code",
    severity: "warning",
    summary:
      "An edge list decides on a gate but no condition covers every answer the gate declares, and no edge of the list carries no condition.",
    postExpansion: true,
  },
  "gate/rework-unknown-answer": {
    section: "x-ofs",
    by: "code",
    severity: "error",
    summary: "A gate's `x-ofs.rework` names an answer it does not declare.",
    postExpansion: true,
  },
  "gate/openif-with-when": {
    section: "x-ofs",
    by: "code",
    severity: "error",
    summary: "A gate declares both `when` and `x-ofs.openIf`.",
    postExpansion: true,
  },
  "x-ofs/invalid-role": {
    section: "x-ofs",
    by: "code",
    severity: "error",
    summary:
      "A worker's `x-role` is not a role name (letters, digits, `-`, `_`), or `x-role` and `x-ofs.role` name different roles.",
    postExpansion: true,
  },
  "x-ofs/review-without-role": {
    section: "x-ofs",
    by: "code",
    severity: "error",
    summary:
      "A review stage (`x-ofs.review`) is staffed by a worker that declares no role (`x-role`).",
    postExpansion: true,
  },
  "roles/partial": {
    section: "x-ofs",
    by: "code",
    severity: "warning",
    summary:
      "Some workers declare a role (`x-role`) and others do not; the others run on the adapter and model the factory files give them, not on a machine's role mapping. Mixing is allowed, so this is a warning.",
    postExpansion: true,
  },
  "x-ofs/invalid-review": {
    section: "x-ofs",
    by: "code",
    severity: "error",
    summary:
      "`x-ofs.review` on a nested scope stage, next to `x-ofs.outputSchema` (a review stage has a fixed result schema), or with an `author` that is not a worker.",
    postExpansion: true,
  },
  "proof/invalid-plan-gate": {
    section: "x-ofs",
    by: "code",
    severity: "error",
    summary:
      "`x-ofs.proofPlan` is on a nested scope, names a gate the stage does not declare, or a gate that is conditional (`when`, `x-ofs.openIf`) or has no `x-ofs.answers`; or `approve` lists an answer the gate does not allow.",
    postExpansion: true,
  },
  "proof/invalid-evidence-stage": {
    section: "x-ofs",
    by: "code",
    severity: "error",
    summary:
      "`x-ofs.evidence: collect` is on a nested scope, on the plan stage itself, in a blueprint with no `x-ofs.proofPlan` stage, or in a factory with `x-ofs.defaults.commit: off`.",
    postExpansion: true,
  },
  "x-ofs/unknown-turn-key": {
    section: "x-ofs",
    by: "code",
    severity: "error",
    summary:
      "A key under `x-ofs.turn` (or `x-ofs.defaults.turn`) other than `stallSeconds` and `maxSeconds`.",
  },
  "x-ofs/invalid-turn-seconds": {
    section: "x-ofs",
    by: "code",
    severity: "error",
    summary:
      "A limit under `turn` is not a whole number of seconds (a fraction, a string, a boolean, or the key written with no value at all).",
  },
  "x-ofs/turn-stall-too-short": {
    section: "x-ofs",
    by: "code",
    severity: "error",
    summary:
      "`turn.stallSeconds` is under 60: under a minute of silence, a working agent looks stalled.",
  },
  "x-ofs/turn-max-too-short": {
    section: "x-ofs",
    by: "code",
    severity: "error",
    summary: "`turn.maxSeconds` is under 60.",
  },
  "x-ofs/turn-max-below-stall": {
    section: "x-ofs",
    by: "code",
    severity: "error",
    summary:
      "The `maxSeconds` in effect is below the `stallSeconds` in effect, so the hard limit would always cut the turn first. Either value may be the stage's own or the factory's default, so raising only a stage's `stallSeconds` above an inherited `maxSeconds` is reported too.",
    postExpansion: true,
  },
  "x-ofs/invalid-x-improve": {
    section: "x-ofs",
    by: "code",
    severity: "error",
    summary: "A scorer's `x-improve` is not `true` or `false`.",
  },
  "x-ofs/unknown-improve-worker": {
    section: "x-ofs",
    by: "code",
    severity: "error",
    summary: "`x-ofs.improve.worker` names a worker the factory does not have.",
    postExpansion: true,
  },

  // --- §4 hooks --------------------------------------------------------------
  "hooks/invalid-repository-path": {
    section: "§4",
    by: "code",
    severity: "error",
    summary:
      "With `repository`, `path` must be relative, use `/` separators and contain no `..` segment.",
  },
  "hooks/path-not-absolute": {
    section: "§4",
    by: "code",
    severity: "error",
    summary: "Without `repository`, `path` must be absolute.",
  },
  "hooks/unknown-repository": {
    section: "§4",
    by: "code",
    severity: "error",
    summary:
      "A hook `repository` does not match a repository attached to the factory.",
  },
  "hooks/ambiguous-repository": {
    section: "§4",
    by: "code",
    severity: "error",
    summary:
      "A hook `repository` matches several repositories; declare `codeForge`.",
  },

  // --- §4.1 shared components ------------------------------------------------
  "extends/unresolved": {
    section: "§4.1",
    by: "code",
    severity: "error",
    summary:
      "No configured component source holds the referenced shared component (or no source is configured).",
  },
  "extends/source-unavailable": {
    section: "§4.1",
    by: "code",
    severity: "error",
    summary:
      "A component source needed for a reference cannot be read or fetched (and has no cached copy).",
  },
  "extends/source-refresh-failed": {
    section: "§4.1",
    by: "code",
    severity: "warning",
    summary: "Refreshing a git source failed; the cached copy was used.",
  },
  "extends/invalid-selector": {
    section: "§4.1",
    by: "code",
    severity: "error",
    summary:
      "The `@<selector>` of a reference is not an exact version, a semver range or `latest`.",
  },
  "extends/no-matching-version": {
    section: "§4.1",
    by: "code",
    severity: "error",
    summary: "No available version of the component satisfies the selector.",
  },
  "extends/invalid-component": {
    section: "§4.1",
    by: "code",
    severity: "error",
    summary:
      "A component file cannot be used (unparsable, no valid `version`, malformed parameter tags, a maintenance line with the wrong major, a duplicate version, a malformed graph).",
  },
  "extends/version-conflict": {
    section: "§4.1",
    by: "code",
    severity: "error",
    summary:
      "One shared worker resolves to two different versions in the same factory; effective worker ids are versionless.",
  },
  "extends/cycle": {
    section: "§5.3",
    by: "code",
    severity: "error",
    summary:
      "A chain of `extends` references leads back to a blueprint already being expanded.",
  },
  "extends/name-collision": {
    section: "§5.3",
    by: "code",
    severity: "error",
    summary:
      "A stage supplied by an import has the same name as a local stage or a stage of another import.",
  },
  "extends/unknown-parameter": {
    section: "§4.1, §5.2, §5.3",
    by: "code",
    severity: "error",
    summary: "A `params` entry names a parameter the prompt does not declare.",
  },
  "extends/unsupported-value": {
    section: "§4.1, §5.2, §5.3",
    by: "code",
    severity: "error",
    summary:
      "A parameter value is not supported (a value that is not a choice arm, or text for a choice).",
  },
  "extends/unknown-stage": {
    section: "§5.3",
    by: "code",
    severity: "error",
    summary:
      "A customisation (`params`, `staffing`, `gateOverrides`) names a stage the import does not supply, or `params` names a stage without a prompt.",
  },
  "extends/unknown-gate": {
    section: "§5.3",
    by: "code",
    severity: "error",
    summary:
      "A gate override patches or removes a gate the stage does not have.",
  },
  "extends/invalid-gate-override": {
    section: "§5.3",
    by: "code",
    severity: "error",
    summary: "A gate override adds a gate without both `prompt` and `outputs`.",
  },
  "extends/unknown-worker": {
    section: "§5.3",
    by: "code",
    severity: "error",
    summary:
      "A `workers` replacement names a shared worker the import does not use, or a local worker that does not exist.",
  },
  "extends/replacement-mismatch": {
    section: "§5.3",
    by: "code",
    severity: "error",
    summary:
      "A `workers` replacement names a local worker that does not extend that shared worker.",
  },
  "extends/replacement-version": {
    section: "§5.3",
    by: "code",
    severity: "error",
    summary:
      "A `workers` replacement names a local worker whose selector does not accept the version the import selected.",
  },
} as const satisfies Record<string, CodeInfo>;

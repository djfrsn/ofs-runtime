/**
 * Registry of every diagnostic code the load and resolve layers emit.
 *
 * `docs/validation.md` is checked against this table by a test, and every code here
 * has at least one invalid fixture case. Add a row here before emitting a new code.
 */
import type { Diagnostic, Severity } from "../model/types.js";

/** Who enforces a rule: the file reader, the vendored or x-ofs JSON Schema, or runtime code. */
export type Enforcer = "parser" | "schema" | "code";

export interface CodeInfo {
  /** Spec section (or `x-ofs` for this runtime's extension). */
  section: string;
  by: Enforcer;
  severity: Severity;
  summary: string;
  /** Checked on the expanded graph (`checkEffective`) rather than on the raw files. */
  postExpansion?: boolean;
}

export const CODES = {
  // --- layout and files (§2, §3) -------------------------------------------
  "layout/missing-factory": {
    section: "§2",
    by: "parser",
    severity: "error",
    summary: "No regular `factory.yaml` at the factory root.",
  },
  "layout/missing-resource-file": {
    section: "§2",
    by: "parser",
    severity: "warning",
    summary:
      "A resource directory (`workers/<name>/`, `automations/<name>/`, `scorers/<slug>/`, `benchmarks/<slug>/`) lacks its definition file; it is ignored.",
  },
  "layout/unexpected-entry": {
    section: "§2",
    by: "parser",
    severity: "warning",
    summary:
      "An entry in a resource folder does not match the layout (for example `runners/x.yml`); it is ignored.",
  },
  "file/symlink": {
    section: "§2",
    by: "parser",
    severity: "error",
    summary:
      "A symlink where a factory file or directory is expected. Symlinks are never followed (a warning inside `skills/` trees).",
  },
  "file/not-a-file": {
    section: "§2",
    by: "parser",
    severity: "error",
    summary: "A factory file path exists but is not a regular file.",
  },
  "file/read-error": {
    section: "§2",
    by: "parser",
    severity: "error",
    summary: "A factory file or directory could not be read.",
  },
  "file/encoding": {
    section: "§3",
    by: "parser",
    severity: "error",
    summary: "A factory file is not valid UTF-8.",
  },
  "yaml/syntax": {
    section: "§3",
    by: "parser",
    severity: "error",
    summary: "YAML syntax error.",
  },
  "yaml/warning": {
    section: "§3",
    by: "parser",
    severity: "warning",
    summary: "The YAML parser reported a warning (for example an unknown tag).",
  },
  "yaml/duplicate-key": {
    section: "§3",
    by: "parser",
    severity: "error",
    summary: "Duplicate mapping key.",
  },
  "yaml/multiple-documents": {
    section: "§3",
    by: "parser",
    severity: "error",
    summary: "A YAML file or frontmatter holds more than one document.",
  },
  "yaml/not-mapping": {
    section: "§3",
    by: "parser",
    severity: "error",
    summary:
      "The document is not a single mapping (empty YAML files included).",
  },
  "yaml/unsupported-value": {
    section: "§3",
    by: "parser",
    severity: "error",
    summary:
      "A value that has no JSON equivalent (binary, non-finite number, ...).",
  },
  "frontmatter/missing-open": {
    section: "§3",
    by: "parser",
    severity: "error",
    summary: "A Markdown resource file does not begin with a `---` fence.",
  },
  "frontmatter/missing-close": {
    section: "§3",
    by: "parser",
    severity: "error",
    summary: "A Markdown resource file has no closing `---` fence.",
  },

  // --- JSON Schema (vendored OFS schemas and schemas/x-ofs.schema.json) -----
  "schema/required": {
    section: "§1, §5",
    by: "schema",
    severity: "error",
    summary: "A required property is missing.",
  },
  "schema/unknown-property": {
    section: "§1",
    by: "schema",
    severity: "error",
    summary:
      "A property that the schema does not define (and that is not `x-` prefixed).",
  },
  "schema/forbidden-property": {
    section: "§4, §5",
    by: "schema",
    severity: "error",
    summary:
      "A property that is not allowed in this combination (for example `worker` next to `extends`).",
  },
  "schema/type": {
    section: "§1, §5",
    by: "schema",
    severity: "error",
    summary: "Wrong JSON type.",
  },
  "schema/const": {
    section: "§1",
    by: "schema",
    severity: "error",
    summary:
      'Value must equal a constant (for example `schemaVersion: "0.2.0"`).',
  },
  "schema/enum": {
    section: "§5",
    by: "schema",
    severity: "error",
    summary: "Value is not one of the allowed values.",
  },
  "schema/pattern": {
    section: "§4.1, §5",
    by: "schema",
    severity: "error",
    summary:
      "String does not match the required pattern (blank strings, shared references, cron, commit SHAs, ...).",
  },
  "schema/min-length": {
    section: "§5",
    by: "schema",
    severity: "error",
    summary: "String is empty.",
  },
  "schema/min-items": {
    section: "§5",
    by: "schema",
    severity: "error",
    summary: "List is too short (for example an automation without triggers).",
  },
  "schema/unique-items": {
    section: "§5",
    by: "schema",
    severity: "error",
    summary: "List holds duplicate items.",
  },
  "schema/min-properties": {
    section: "§5.3",
    by: "schema",
    severity: "error",
    summary: "Map is empty (for example `stages: {}`).",
  },
  "schema/minimum": {
    section: "§5",
    by: "schema",
    severity: "error",
    summary: "Number below the allowed minimum.",
  },
  "schema/maximum": {
    section: "§5",
    by: "schema",
    severity: "error",
    summary: "Number above the allowed maximum.",
  },
  "schema/one-of": {
    section: "§4, §5",
    by: "schema",
    severity: "error",
    summary:
      "Value matches none, or more than one, of the allowed forms (for example a scorer with two targets).",
  },
  "schema/any-of": {
    section: "§4",
    by: "schema",
    severity: "error",
    summary:
      "Value matches none of the allowed forms (for example an empty `harness` override).",
  },
  "schema/not": {
    section: "§4, §5",
    by: "schema",
    severity: "error",
    summary:
      "A forbidden combination (for example `model` and `harness` together).",
  },
  "schema/dependent-required": {
    section: "§5.2",
    by: "schema",
    severity: "error",
    summary: "A property requires another one (`params` requires `extends`).",
  },
  "schema/property-name": {
    section: "§5.3",
    by: "schema",
    severity: "error",
    summary:
      "Invalid map key (for example a stage named `end` or containing `/`).",
  },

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
} as const satisfies Record<string, CodeInfo>;

export type Code = keyof typeof CODES;

export interface Location {
  file?: string;
  pointer?: string;
}

/** Builds a diagnostic with the registry's default severity. */
export function diag(
  code: Code,
  message: string,
  location: Location = {},
  severity?: Severity,
): Diagnostic {
  const d: Diagnostic = {
    code,
    severity: severity ?? CODES[code].severity,
    message,
  };
  if (location.file !== undefined) d.file = location.file;
  if (location.pointer !== undefined) d.pointer = location.pointer;
  return d;
}

export function hasErrors(diagnostics: readonly Diagnostic[]): boolean {
  return diagnostics.some((d) => d.severity === "error");
}

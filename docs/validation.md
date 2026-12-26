# Validation

`ofs validate <dir>` runs these steps and reports every problem as a diagnostic
(`<file>:<pointer> <severity> <code> <message>`). It exits 0 only when no diagnostic
has severity `error`.

1. **Load** (`src/load/loader.ts`): reads the tree without following symlinks, decodes
   UTF-8, normalises line endings and parses YAML and frontmatter.
2. **Schema** (`src/load/schema-check.ts`): validates each document against the
   vendored OFS v0.2.0 schemas, and each `x-ofs` value against
   [`schemas/x-ofs.schema.json`](../schemas/x-ofs.schema.json).
3. **Cross-file invariants** (`src/load/rules/`): the rules of SPEC §4–5 that JSON
   Schema cannot express and that need no expanded graph. A rule skips documents that
   failed schema validation, so one mistake does not cascade.
4. **Effective factory** (`src/resolve/effective.ts`): resolves shared components
   through the configured sources (see [components.md](components.md)), applies the §4
   cascade and expands the blueprint. It runs only when `factory.yaml` and every worker
   file are schema-valid. A reference that cannot be resolved stops here with an
   `extends/*` error and no effective factory. Component files are read leniently; the
   expanded factory is checked strictly by the next step.
5. **Post-expansion checks** (`src/resolve/check.ts`): staffing, routing and stage
   reference rules on the expanded graph. The resolver runs the same checks on
   imported graphs. The review policy's rules (`src/review/validate.ts`) run here too.
6. **This machine** (`ofs validate` only; `src/review/machine.ts`). The checks that depend on the
   machine rather than on the files:
   - **Roles**, when `$OFS_HOME/config.yaml` exists: a role the machine config maps must name
     an adapter this machine has (`roles/unknown-adapter`, an error; see
     [review.md](review.md)). A role it does not map is no error: it runs on the agent the
     machine chose ([config.md](config.md#which-agent-the-runtime-uses)), so `roles/unmapped`
     is not raised for a machine any more. `roles/partial` — roles on some workers but not on all —
     comes from the files instead, so step 5 reports it with or without a machine config.
   - **An old name**, when that file exists too: `roles/old-name`, a warning, for the key
     `roles.worker`, with what to write. `ofs doctor` has a line of its own for it.
   - **No stronger reviewer**, when that file exists too: `roles/no-escalation`, a warning, for each
     role that reviews and has no `escalation` here, in a factory with a rule for high risk. It says
     what to add. `ofs doctor` gives it as well, also without a config file
     ([review.md](review.md#a-machine-without-an-escalation)).
   - **Identities**, when that file exists too: every identity a delivering stage names
     (`x-ofs.deliver.as`) must be declared under `identities` in the machine config. That
     diagnostic (`identity/unmapped`) is an error; `ofs doctor` reports it as well, and a delivery
     that meets it fails the stage's attempt before anything is pushed. The name itself is checked
     against the files alone, so a factory is valid with any well-formed one. See
     [delivery.md](delivery.md#the-identity-a-delivery-acts-as).
   - **The permission policy cannot reach a worker**: `harness/permissions-not-enforced`, a
     warning, once for every worker that can run on an adapter which never sends
     `session/request_permission` (the `codex` preset; [harness.md](harness.md#what-each-adapter-asks-about)).
     It needs no config file, because the presets are part of this runtime; with one, an adapter
     override that says the agent asks is honoured, and the adapters a role's escalation and
     candidates name count too.
   - **An agent's program is not here**: `harness/program-missing`, a warning, for every worker and
     every adapter it can run on, by the same rule, whose program is not on this machine's `PATH`.
     `ofs doctor` names each missing program too: it fails on the one a worker of a registered
     factory runs on, and warns about any other, such as a review candidate's.
   - **No agent for a task nobody attends**: `harness/attended-only`, a warning, for every worker
     whose own agent and whose role's candidates are all for attended work only, in a factory with
     an automation that is on and starts by itself. `ofs doctor` and every run report it too
     ([execution.md](execution.md#an-agent-for-attended-work-only)).

     The other capability checks are errors about what this machine
     refuses to run and stay out of `ofs validate`, which answers whether the files are a valid
     factory (289); `ofs doctor` and every run report all of them
     ([harness.md](harness.md#capability-checks)).

Paths in diagnostics are relative to the factory root and use `/`. A diagnostic
without a file concerns the factory as a whole (printed as `.`). Pointers are JSON
pointers into the document (for Markdown files, into the frontmatter).

The test suite in [`test/load/rules.test.ts`](../test/load/rules.test.ts) holds an
invalid case for every code below, with the exact set of codes and files it must
produce, plus valid cases that show the rules do not fire wrongly. A test checks that
every registered code is listed in this file.

## Spec rules

Every MUST / MUST NOT of SPEC §1–5 that can be checked from the files, and where it is
enforced. "Schema" means the vendored JSON Schema already enforces it, so there is no
separate code check. "Run time" rules are about executing a factory, not about its
files; later milestones implement them.

| Spec | Rule | Enforced by | Code(s) |
| --- | --- | --- | --- |
| §1 | `factory.yaml` declares `schemaVersion: "0.2.0"`; tools select the schema for the declared version (only 0.2.0 is supported) | schema | `schema/required`, `schema/const` |
| §1 | Core objects reject unknown keys except `x-` extension keys | schema | `schema/unknown-property` |
| §2 | `factory.yaml` is required, exactly one, at the root | parser | `layout/missing-factory`, `file/not-a-file` |
| §2 | Symlinks are not followed when reading the tree | parser | `file/symlink` |
| §2 | Resources live at the documented paths; identity is path-derived | parser | `layout/missing-resource-file`, `layout/unexpected-entry` (warnings) |
| §3 | YAML files are UTF-8 | parser | `file/encoding` |
| §3 | A YAML file is a single mapping | parser | `yaml/not-mapping`, `yaml/multiple-documents`, `yaml/syntax`, `yaml/unsupported-value` |
| §3 | Duplicate mapping keys MUST be rejected | parser | `yaml/duplicate-key` |
| §3 | A Markdown resource MUST begin with a `---` fence and contain a closing one | parser | `frontmatter/missing-open`, `frontmatter/missing-close` |
| §3 | Empty frontmatter is `{}`; the body is raw text; CRLF/CR become LF | parser | none (tested in `test/load/parse.test.ts`) |
| §4 | Omitted inherits; `null` inherits on `model`, `runner`, `networkPolicy`, `harness.type`; `null` clears `harness.reasoningLevel` and `harness.auth`; `secrets` and `mcpServers` replace | code (`buildEffective`) | none (tested in `test/resolve/effective.test.ts`) |
| §4 | `model` and `harness` are mutually exclusive wherever both appear | schema | `schema/not` |
| §4 | `workerDefaults` MUST declare exactly one of `model` or `harness` | schema | `schema/one-of` |
| §4 | An automation's `requiredRepos` are added to the worker's | run time | none |
| §4 | Hooks: a worker list replaces `workerDefaults.hooks`, `[]` clears it, the factory list is appended | code (`buildEffective`) | none (tested) |
| §4 | With `repository`, a hook `path` MUST be relative, use `/`, and contain no `..` | code | `hooks/invalid-repository-path` |
| §4 | A hook `repository` MUST identify an attached repository; declare `codeForge` if ambiguous | code | `hooks/unknown-repository`, `hooks/ambiguous-repository` |
| §4 | Without `repository`, a hook `path` MUST be absolute for the runner's OS | code | `hooks/path-not-absolute` |
| §4 | `allowDeferred: true` requires `repository` | schema | `schema/required` |
| §4 | Deferred loading, unsupported formats, load errors, unanswered requests | run time | none |
| §4.1 | A runtime MUST report an error if it cannot resolve an authored reference | code (resolver) | `extends/unresolved`, `extends/source-unavailable`, `extends/invalid-component` |
| §4.1 | Shared references match `warp/<name>@<selector>` / `warp/<roster>/<name>@<selector>` | schema | `schema/pattern` |
| §4.1 | The selector is an exact version, a semver range or `latest`; the highest admitted version is selected | code (resolver) | `extends/invalid-selector`, `extends/no-matching-version` |
| §4.1 | A new configuration MUST fail if it cannot be resolved or the resolved factory is invalid | code (resolver, then post-expansion) | the `extends/*` codes, then every post-expansion code |
| §4.1, §5.2, §5.3 | Unknown parameters and unsupported values MUST fail resolution | code (resolver) | `extends/unknown-parameter`, `extends/unsupported-value` |
| §5.3 | Cyclic `extends` chains MUST be rejected | code (resolver) | `extends/cycle` |
| §5.3 | A name collision between imported or local stages is an error | code (resolver) | `extends/name-collision` |
| §5.3 | Customisations address stages, gates and workers of that import; a `workers` replacement extends the same component and accepts the selected version | code (resolver) | `extends/unknown-stage`, `extends/unknown-gate`, `extends/invalid-gate-override`, `extends/unknown-worker`, `extends/replacement-mismatch`, `extends/replacement-version` |
| §5.1 | `schemaVersion`, `name`, `repositories`, `workerDefaults` are required | schema | `schema/required` |
| §5.1 | With several `codeForges`, every repository MUST declare `codeForge` | code | `factory/repository-missing-forge` |
| §5.1 | A repository may name only a listed forge (runtime choice; warning) | code | `factory/unknown-forge` |
| §5.1 | Repositories are unique (identical entries: schema; same owner, name and effective forge: code) | schema, code | `schema/unique-items`, `factory/duplicate-repository` |
| §5.1 | Every `requiredRepos` entry MUST match a declared repository, with `codeForge` when the owner/name exists on several forges | code | `repos/unknown-required-repo`, `repos/ambiguous-required-repo` |
| §5.1 | Secret values MUST never appear in factory files | not checkable | none (a secret name cannot be told apart from a value) |
| §5.2 | At least one effective worker and exactly one foreman | code (post-expansion) | `workers/none`, `workers/no-foreman`, `workers/multiple-foremen` |
| §5.2 | Omitted or `null` `workerRole` defaults to `custom` | code (`buildEffective`) | none (tested) |
| §5.2 | Every `spawnableBy` name MUST exist in `workers/` | code | `workers/unknown-spawner` |
| §5.2 | `spawnableBy` MUST NOT be declared when there is a blueprint | code | `workers/spawnable-by-with-blueprint` |
| §5.2 | A `runner` MUST have `runners/<runner>.yaml` (also applied to `workerDefaults`, `scorerDefaults`, automations, scorers and `correctnessScorer`) | code | `runner/not-found` |
| §5.2 | `params` requires `extends` | schema | `schema/dependent-required` |
| §5.3 | The root scope worker MUST resolve to the foreman | code (post-expansion) | `blueprint/root-not-foreman`, `blueprint/unknown-worker` |
| §5.3 | A stage is a leaf (`prompt`), an inline scope (`start` + `stages`) or an imported scope (`extends` + `to`) | schema | `schema/one-of`, `schema/forbidden-property`, `schema/required` |
| §5.3 | `prompt: { file }` points to an existing file inside the factory root | code | `blueprint/prompt-file-missing`, `blueprint/prompt-file-outside-root`, `file/symlink` |
| §5.3 | Stage names are globally unique across scopes | code (post-expansion) | `blueprint/duplicate-stage-name` (same-scope repeats: `yaml/duplicate-key`) |
| §5.3 | Stage names are non-empty, without `/`, not `start`/`end`/`foreman` | schema (inline); code (expanded graphs) | `schema/property-name`, `blueprint/invalid-stage-name` |
| §5.3 | Every stage worker exists | code (post-expansion) | `blueprint/unknown-worker` |
| §5.3 | Worker containment across nested scopes MUST be acyclic | code (post-expansion) | `blueprint/containment-cycle` |
| §5.3 | The root foreman MUST NOT be staffed inside a nested scope | code (post-expansion) | `blueprint/foreman-in-nested-scope` |
| §5.3 | `start.to` targets MUST be sibling stages, never `end` | code (post-expansion) | `blueprint/start-to-end`, `blueprint/unknown-target`, `blueprint/target-not-sibling` |
| §5.3 | Stage `to` edges target sibling stages or `end` | code (post-expansion) | `blueprint/unknown-target`, `blueprint/target-not-sibling` |
| §5.3 | `end` MUST be reachable from `start` in every scope (disconnected stages allowed) | code (post-expansion) | `blueprint/end-unreachable` |
| §5.3 | `blueprint.extends` excludes `worker`, `start`, `stages`; an imported scope excludes `worker`, `prompt`, `start`, `stages` | schema | `schema/forbidden-property` |
| §5.3 | The expanded graph satisfies the stage-name, routing and staffing rules | code (post-expansion, run by the resolver) | the `blueprint/*` codes above |
| §5.4 | At least one trigger | schema | `schema/min-items`, `schema/required` |
| §5.4 | Target a `worker` or a `stage`, not both | schema | `schema/not` |
| §5.4 | A target `worker` exists | code | `automations/unknown-worker` |
| §5.4 | Targeting a stage requires a blueprint | code | `automations/stage-without-blueprint` |
| §5.4 | A target stage MUST exist | code (post-expansion) | `automations/unknown-stage` |
| §5.4 | A stage target MUST NOT declare per-run overrides | schema | `schema/not` |
| §5.4 | Scheduled triggers MUST declare `schedule.cron`; non-schedule triggers MUST NOT declare `schedule` | schema | `schema/required`, `schema/not`, `schema/pattern` |
| §5.4 | At most one inline schedule may omit `name` (schedule names are unique: runtime choice) | code | `automations/multiple-unnamed-schedules`, `automations/duplicate-schedule-name` |
| x-ofs | A poll trigger (`x-ofs.poll`) has a command, a schedule trigger, and only crons this runtime can read ([execution.md](execution.md#poll-triggers)) | code | `automations/poll-without-command`, `automations/poll-without-schedule`, `automations/poll-cron-unreadable`, `automations/poll-claim-not-command` |
| x-ofs | A loop ([improve.md](improve.md#loops-that-start-tasks)): `x-ofs.loop` is one there is; a poll has exactly one of `run`, `watch` and `landed`, and no `claim` beside the last two; `landed` needs a stage with `x-ofs.checkMerged`; a `watch` has exactly one of `problems` and `grades`, and names a signal, a scorer and a stage that exist | code | `automations/unknown-loop`, `automations/poll-run-and-watch`, `automations/landed-without-stage`, `automations/watch-not-one`, `automations/watch-with-claim`, `automations/watch-unknown-problem`, `automations/watch-unknown-scorer`, `automations/watch-unknown-stage` (post-expansion) |
| x-ofs | The `x-ofs` of an automation holds `poll` and `loop` and nothing else; another key does nothing, which is a warning | code | `automations/unknown-setting` |
| x-ofs | The crons of an automation without a poll are ones this runtime can read; else none of its schedules fires ([execution.md](execution.md#schedules-that-start-a-task)) | code | `automations/schedule-cron-unreadable` |
| §5.5 | Linux runners declare `platform.linux.dockerImage` and no `platform.mac`; macOS runners no `platform.linux`; Windows runners neither | schema | `schema/required`, `schema/not` |
| §5.6 | `secretName` is required; `signatureScheme` is required with `authMode: signature` and forbidden otherwise | schema | `schema/required`, `schema/not` |
| §5.6 | `deliveryIdHeader` MUST be a valid HTTP header name | code | `webhooks/invalid-header-name` |
| §5.6 | `deliveryIdHeader` MUST NOT name a credential-bearing header (a name that only looks like one is a warning) | code | `webhooks/credential-header` |
| §5.7 | The rubric (body) MUST be non-empty | code | `scorers/empty-rubric` |
| §5.7 | Exactly one of `workers`, `stages`, `scopeMode: task` | schema | `schema/one-of` |
| §5.7 | `workers` entries exist | code | `scorers/unknown-worker` |
| §5.7 | `stages` requires a blueprint; entries exist | code | `scorers/stage-without-blueprint`, `scorers/unknown-stage` (post-expansion) |
| §5.7 | `name` MUST be unique across scorers | code | `scorers/duplicate-name` |
| §5.7 | At least 2 labels | schema | `schema/min-items` |
| §5.7 | Label values unique; one label `>= passingScore` and one `< passingScore` | code | `scorers/duplicate-label`, `scorers/no-passing-label`, `scorers/no-failing-label` |
| §5.7 | `samplingRate` in `[0, 100]`; scores in `[0, 1]` | schema | `schema/minimum`, `schema/maximum` |
| §5.8 | A suite declares a unique `name` | schema, code | `schema/required`, `benchmarks/duplicate-suite-name` |
| §5.8 | Exactly one of `worker`, `stage`, `scopeMode: task` | schema | `schema/one-of` |
| §5.8 | A target `worker` exists; a `stage` requires a blueprint and exists | code | `benchmarks/unknown-worker`, `benchmarks/stage-without-blueprint`, `benchmarks/unknown-stage` (post-expansion) |
| §5.8 | Every listed task slug has a file; every task file is listed exactly once | code, schema | `benchmarks/missing-task-file`, `benchmarks/unlisted-task-file`, `schema/unique-items` |
| §5.8 | Configuration workers exist; configuration names are unique | code | `benchmarks/unknown-configuration-worker`, `benchmarks/duplicate-configuration-name` |
| §5.8 | `startingRepoRefs` pin 40-character hexadecimal SHAs | schema | `schema/pattern` |
| x-ofs | Shape of `x-ofs` on the factory, stages, gates, edges, MCP server entries (`transport`), scorers, benchmark suites and benchmark tasks | schema (`x-ofs.schema.json`) | `schema/*` with a pointer under `/x-ofs` |
| x-ofs | Check names unique per stage and per benchmark task; `outputSchema` is a valid JSON Schema; a gate uses `when` or `x-ofs.openIf`, not both, and its `x-ofs.rework` and `x-ofs.cancel` name only answers it declares, none of them in both; `checks` are on a leaf stage, never on one that holds nested stages | code | `x-ofs/duplicate-check-name`, `x-ofs/invalid-output-schema`, `gate/openif-with-when`, `gate/rework-unknown-answer`, `gate/cancel-answer`, `x-ofs/checks-on-scope-stage` |
| x-ofs | Command stages ([execution.md](execution.md)): `x-ofs.run` is on a leaf stage and is combined with none of `x-ofs.checks`, `x-ofs.review`, `x-ofs.evidence` and `x-ofs.turn`; no `{{` in `command` or `cwd`; each `env` entry names a variable the runtime does not own and holds a literal or exactly one reference, and a referenced stage exists | code | `x-ofs/run-on-scope-stage`, `x-ofs/run-with-checks`, `x-ofs/run-with-review`, `x-ofs/run-with-evidence`, `x-ofs/run-with-turn`, `x-ofs/run-placeholder-in-command`, `x-ofs/run-invalid-env-reference`, `x-ofs/run-reserved-env-name`, `x-ofs/run-unknown-env-stage` |
| x-ofs | Delivery ([delivery.md](delivery.md)): `x-ofs.deliver` is on a leaf stage an agent works, so neither on a stage that holds nested stages nor beside `x-ofs.run` or `x-ofs.review`; `x-ofs.outputSchema` beside it is refused (the runtime sets the stage's outputs); the factory drives one repository a task works in; the factory's `x-ofs.tracker.url` is an https address with `{key}` exactly once, and its `x-ofs.taskTag` holds letters, digits and hyphens only | code | `x-ofs/deliver-on-scope-stage`, `x-ofs/deliver-with-run`, `x-ofs/deliver-with-review`, `x-ofs/deliver-with-output-schema`, `x-ofs/deliver-rework`, `x-ofs/deliver-sync`, `x-ofs/deliver-several-repositories`, `x-ofs/invalid-tracker`, `x-ofs/invalid-task-tag` |
| x-ofs | Criteria the factory proposes ([review.md](review.md#criteria-the-factory-proposes)): `x-ofs.request.criteria: proposed` and exactly one leaf stage of the root scope with `x-ofs.proposeCriteria` come together; its gate is a gate of that stage, unconditional, with `x-ofs.answers`, and `approve` lists allowed answers | code | `x-ofs/invalid-propose-criteria` |
| x-ofs | The policy of a gate ([autonomy.md](autonomy.md)): `x-ofs.autonomy` has a `judge`, only the facts and conditions that exist, and at least one vote; the judge is a scorer of the factory with exactly the labels `no-person` and `person` and a model; the gate approves neither a proof plan nor proposed criteria, and declares `x-ofs.rework` | schema, code | `schema/*` with a pointer under `/x-ofs/autonomy`, `x-ofs/invalid-autonomy` (post-expansion) |
| x-ofs | A read-only stage ([execution.md](execution.md)): `x-ofs.readOnly` is on a leaf stage an agent works, so neither on a stage that holds nested stages nor beside `x-ofs.run` — both run no turn to hold back; beside `x-ofs.review` or `x-ofs.deliver` it has no effect, which is a warning | code | `x-ofs/read-only-on-scope-stage`, `x-ofs/read-only-with-run`, `x-ofs/read-only-without-effect` |
| x-ofs | A setting that was removed ([removed.md](removed.md)): it is accepted for one version, and does nothing (warning) | code | `x-ofs/removed-setting` |
| x-ofs | Recorded decisions ([execution.md](execution.md#recorded-decisions)): `x-ofs.decisions` is on a leaf stage whose turn has outputs of its own, so neither on a stage that holds nested stages nor beside `x-ofs.run`, `x-ofs.review` or `x-ofs.deliver` | code | `x-ofs/decisions-misplaced` |
| x-ofs | The icon and the tint of a stage or a gate in the control room's Blueprint ([architecture.md](architecture.md#stage-icons-and-tints)): `x-ofs.ui` takes `icon` and `tint` only, each a name; a name that is not in the list is a warning, since how a stage is drawn stops no task | schema, code | `schema/*` with a pointer under `/x-ofs/ui`, `x-ofs/unknown-icon`, `x-ofs/unknown-tint` |
| x-ofs | The group a stage is drawn in ([architecture.md](architecture.md#groups-of-stages)): `x-ofs.group` is a text that is not blank, on a stage only | schema | `schema/type`, `schema/pattern` with a pointer to `/x-ofs/group`; `schema/unknown-property` anywhere else |
| x-ofs | The icon of a worker in the control room ([architecture.md](architecture.md#worker-icons)): a worker's `x-ofs.ui` takes `icon` only, the name of a worker icon or the path of an `.svg` or `.png` file in the worker's folder, of at most 256 KB; one that cannot be drawn is a warning | schema, code | `schema/*` with a pointer under `/x-ofs/ui`, `x-ofs/unknown-icon` |
| x-ofs | Documents a stage attaches ([execution.md](execution.md)): `x-ofs.documents` is on a leaf stage, worked by an agent or by a command (`x-ofs.run`), and not on a stage that holds nested stages; each entry's `path` is relative, with no `..` segment (the schema's pattern; the runtime checks the resolved path again when it reads the file, decision 268) | code | `x-ofs/documents-on-scope-stage` |
| x-ofs | Running a command again later ([execution.md](execution.md)): a `retry` in `x-ofs.run.exitCodes` and `x-ofs.run.retry` need each other; the interval is a whole number of seconds of at least 1; at least one of `maxRuns`, `timeoutSeconds` and `unchangedSeconds` ends the waiting, and `unchangedSeconds` is a whole number of seconds of at least 1 | code | `x-ofs/run-retry-code-without-settings`, `x-ofs/run-retry-without-code`, `x-ofs/run-retry-interval-too-short`, `x-ofs/run-retry-no-limit`, `x-ofs/run-retry-unchanged-not-positive` |
| x-ofs | Steps that run when a task ends ([execution.md](execution.md)): `x-ofs.finally` is on the blueprint and on no other `x-ofs` — not a stage, a gate, an edge, an MCP server entry, the factory, a worker, a scorer, a benchmark suite or a benchmark task; each step carries only `name`, `shell`, `command`, `cwd`, `timeoutSeconds` and `env`, has a `name`, a `shell` and a `command`, a name the same characters as a stage name (not `start`, `end` or `foreman` either) and no other step has, and no `{{` in `command` or `cwd`; its `env` follows a command stage's rules, and a referenced stage exists; a `cwd` that names the one repository's folder is not needed (warning) | code, schema | `x-ofs/step-cwd-not-needed`, `x-ofs/finally-not-on-blueprint`, `x-ofs/finally-unknown-key`, `x-ofs/finally-missing-field`, `x-ofs/finally-duplicate-name`, `x-ofs/finally-placeholder-in-command`, `x-ofs/run-invalid-env-reference`, `x-ofs/run-reserved-env-name`, `x-ofs/run-unknown-env-stage`, `schema/not` |
| x-ofs | Steps that run once before a task's first stage ([execution.md](execution.md)): `x-ofs.setup` follows every rule of `x-ofs.finally` above, with codes of its own, and its messages name the step | code, schema | `x-ofs/step-cwd-not-needed`, `x-ofs/setup-not-on-blueprint`, `x-ofs/setup-unknown-key`, `x-ofs/setup-missing-field`, `x-ofs/setup-duplicate-name`, `x-ofs/setup-placeholder-in-command`, `x-ofs/run-invalid-env-reference`, `x-ofs/run-reserved-env-name`, `x-ofs/run-unknown-env-stage`, `schema/not` |
| x-ofs | Edges decided by output or by a gate's answer ([execution.md](execution.md)): an edge's `x-ofs.when` takes `output`, `gate`, `of`, and exactly one of `equals` and `in` compared against JSON scalars; it reads an `output` or a `gate`, never both and never neither; it needs the `when` sentence beside it; `of` names a stage of the same scope; a `gate` is one that stage declares and the values compared are answers it declares; in one edge list every edge but at most the last carries a condition; `workUnchanged` is `true` beside an `output`, with no `of`, on an edge no earlier one hides; the output `delivered` of a stage that delivers is compared with `nothing` only | code | `x-ofs/when-work-unchanged`, `x-ofs/when-delivered`, `x-ofs/when-unknown-key`, `x-ofs/when-gate-or-output`, `x-ofs/when-one-of-equals-in`, `x-ofs/when-invalid-value`, `x-ofs/when-without-sentence`, `x-ofs/when-unknown-stage`, `x-ofs/when-unknown-gate`, `x-ofs/when-unknown-answer`, `x-ofs/when-mixed-list`, `x-ofs/when-answers-uncovered` |
| x-ofs | The gate at a visit limit ([execution.md](execution.md)): `x-ofs.atVisitLimit` takes `gate` and `accept` only, `gate: true` needs an `accept` target and `gate: false` refuses one, and `accept` is `end` or a stage of the limited stage's own scope and never that stage itself; no gate of a factory is named `visit-limit` or `run-to` | code, schema | `x-ofs/at-visit-limit-gate-accept`, `x-ofs/at-visit-limit-accept-unknown`, `x-ofs/at-visit-limit-accept-self`, `x-ofs/gate-name-reserved`, `schema/unknown-property` |
| x-ofs | Running to a checkpoint ([execution.md](execution.md#running-to-a-checkpoint)): each entry of `x-ofs.checkpoints` on the blueprint names a stage the blueprint has, and has a name of its own that is not `next` or `pull-request`; a gate's `x-ofs.preApprovable` is one of its `x-ofs.answers` and none of its `x-ofs.rework`, and is not on the gate of `x-ofs.proofPlan`, `x-ofs.proposeCriteria` or `x-ofs.proposeChange` | code, schema | `x-ofs/checkpoint-unknown-stage`, `x-ofs/checkpoint-name`, `gate/pre-approvable-answer`, `gate/pre-approvable-not-allowed`, `schema/required` |
| x-ofs | States of a task ([execution.md](execution.md#states-of-a-task)): each entry of the factory's `x-ofs.states` has a name of its own and at least one part; a stage it names is in the blueprint, one with several ways out says which of them count (`to`), and no stage and no mark is named twice | code, schema | `x-ofs/state-unknown-stage`, `x-ofs/state-ways`, `x-ofs/state-part-twice`, `x-ofs/state-empty`, `x-ofs/state-name` |
| x-ofs | Turn limits ([harness.md](harness.md)): `turn` takes `stallSeconds` and `maxSeconds` only, each key that is written holds a whole number of seconds of at least 60, and the `maxSeconds` in effect is not below the `stallSeconds` in effect | code | `x-ofs/unknown-turn-key`, `x-ofs/invalid-turn-seconds`, `x-ofs/turn-stall-too-short`, `x-ofs/turn-max-too-short`, `x-ofs/turn-max-below-stall` |
| x-ofs | Review policy ([review.md](review.md)): a worker's role is a role name and declared once; a review stage is a leaf, has no `outputSchema`, names an existing `author`, and is staffed by a worker with a role; its [rules file](review.md#your-own-rules) is there and reads as one; the risk rules match the schema | code, schema | `x-ofs/invalid-role`, `x-ofs/invalid-review`, `x-ofs/invalid-review-rules`, `x-ofs/review-without-role` |
| x-ofs | Posting a review on the pull request ([review.md](review.md)): `x-ofs.postReview` is on a review stage, and a stage that declares `x-ofs.deliver` can have run before that review stage along the blueprint's edges | code | `x-ofs/post-review-without-review`, `x-ofs/post-review-without-delivery` |
| x-ofs | Roles on some workers but not on all: the others run on the factory's own adapter and model, not on a machine's role mapping (runtime choice; warning, mixing is allowed) | code | `roles/partial` |
| x-ofs | Proof settings ([proof.md](proof.md)): the plan gate is a gate of the leaf stage, unconditional, with `x-ofs.answers`, and `approve` lists allowed answers; `evidence: collect` is on a leaf stage that is not the plan stage, some stage sets `proofPlan`, and the factory does not turn commits off | code | `proof/invalid-plan-gate`, `proof/invalid-evidence-stage` |
| x-ofs | Improve settings ([improve.md](improve.md)): `x-ofs.improve` matches the schema, and a `worker` or `maxTurns` in it is reported as unused; a scorer's `x-improve` is a boolean. Warp's `selfImprovement` key stays an unknown property of a scorer | schema, code | `schema/*` under `/x-ofs/improve`, `x-ofs/unused-improve-setting`, `x-ofs/invalid-x-improve`, `schema/unknown-property` |
| x-ofs | The stage that proposes a change ([improve.md](improve.md#the-stage-that-proposes)): `x-ofs.proposeChange` is on one leaf stage of the root scope at most, with its one unconditional gate, the answers `approve`, `send-back`, `reject`, an edge to itself and one to `end`, and no edge from another stage or `start` | code | `x-ofs/invalid-propose-change` |
| x-ofs | The stage that checks a merged change ([review.md](review.md#an-agent-that-checks-after-the-merge)): `x-ofs.checkMerged` is on one leaf stage of the root scope at most, which an agent works, without a gate or a setting that has it do something else, with one edge, to `end`, and no edge from another stage or `start` | code | `x-ofs/invalid-check-merged` |

## Diagnostic codes

The registry is [`src/load/codes.ts`](../src/load/codes.ts); `test/docs.test.ts` keeps this
table in sync with it. "Post-expansion" codes are produced by `checkEffective` on the
expanded graph.

| Code | Severity | Spec | Enforced by | Meaning |
| --- | --- | --- | --- | --- |
| `layout/missing-factory` | error | §2 | parser | No regular `factory.yaml` at the factory root. |
| `layout/missing-resource-file` | warning | §2 | parser | A resource directory (`workers/<name>/`, `automations/<name>/`, `scorers/<slug>/`, `benchmarks/<slug>/`) lacks its definition file; it is ignored. |
| `layout/unexpected-entry` | warning | §2 | parser | An entry in a resource folder does not match the layout (for example `runners/x.yml`); it is ignored. |
| `file/symlink` | error | §2 | parser | A symlink where a factory file or directory is expected. Symlinks are never followed (a warning inside `skills/` trees). |
| `file/not-a-file` | error | §2 | parser | A factory file path exists but is not a regular file. |
| `file/read-error` | error | §2 | parser | A factory file or directory could not be read. |
| `file/encoding` | error | §3 | parser | A factory file is not valid UTF-8. |
| `yaml/syntax` | error | §3 | parser | YAML syntax error. |
| `yaml/warning` | warning | §3 | parser | The YAML parser reported a warning (for example an unknown tag). |
| `yaml/duplicate-key` | error | §3 | parser | Duplicate mapping key. |
| `yaml/multiple-documents` | error | §3 | parser | A YAML file or frontmatter holds more than one document. |
| `yaml/not-mapping` | error | §3 | parser | The document is not a single mapping (empty YAML files included). |
| `yaml/unsupported-value` | error | §3 | parser | A value that has no JSON equivalent (binary, non-finite number, ...). |
| `frontmatter/missing-open` | error | §3 | parser | A Markdown resource file does not begin with a `---` fence. |
| `frontmatter/missing-close` | error | §3 | parser | A Markdown resource file has no closing `---` fence. |
| `schema/required` | error | §1, §5 | schema | A required property is missing. |
| `schema/unknown-property` | error | §1 | schema | A property that the schema does not define (and that is not `x-` prefixed). |
| `schema/forbidden-property` | error | §4, §5 | schema | A property that is not allowed in this combination (for example `worker` next to `extends`). |
| `schema/type` | error | §1, §5 | schema | Wrong JSON type. |
| `schema/const` | error | §1 | schema | Value must equal a constant (for example `schemaVersion: "0.2.0"`). |
| `schema/enum` | error | §5 | schema | Value is not one of the allowed values. |
| `schema/pattern` | error | §4.1, §5 | schema | String does not match the required pattern (blank strings, shared references, cron, commit SHAs, ...). |
| `schema/min-length` | error | §5 | schema | String is empty. |
| `schema/min-items` | error | §5 | schema | List is too short (for example an automation without triggers). |
| `schema/unique-items` | error | §5 | schema | List holds duplicate items. |
| `schema/min-properties` | error | §5.3 | schema | Map is empty (for example `stages: {}`). |
| `schema/minimum` | error | §5 | schema | Number below the allowed minimum. |
| `schema/maximum` | error | §5 | schema | Number above the allowed maximum. |
| `schema/one-of` | error | §4, §5 | schema | Value matches none, or more than one, of the allowed forms (for example a scorer with two targets). |
| `schema/any-of` | error | §4 | schema | Value matches none of the allowed forms (for example an empty `harness` override). |
| `schema/not` | error | §4, §5 | schema | A forbidden combination (for example `model` and `harness` together). |
| `schema/dependent-required` | error | §5.2 | schema | A property requires another one (`params` requires `extends`). |
| `schema/property-name` | error | §5.3 | schema | Invalid map key (for example a stage named `end` or containing `/`). |
| `x-ofs/duplicate-check-name` | error | x-ofs | code | Two `x-ofs.checks` entries of one stage or benchmark task share a name. |
| `x-ofs/invalid-output-schema` | error | x-ofs | code | `x-ofs.outputSchema` is not a valid JSON Schema 2020-12 document. |
| `x-ofs/checks-on-scope-stage` | error | x-ofs | code (post-expansion) | `x-ofs.checks` on a stage that holds nested stages: only a leaf stage runs checks, so they would never run. Declare them on a stage inside the scope. |
| `x-ofs/run-on-scope-stage` | error | x-ofs | code | `x-ofs.run` on a stage that holds nested stages: only a leaf stage does work of its own. Declare the command on a stage inside the scope. |
| `x-ofs/run-with-checks` | error | x-ofs | code | `x-ofs.run` next to `x-ofs.checks`: a command stage is its own check, and a command that fails fails the task. |
| `x-ofs/run-with-review` | error | x-ofs | code | `x-ofs.run` next to `x-ofs.review`: a review stage is an agent turn. |
| `x-ofs/run-with-evidence` | error | x-ofs | code | `x-ofs.run` next to `x-ofs.evidence`: evidence is collected after a stage an agent worked. |
| `x-ofs/run-with-turn` | error | x-ofs | code | `x-ofs.run` next to `x-ofs.turn`: a command stage runs no turn; its limit is `x-ofs.run.timeoutSeconds`. |
| `x-ofs/run-placeholder-in-command` | error | x-ofs | code | `{{` in `x-ofs.run.command` or `x-ofs.run.cwd`. A value of the task reaches the command as a variable (`x-ofs.run.env`), never as text. |
| `x-ofs/run-invalid-env-reference` | error | x-ofs | code | An `x-ofs.run.env`, `x-ofs.finally[].env` or `x-ofs.setup[].env` value holds `{{` but is not exactly one of `{{task.id}}`, `{{task.branch}}`, `{{task.target}}` and `{{outputs.<stage>.<key>}}`, written with no spaces inside the braces. |
| `x-ofs/run-reserved-env-name` | error | x-ofs | code | An `x-ofs.run.env` entry names a variable the runtime sets for every command stage (`OFS_TASK_ID`, `OFS_STAGE`, `OFS_TASK_BRANCH`, `OFS_OUTPUTS_FILE`, `OFS_VISIT_STARTED_AT`, `OFS_STAGE_TIMEOUT_SECONDS`, `OFS_SCRATCH`, `OFS_TASK_BASE`, `OFS_UNITS`), or an `x-ofs.finally[].env` or `x-ofs.setup[].env` entry one it sets for every step (`OFS_TASK_ID`, `OFS_TASK_BRANCH`, `OFS_TASK_STATUS`, `OFS_TASK_REASON`), or either names `OFS_HOME` or the agent-session marker. They add variables; they cannot replace these, and the runtime's values win whatever a graph says. |
| `x-ofs/run-unknown-env-stage` | error | x-ofs | code (post-expansion) | An `x-ofs.run.env`, `x-ofs.finally[].env` or `x-ofs.setup[].env` value reads `{{outputs.<stage>.<key>}}` of a stage the blueprint does not have. |
| `x-ofs/at-visit-limit-gate-accept` | error | x-ofs | code | `x-ofs.atVisitLimit`: `gate: true` without an `accept` target, or an `accept` target beside `gate: false`. The gate offers the answer `accept`, so the forward edge it takes has to be named; naming it is enough to open the gate. |
| `x-ofs/at-visit-limit-accept-unknown` | error | x-ofs | code (post-expansion) | `x-ofs.atVisitLimit.accept` is neither `end` nor a stage of the limited stage's own scope: the runtime takes it as an edge of that scope. |
| `x-ofs/at-visit-limit-accept-self` | error | x-ofs | code (post-expansion) | `x-ofs.atVisitLimit.accept` is the limited stage itself: accepting would enter the stage that just reached its limit. |
| `x-ofs/gate-name-reserved` | error | x-ofs | code (post-expansion) | A gate named `visit-limit` or `run-to`: those names belong to the gates the runtime opens at a stage's visit limit and where a task has run as far as an answer said, and an edge condition could not tell the two apart. |
| `x-ofs/checkpoint-unknown-stage` | error | x-ofs | code (post-expansion) | An entry of `x-ofs.checkpoints` names a stage the blueprint does not have. |
| `x-ofs/checkpoint-name` | error | x-ofs | code (post-expansion) | Two entries of `x-ofs.checkpoints` share a name, or one is named `next` or `pull-request`: those are targets every factory has. |
| `x-ofs/state-unknown-stage` | error | x-ofs | code (post-expansion) | A state of `x-ofs.states` names a stage the blueprint does not have. |
| `x-ofs/state-ways` | error | x-ofs | code (post-expansion) | A state of `x-ofs.states` names a stage with several ways out and not which of them say that its work is good, or names a way the stage does not have. |
| `x-ofs/state-part-twice` | error | x-ofs | code (post-expansion) | A stage or a mark is named twice in `x-ofs.states`, in two states or in one: each belongs to one state. |
| `x-ofs/state-empty` | error | x-ofs | code (post-expansion) | A state of `x-ofs.states` names no stage and no mark. |
| `x-ofs/state-name` | error | x-ofs | code (post-expansion) | Two states of `x-ofs.states` share a name. |
| `gate/pre-approvable-answer` | error | x-ofs | code (post-expansion) | `x-ofs.preApprovable` of a gate is not one of the gate's `x-ofs.answers`, or is one of its `x-ofs.rework`: it is the answer an earlier approval gives there, and an approval sends nothing back. |
| `gate/pre-approvable-not-allowed` | error | x-ofs | code (post-expansion) | `x-ofs.preApprovable` on the gate of `x-ofs.proofPlan`, `x-ofs.proposeCriteria` or `x-ofs.proposeChange`: its answer approves what the stage just wrote, which nobody could have read when the earlier approval was given. |
| `x-ofs/deliver-on-scope-stage` | error | x-ofs | code | `x-ofs.deliver` on a stage that holds nested stages: only a leaf stage does work of its own, so nothing would ever be delivered. |
| `x-ofs/deliver-with-run` | error | x-ofs | code | `x-ofs.deliver` next to `x-ofs.run`: a command stage runs no turn, so nothing supplies the words of the pull request's description. |
| `x-ofs/deliver-with-review` | error | x-ofs | code | `x-ofs.deliver` next to `x-ofs.review`: both set the stage's output schema, and a review stage may not change files. |
| `x-ofs/deliver-with-output-schema` | error | x-ofs | code | `x-ofs.deliver` next to `x-ofs.outputSchema`: the runtime sets the outputs of a delivering stage (the title, the summary, the approach and the key functions). |
| `x-ofs/deliver-rework` | error | x-ofs | code (post-expansion) | Delivery rework needs stage checks or `sync`, and a writable sibling agent stage. |
| `x-ofs/deliver-sync` | error | x-ofs | code (post-expansion) | `x-ofs.deliver.sync` needs `x-ofs.deliver.rework`: a conflict of the merge goes back to that stage. |
| `x-ofs/deliver-several-repositories` | error | x-ofs | code (post-expansion) | A factory whose task workspace holds several repositories declares `x-ofs.deliver`: this patch delivers one repository per task. |
| `x-ofs/invalid-tracker` | error | x-ofs | code | `x-ofs.tracker.url` cannot hold a ticket key: it is not an https address, or it does not hold `{key}` exactly once. |
| `x-ofs/invalid-task-tag` | error | x-ofs | code | `x-ofs.taskTag` is empty, is no text, or holds anything but letters, digits and hyphens. |
| `x-ofs/invalid-propose-change` | error | x-ofs | code (post-expansion) | `x-ofs.proposeChange` is on more than one stage or on one that is not a leaf stage of the root scope an agent works; or the stage has `session: fresh`, another gate, a conditional gate, other `x-ofs.answers` than `approve`, `send-back`, `reject`, or edges that do not send `send-back` to itself and the rest to `end`; or another stage or the start leads to it. |
| `x-ofs/invalid-check-merged` | error | x-ofs | code (post-expansion) | `x-ofs.checkMerged` is on more than one stage or on one that is not a leaf stage of the root scope an agent works; or the stage has a gate, another setting of `x-ofs` than `maxAttempts`, `maxVisits`, `turn`, `session` and `ui`, or other edges than one to `end`; or another stage or the start leads to it. |
| `x-ofs/invalid-propose-criteria` | error | x-ofs | code (post-expansion) | `x-ofs.proposeCriteria` is not on exactly one leaf stage of the root scope that an agent works, in a factory that says `x-ofs.request.criteria: proposed` (and the other way round); or it names a gate the stage does not declare, a gate that is conditional (`when`, `x-ofs.openIf`) or has no `x-ofs.answers`; or `approve` lists an answer the gate does not allow. |
| `x-ofs/invalid-autonomy` | error | x-ofs | code (post-expansion) | `x-ofs.autonomy` names a `judge` that is not a scorer of the factory, whose labels are not exactly `no-person` and `person`, or that has no model; or it is on a gate that approves a proof plan or proposed criteria, where there is no change to judge, or on one that declares no `x-ofs.rework`, without which a person's answer cannot be compared with it. |
| `x-ofs/read-only-on-scope-stage` | error | x-ofs | code | `x-ofs.readOnly` on a stage that holds nested stages: such a stage runs no turn of its own, so the setting would hold nothing back. |
| `x-ofs/read-only-with-run` | error | x-ofs | code | `x-ofs.readOnly` next to `x-ofs.run`: a command stage runs no turn, and a command is the factory author's own. |
| `x-ofs/read-only-without-effect` | warning | x-ofs | code (post-expansion) | `x-ofs.readOnly` next to `x-ofs.review` or `x-ofs.deliver`: such a stage's turn may not change files whatever the setting says, so it has no effect there. |
| `x-ofs/removed-setting` | warning | x-ofs | code (post-expansion) | A setting that was removed and does nothing now ([removed.md](removed.md)). It is accepted for one version. |
| `x-ofs/decisions-misplaced` | error | x-ofs | code | `x-ofs.decisions` on a stage that holds nested stages, or next to `x-ofs.run`, `x-ofs.review` or `x-ofs.deliver`: only the turn of a leaf stage with outputs of its own can record decisions. |
| `x-ofs/unknown-icon` | warning | x-ofs | code | `x-ofs.ui.icon` names an icon the control room does not have. The stage or gate is drawn with the icon it would have without the key; nothing a task does changes. Of a worker: the name is no icon of a worker, or the picture it names cannot be shown (not in the worker's folder, no `.svg` or `.png`, or too large), and the worker has the robot. |
| `x-ofs/unknown-tint` | warning | x-ofs | code | `x-ofs.ui.tint` names a tint the control room does not have. The stage or gate is drawn with the tint it would have without the key. |
| `x-ofs/documents-on-scope-stage` | error | x-ofs | code | `x-ofs.documents` on a stage that holds nested stages: the runtime reads the files when a leaf stage's checks pass. |
| `x-ofs/run-retry-without-code` | error | x-ofs | code | `x-ofs.run.retry` on a stage whose `x-ofs.run.exitCodes` maps nothing to `retry`: nothing would ever be run again. |
| `x-ofs/run-retry-code-without-settings` | error | x-ofs | code | `x-ofs.run.exitCodes` maps a code (or `default`) to `retry` without `x-ofs.run.retry`: there is no interval and no limit. |
| `x-ofs/run-retry-interval-too-short` | error | x-ofs | code | `x-ofs.run.retry.intervalSeconds` is not a whole number of seconds of at least 1. |
| `x-ofs/run-retry-no-limit` | error | x-ofs | code | `x-ofs.run.retry` names none of `maxRuns`, `timeoutSeconds` and `unchangedSeconds`, so the waiting would never end. |
| `x-ofs/run-retry-unchanged-not-positive` | error | x-ofs | code | `x-ofs.run.retry.unchangedSeconds` is not a whole number of seconds of at least 1. |
| `x-ofs/finally-not-on-blueprint` | error | x-ofs | code | `x-ofs.finally` on any other `x-ofs`: a stage, a gate, an edge, an MCP server entry, the factory, a worker, a scorer, a benchmark suite or a benchmark task. The steps run when the task reaches an end, whatever stage it was in, so they are declared once, on the blueprint. |
| `x-ofs/finally-unknown-key` | error | x-ofs | code | A key of an `x-ofs.finally` step other than `name`, `shell`, `command`, `cwd`, `timeoutSeconds` and `env`. |
| `x-ofs/finally-missing-field` | error | x-ofs | code | An `x-ofs.finally` step without a `name`, a `shell` or a `command`. |
| `x-ofs/finally-duplicate-name` | error | x-ofs | code | Two steps of `x-ofs.finally` share a name; the log names the step that ran. |
| `x-ofs/finally-placeholder-in-command` | error | x-ofs | code | `{{` in the `command` or `cwd` of an `x-ofs.finally` step. A value of the task reaches it as a variable (the step's `env`), never as text. |
| `x-ofs/setup-not-on-blueprint` | error | x-ofs | code | `x-ofs.setup` on any other `x-ofs`, in the places `x-ofs/finally-not-on-blueprint` names. The steps run once for the whole task, before its first stage, so they are declared once, on the blueprint. |
| `x-ofs/setup-unknown-key` | error | x-ofs | code | A key of an `x-ofs.setup` step other than `name`, `shell`, `command`, `cwd`, `timeoutSeconds` and `env`. The message names the step. |
| `x-ofs/setup-missing-field` | error | x-ofs | code | An `x-ofs.setup` step without a `name`, a `shell` or a `command`. The message names the step, or gives its position when it has no name. |
| `x-ofs/setup-duplicate-name` | error | x-ofs | code | Two steps of `x-ofs.setup` share a name; the log names the step that ran. |
| `x-ofs/setup-placeholder-in-command` | error | x-ofs | code | `{{` in the `command` or `cwd` of an `x-ofs.setup` step. A value of the task reaches it as a variable (the step's `env`), never as text. |
| `x-ofs/step-cwd-not-needed` | warning | x-ofs | code (post-expansion) | The `cwd` of an `x-ofs.setup` or `x-ofs.finally` step is the folder of the factory's one repository. A step starts there without it ([execution.md](execution.md#steps-that-run-when-the-task-ends-x-ofsfinally)), so the line can go. |
| `x-ofs/when-unknown-key` | error | x-ofs | code | A key under an edge's `x-ofs.when` other than `output`, `gate`, `of`, `equals`, `in` and `workUnchanged`. |
| `x-ofs/when-work-unchanged` | error | x-ofs | code | `workUnchanged` in an edge's `x-ofs.when` is not `true`, stands without an `output` or beside a `gate` or an `of`, or is on an edge never reached because an edge before it takes the same value. The message names the edge. |
| `x-ofs/when-delivered` | error | x-ofs | code (post-expansion) | An edge's `x-ofs.when` reads the output `delivered` of a stage that delivers and compares it with something other than `nothing`, the one value the runtime writes there ([delivery.md](delivery.md#nothing-to-deliver)): the edge could never be followed. The message names the edge. |
| `x-ofs/when-gate-or-output` | error | x-ofs | code | An edge's `x-ofs.when` reads both an `output` and a `gate`, or neither: a condition reads one of the two. |
| `x-ofs/when-one-of-equals-in` | error | x-ofs | code | An edge's `x-ofs.when` sets both `equals` and `in`, or neither. |
| `x-ofs/when-invalid-value` | error | x-ofs | code | An edge's `x-ofs.when` compares against something that is not a JSON scalar, or its `in` list is empty. |
| `x-ofs/when-without-sentence` | error | x-ofs | code | An edge with `x-ofs.when` has no `when` sentence beside it (the vendored schema asks for one too, so this comes with `schema/required`). |
| `x-ofs/when-mixed-list` | error | x-ofs | code | One edge list where an edge other than the last carries no `x-ofs.when` while another does: a list is followed by the runtime or by the foreman, never half each. The last edge may carry none; it is the one the runtime takes when no condition held (322). |
| `x-ofs/when-unknown-stage` | error | x-ofs | code (post-expansion) | An edge's `x-ofs.when.of` is not a stage of the scope the edge is in; an edge of a scope's `start` must name one, because it leaves no stage. |
| `x-ofs/when-unknown-gate` | error | x-ofs | code (post-expansion) | An edge's `x-ofs.when.gate` is not a gate the stage it reads declares. |
| `x-ofs/when-unknown-answer` | error | x-ofs | code (post-expansion) | An edge's `x-ofs.when` compares a gate against a value that is not one of the answers the gate declares (`x-ofs.answers`). Checked only for a gate that declares answers. |
| `x-ofs/when-answers-uncovered` | warning | x-ofs | code (post-expansion) | An edge list decides on a gate but no condition covers every answer the gate declares (those in its `x-ofs.cancel` need none), and no edge of the list carries no condition: an uncovered answer would fail the task. A warning, because a factory may mean the task to fail on it (323). |
| `gate/openif-with-when` | error | x-ofs | code (post-expansion) | A gate declares both `when` and `x-ofs.openIf`. |
| `gate/rework-unknown-answer` | error | x-ofs | code (post-expansion) | A gate's `x-ofs.rework` names an answer the gate does not declare in `x-ofs.answers` (a gate that declares none has no answer to name). |
| `gate/cancel-answer` | error | x-ofs | code (post-expansion) | A gate's `x-ofs.cancel` names an answer the gate does not declare in `x-ofs.answers`, or one its `x-ofs.rework` names too. |
| `x-ofs/invalid-role` | error | x-ofs | code (post-expansion) | A worker's `x-role` is not a role name (letters, digits, `-`, `_`), or `x-role` and `x-ofs.role` name different roles. |
| `x-ofs/old-role` | warning | x-ofs | code (post-expansion) | A worker's role has an old spelling: `x-ofs.role` for `x-role`, or the name `worker` for `implementer`. It means the same for one version, and the message says what to write. |
| `x-ofs/review-without-role` | error | x-ofs | code (post-expansion) | A review stage (`x-ofs.review`) is staffed by a worker that declares no role (`x-role`). |
| `roles/partial` | warning | x-ofs | code (post-expansion) | Some workers declare a role (`x-role`) and others do not; the others run on the adapter and model the factory files give them, not on a machine's role mapping. The message names those workers and what each runs on. Mixing is allowed, so this is a warning. |
| `x-ofs/invalid-review` | error | x-ofs | code (post-expansion) | `x-ofs.review` on a nested scope stage, next to `x-ofs.outputSchema` (a review stage has a fixed result schema), or with an `author` that is not a worker. |
| `x-ofs/invalid-review-rules` | error | x-ofs | code (post-expansion) | The rules file `x-ofs.review.rules` names does not exist or is outside the factory; or its front matter has no list `sendsBack`, another key, or an entry without `name` and `means`, with a name listed twice, one that is not letters, digits, `-` and `_`, or `none`, which marks a note. |
| `x-ofs/post-review-without-review` | error | x-ofs | code (post-expansion) | `x-ofs.postReview` on a stage that is not a review stage: only a review has a verdict and findings to post. |
| `x-ofs/post-review-without-delivery` | error | x-ofs | code (post-expansion) | `x-ofs.postReview` in a factory where no stage that declares `x-ofs.deliver` can have run before that review stage: a review is posted on the task's pull request, so one has to exist. |
| `proof/invalid-plan-gate` | error | x-ofs | code (post-expansion) | `x-ofs.proofPlan` is on a nested scope, names a gate the stage does not declare, or a gate that is conditional (`when`, `x-ofs.openIf`) or has no `x-ofs.answers`; or `approve` lists an answer the gate does not allow. |
| `proof/invalid-evidence-stage` | error | x-ofs | code (post-expansion) | `x-ofs.evidence: collect` is on a nested scope, on the plan stage itself, in a blueprint with no `x-ofs.proofPlan` stage, or in a factory with `x-ofs.defaults.commit: off`. |
| `x-ofs/unknown-turn-key` | error | x-ofs | code | A key under `x-ofs.turn` (or `x-ofs.defaults.turn`) other than `stallSeconds` and `maxSeconds`. |
| `x-ofs/invalid-turn-seconds` | error | x-ofs | code | A limit under `turn` is not a whole number of seconds (a fraction, a string, a boolean, or the key written with no value at all: only leaving the key out inherits). |
| `x-ofs/turn-stall-too-short` | error | x-ofs | code | `turn.stallSeconds` is under 60: under a minute of silence, a working agent looks stalled. |
| `x-ofs/turn-max-too-short` | error | x-ofs | code | `turn.maxSeconds` is under 60. |
| `x-ofs/turn-max-below-stall` | error | x-ofs | code (post-expansion) | The `maxSeconds` in effect is below the `stallSeconds` in effect, so the hard limit would always cut the turn first. Either value may be the stage's own or the factory's default: a stage that raises only its `stallSeconds` above an inherited `maxSeconds` is reported too, on the `stallSeconds` it wrote. |
| `x-ofs/invalid-x-improve` | error | x-ofs | code | A scorer's `x-improve` is not `true` or `false`. |
| `x-ofs/unused-improve-setting` | warning | x-ofs | code (post-expansion) | `x-ofs.improve.worker` or `x-ofs.improve.maxTurns`, which do nothing: the stage with `x-ofs.proposeChange` names its worker and its limits. |
| `hooks/invalid-repository-path` | error | §4 | code | With `repository`, `path` must be relative, use `/` separators and contain no `..` segment. |
| `hooks/path-not-absolute` | error | §4 | code | Without `repository`, `path` must be absolute. |
| `hooks/unknown-repository` | error | §4 | code | A hook `repository` does not match a repository attached to the factory. |
| `hooks/ambiguous-repository` | error | §4 | code | A hook `repository` matches several repositories; declare `codeForge`. |
| `extends/unresolved` | error | §4.1 | code | No configured component source holds the referenced shared component (or no source is configured). |
| `extends/source-unavailable` | error | §4.1 | code | A component source needed for a reference cannot be read or fetched (and has no cached copy). |
| `extends/source-refresh-failed` | warning | §4.1 | code | Refreshing a git source failed; the cached copy was used. |
| `extends/invalid-selector` | error | §4.1 | code | The `@<selector>` of a reference is not an exact version, a semver range or `latest`. |
| `extends/no-matching-version` | error | §4.1 | code | No available version of the component satisfies the selector. |
| `extends/invalid-component` | error | §4.1 | code | A component file cannot be used (unparsable, no valid `version`, malformed parameter tags, a maintenance line with the wrong major, a duplicate version, a malformed graph). |
| `extends/version-conflict` | error | §4.1 | code | One shared worker resolves to two different versions in the same factory; effective worker ids are versionless. |
| `extends/cycle` | error | §5.3 | code | A chain of `extends` references leads back to a blueprint already being expanded. |
| `extends/name-collision` | error | §5.3 | code | A stage supplied by an import has the same name as a local stage or a stage of another import. |
| `extends/unknown-parameter` | error | §4.1, §5.2, §5.3 | code | A `params` entry names a parameter the prompt does not declare. |
| `extends/unsupported-value` | error | §4.1, §5.2, §5.3 | code | A parameter value is not supported (a value that is not a choice arm, or text for a choice). |
| `extends/unknown-stage` | error | §5.3 | code | A customisation (`params`, `staffing`, `gateOverrides`) names a stage the import does not supply, or `params` names a stage without a prompt. |
| `extends/unknown-gate` | error | §5.3 | code | A gate override patches or removes a gate the stage does not have. |
| `extends/invalid-gate-override` | error | §5.3 | code | A gate override adds a gate without both `prompt` and `outputs`. |
| `extends/unknown-worker` | error | §5.3 | code | A `workers` replacement names a shared worker the import does not use, or a local worker that does not exist. |
| `extends/replacement-mismatch` | error | §5.3 | code | A `workers` replacement names a local worker that does not extend that shared worker. |
| `extends/replacement-version` | error | §5.3 | code | A `workers` replacement names a local worker whose selector does not accept the version the import selected. |
| `factory/repository-missing-forge` | error | §5.1 | code | Several `codeForges` are listed but a repository omits `codeForge`. |
| `factory/unknown-forge` | warning | §5.1 | code | A repository names a `codeForge` that `codeForges` does not list. |
| `factory/duplicate-repository` | error | §5.1 | code | Two repository entries name the same owner, name and forge. |
| `repos/unknown-required-repo` | error | §5.1 | code | A `requiredRepos` entry matches no repository in `factory.yaml`. |
| `repos/ambiguous-required-repo` | error | §5.1 | code | A `requiredRepos` entry matches repositories on several forges; declare `codeForge`. |
| `workers/none` | error | §5.2 | code (post-expansion) | The factory has no effective worker. |
| `workers/no-foreman` | error | §5.2 | code (post-expansion) | No effective worker has `workerRole: foreman`. |
| `workers/multiple-foremen` | error | §5.2 | code (post-expansion) | More than one effective worker has `workerRole: foreman`. |
| `workers/unknown-spawner` | error | §5.2 | code | A `spawnableBy` name is not a directory under `workers/`. |
| `workers/spawnable-by-with-blueprint` | error | §5.2 | code | `spawnableBy` is declared while `factory.yaml` has a `blueprint`. |
| `runner/not-found` | error | §5.2 | code | A `runner` reference has no `runners/<name>.yaml`. |
| `blueprint/prompt-file-missing` | error | §5.3 | code | `prompt.file` does not exist or is not a regular file. |
| `blueprint/prompt-file-outside-root` | error | §5.3 | code | `prompt.file` is absolute or points outside the factory root. |
| `blueprint/root-not-foreman` | error | §5.3 | code (post-expansion) | The root scope worker is not the factory foreman. |
| `blueprint/unknown-worker` | error | §5.3 | code (post-expansion) | A scope or stage `worker` is not an effective worker. |
| `blueprint/duplicate-stage-name` | error | §5.3 | code (post-expansion) | A stage name is used more than once across the blueprint. |
| `blueprint/invalid-stage-name` | error | §5.3 | code (post-expansion) | A stage name is empty, contains `/`, or is `start`, `end` or `foreman` (expanded graphs; inline graphs fail the schema first). |
| `blueprint/start-to-end` | error | §5.3 | code (post-expansion) | `start.to` targets `end`. |
| `blueprint/unknown-target` | error | §5.3 | code (post-expansion) | An edge targets a stage that does not exist anywhere in the blueprint. |
| `blueprint/target-not-sibling` | error | §5.3 | code (post-expansion) | An edge targets a stage of another scope. |
| `blueprint/end-unreachable` | error | §5.3 | code (post-expansion) | `end` cannot be reached from `start` in a scope. |
| `blueprint/containment-cycle` | error | §5.3 | code (post-expansion) | Worker containment across nested scopes is cyclic. |
| `blueprint/foreman-in-nested-scope` | error | §5.3 | code (post-expansion) | The root foreman staffs a stage inside a nested scope. |
| `automations/unknown-worker` | error | §5.4 | code | The target `worker` is not a directory under `workers/`. |
| `automations/stage-without-blueprint` | error | §5.4 | code | The automation targets a `stage` but the factory has no blueprint. |
| `automations/unknown-stage` | error | §5.4 | code (post-expansion) | The target `stage` is not a stage of the expanded blueprint. |
| `automations/multiple-unnamed-schedules` | error | §5.4 | code | More than one inline schedule omits `name`. |
| `automations/duplicate-schedule-name` | error | §5.4 | code | Two inline schedules of one automation share a `name`. |
| `automations/poll-cron-unreadable` | error | §5.4 | code | An automation with `x-ofs.poll` has a schedule `cron` this runtime cannot read: not five fields of numbers, `*`, lists, ranges and steps, and not `@hourly`, `@daily` or `@weekly`; or one no date matches. |
| `automations/schedule-cron-unreadable` | warning | §5.4 | code | An automation without `x-ofs.poll` has a schedule `cron` this runtime cannot read (as for `automations/poll-cron-unreadable`). None of its schedules start a task; a person can still run it. |
| `automations/poll-claim-not-command` | error | §5.4 | code | `x-ofs.poll.claim` is not a command or `{ run, leaseSeconds }`: the command is blank or missing, or `leaseSeconds` is not a whole number of at least 60. |
| `automations/poll-without-command` | error | §5.4 | code | `x-ofs.poll` has nothing to list items from: `run` is missing or blank, and there is no `watch` and no `landed`. |
| `automations/poll-without-schedule` | error | §5.4 | code | An automation with `x-ofs.poll` has no trigger with `provider: schedule`, so it would never be polled. |
| `automations/unknown-loop` | error | §5.4 | code | `x-ofs.loop` is not `self-improvement` or `qa`. |
| `automations/poll-run-and-watch` | error | §5.4 | code | `x-ofs.poll` has more than one of `run`, `watch` and `landed`; its items come from exactly one of them. |
| `automations/landed-without-stage` | error | §5.4 | code (post-expansion) | `x-ofs.poll.landed` in a factory without a stage that sets `x-ofs.checkMerged`: there is nothing that could check a merged change. |
| `automations/watch-not-one` | error | §5.4 | code | `x-ofs.poll.watch` has both `problems` and `grades`, or neither; it counts exactly one of them. |
| `automations/watch-with-claim` | error | §5.4 | code | `x-ofs.poll` has `claim` beside `watch` or `landed`: what they find is in the factory's own log, so there is no source to claim it in. |
| `automations/watch-unknown-problem` | error | §5.4 | code | `x-ofs.poll.watch.problems` is neither `any` nor a signal of the factory's log (docs/improve.md, "Signals"). A plugin's signal cannot be watched. |
| `automations/watch-unknown-scorer` | error | §5.4 | code | `x-ofs.poll.watch.grades` is not a directory under `scorers/`. |
| `automations/watch-unknown-stage` | error | §5.4 | code (post-expansion) | `x-ofs.poll.watch.at` is not a stage of the expanded blueprint, or, with `grades`, not a stage the scorer grades. |
| `automations/unknown-setting` | warning | x-ofs | code | The `x-ofs` of an automation holds a key other than `poll` and `loop`, the ones this runtime reads: it does nothing. |
| `webhooks/invalid-header-name` | error | §5.6 | code | `deliveryIdHeader` is not a valid HTTP header name. |
| `webhooks/credential-header` | error | §5.6 | code | `deliveryIdHeader` names a credential-bearing header (`Authorization`, `Cookie`, `X-Api-Key`, ...). A warning when the name only looks like one (contains `token`, `secret`, `auth`, ...). |
| `scorers/empty-rubric` | error | §5.7 | code | The scorer body (rubric) is empty. |
| `scorers/duplicate-name` | error | §5.7 | code | Two scorers share a `name`. |
| `scorers/duplicate-label` | error | §5.7 | code | Two labels share a `value`. |
| `scorers/no-passing-label` | error | §5.7 | code | No label has `score >= passingScore`. |
| `scorers/no-failing-label` | error | §5.7 | code | No label has `score < passingScore`. |
| `scorers/unknown-worker` | error | §5.7 | code | A `workers` entry is not a directory under `workers/`. |
| `scorers/stage-without-blueprint` | error | §5.7 | code | The scorer targets `stages` but the factory has no blueprint. |
| `scorers/unknown-stage` | error | §5.7 | code (post-expansion) | A `stages` entry is not a stage of the expanded blueprint. |
| `benchmarks/duplicate-suite-name` | error | §5.8 | code | Two suites share a `name`. |
| `benchmarks/unknown-worker` | error | §5.8 | code | The suite `worker` is not a directory under `workers/`. |
| `benchmarks/stage-without-blueprint` | error | §5.8 | code | The suite targets a `stage` but the factory has no blueprint. |
| `benchmarks/unknown-stage` | error | §5.8 | code (post-expansion) | The suite `stage` is not a stage of the expanded blueprint. |
| `benchmarks/missing-task-file` | error | §5.8 | code | A slug in `tasks` has no `tasks/<slug>.yaml`. |
| `benchmarks/unlisted-task-file` | error | §5.8 | code | A `tasks/<slug>.yaml` file is not listed in `tasks`. |
| `benchmarks/unknown-configuration-worker` | error | §5.8 | code | A configuration overrides a worker that is not a directory under `workers/`. |
| `benchmarks/duplicate-configuration-name` | error | §5.8 | code | Two configurations of one suite share a `name`. |

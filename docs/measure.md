# Scorers and benchmarks

`src/measure` scores finished tasks with the factory's scorers and runs benchmark suites
that compare configurations. The contract is SPEC §4 (the scorer chain), §5.7 and §5.8;
this page describes what the runtime does with it. Every choice the spec leaves open is
marked **Choice**.

| File | What it does |
| --- | --- |
| `scorers.ts` | The effective scorer (`scorerDefaults` -> scorer), the rubric digest, sampling, the judge worker |
| `judge.ts` | The judge turn loop (label validation, bounded re-asks) and its events |
| `evidence.ts` | What a scorer's judge reads: the request, the acceptance criteria, the change, what the target's agents said, and the checks |
| `code.ts` | The change of a task, and the copy of its code a scorer's judge works in |
| `judge-model.ts` | Which model judges for a scorer that names none |
| `judge-reads.ts` | The version of what a scorer's judge reads, a part of the rubric digest |
| `score.ts` | `scoreTask` |
| `agreement.ts` | Human-label agreement, Cohen's kappa, the validation status |
| `suite.ts` | Suites, tasks, configurations, the worker-target blueprint |
| `trial-workspace.ts` | A detached git worktree per trial at the pinned commit |
| `trial.ts`, `benchmarks.ts` | One trial; `runBenchmark` |
| `no-work.ts` | A trial or a configuration that measured nothing because the provider refused |
| `report.ts` | The report (JSON and Markdown) |
| `paths.ts` | Where measurements live |
| `deps.ts` | `MeasureDeps`, the seam between the CLI commands and the runtime assembly |

## Scorers

### The effective scorer

The chain is `factory.yaml` `scorerDefaults` -> `scorers/<slug>/scorer.md`. An omitted field
inherits; `null` on `model` or `runner` inherits; `secrets` and `mcpServers` replace the
inherited value. A scorer never inherits `model` from `workerDefaults`.

The judge runs on a synthetic worker `scorer:<slug>` with the scorer's `secrets` and
`mcpServers`. Its system prompt is fixed: it judges the work itself, takes what an agent says of
its own work as a claim to check, answers with one label and must not change anything.

### Which model judges

A scorer that names a `model`, itself or through `scorerDefaults`, is judged by that model on the
default harness type (`claude-code` unless the runtime assembly says otherwise).

For a scorer that names none, the runtime takes the most independent model this machine has set up
for a role, by the rule a reviewer is chosen by ([`review.md`](review.md)): first a model of
another company than the one that did the work, then another model of the same company, then the
same model. The models are those of the machine's role mappings, with their candidates and
escalations and at the reasoning level set there, and the defaults of the roles nobody mapped. Of
two equally independent ones the first is taken, and the reviewer's come first. The model that did
the work is always one of them, so there is always a judge, also on a machine with one sign-in.
The runtime does not try beforehand whether a model answers: one that is set up and does not work
fails the scoring.

The model that did the work is the one of the target's turn that made its last commit, else of its
last turn; for a target that only reviewed or reported, the one that did the task's work. The
score records which of the three the judge was (`independence`: `different-family`,
`different-model` or `same-model-new-session`), also for a scorer that names its model;
`ofs score` prints it, and the control room's read of the scorers passes it on.

`x-ofs` on a scorer (validated by the loader):

```yaml
x-ofs:
  validation:
    minSamples: 20       # default 20
    minAgreement: 0.8    # default 0.8
  maxAttempts: 2         # re-asks after an invalid label (default: the factory's maxAttempts, 3)
```

### Scoring a task

`scoreTask({ factory, store, taskId, driver, scorer?, ignoreSampling?, force? })`, or
`ofs score <task> [--scorer <name>]`. The task is named by its id or by a ticket key only one task
of the factory carries ([`cli.md`](cli.md#naming-a-task-by-its-ticket-key)); `--task <task>` names
it instead of the argument, for the one key this command reads as its own subcommand
(`agreement`).

- Only a task that has **completed or failed** is scored (**Choice:** a failed task can be
  judged too; a queued, running or waiting task cannot).
- Targets: one score per target the task touched. `workers: [a, b]` gives a score for each
  listed worker that had a turn in the task; `stages: [s]` for each listed stage the task
  entered (a nested scope stage includes the stages inside it); `scopeMode: task` one score
  for the whole task. A scorer whose targets the task never touched gives no result.
- The evidence is the work itself, what its agents said of it and the checks
  ([below](#what-the-judge-reads)).
- The judge gets the rubric (the scorer's Markdown body), the labels with their scores and
  descriptions, the evidence, and must end with
  ````text
  ```ofs-result
  { "label": "<one of the labels>", "reason": "..." }
  ```
  ````
  A missing block or a label the scorer does not define is rejected (`score.rejected`) and the
  judge is asked again in the same conversation, at most `maxAttempts` more times; then
  `score.failed` and no score. A judge turn that throws after earlier ones returned (the agent
  exited on a re-ask) records those turns and `score.failed` before the error goes on, so their
  replies, cost and reasoning effort stay in the log (decision 408). The judge's session
  is recorded as it opens (`session.configured`), with the effort its agent reported.
- The judge works in a copy of the code ([below](#the-copy-of-the-code)), or in an empty
  directory when there is none, and in a new conversation key per judgement, so a re-score never
  sees an earlier verdict.
- The label's score decides pass (`score >= passingScore`). The result is `score.recorded` in
  the task's log, with the rubric digest and `validated`.
- A target already scored under the current rubric is not judged again (`already-scored`)
  unless `force`.

**Sampling.** A task is sampled when a hash of the scorer slug and the task id falls below
`samplingRate` percent, so a re-run samples the same tasks, and `0` samples none.
**Choice:** sampling applies to automatic scoring (no scorer named). Naming a scorer
(`--scorer`) is an explicit request and scores regardless; `--ignore-sampling` scores every
scorer regardless.

### What the judge reads

- The task's request and its acceptance criteria.
- **The change**: the diff of the whole task, from where its branch began to its last commit,
  measured and cut as a review's is ([`review.md`](review.md)); the text says what was cut.
- **The code**: the files as they were at that commit.
- What the target's agents replied and the outputs they gave, long texts cut in the middle.
- Every check of the target, with its result and output.

**No other verdict on the work is given**, because a judge that knows the work was approved or
shipped leans towards a pass. Left out are the gates with their questions and answers, what was
said in the stages that review, deliver or run a command, the turns that chose the next stage,
earlier scores and the task's final status. What an agent said after the work was decided on is
left out too: whatever follows the first gate answer, review or delivery after the turn that made
the last commit, such as a closing report. In a task without a commit it is whatever follows the
last gate answer, review or delivery, also when that was work. The runtime's prompts to the agents
are left out whole, because they repeat reviews and gate answers. Environment values are never
given; the runtime does not log them.

- This holds for every target. A scorer whose workers or stages only review or deliver, or only
  report after that point, is given the request, the criteria, the change, the code and the
  target's checks, and nothing they said: it scores the work and cannot score a review.
- **Limit:** the words of the agents that did the work are not searched. One that writes "the
  review approved this" in a reply before that point is read as it wrote it.

#### The copy of the code

The judge works in a folder of its own under the factory's state folder, `judge/code-<pid>-…`:
plain files written out of git's objects, with no `.git` and nothing registered in the repository.
Several repositories are side by side in it. A judge's turn may only read and search inside that
folder ([`harness.md`](harness.md)): changes, commands and every path outside it, also through a
link, are refused. The runtime can refuse only what an agent asks for; an adapter that does not
ask is held by its own sandbox alone. The copy is removed after the score, also when the judge
fails. One that a killed `ofs score` left is removed by the next one of that factory.

The commits come from the task's log. They are looked for in the task's worktree, then in the
checkout this machine maps for the repository. A task that has no repository, or whose commits are
in neither, is judged on the rest: the judge is told that the code cannot be read, and the score
says why (`code: { given: false, reason }`), as `ofs score` does. Otherwise the score names the
commits (`code: { given: true, commits }`).

### Unvalidated until validated

An LLM judge is a measurement only after it agrees with human labels. Until then every score
carries `validated: false`, and every report prints "unvalidated" next to it. The control room's
**Scorers** page (`ofs ui`, [ui/scorers.md](ui/scorers.md)) shows the same thing: each scorer with the state its
agreement record gives it, its pass rate and its last verdicts, each marked unvalidated until the
record passes.

To validate a scorer:

1. Score at least `minSamples` tasks with it.
2. Label the same tasks yourself, in a YAML or JSON file mapping task ids to labels. When a
   task has several scores of the scorer (several workers or stages), use `<task>/<target>`:

   ```yaml
   t-k3m9qa: solid
   t-p7wd2c: wrong
   t-x4hn8s/implementer: unverified
   ```

3. Run `ofs score agreement <scorer> --labels <file>`.

The command compares your labels with the judge's latest labels **made under the current
rubric**, and stores `n`, the agreement rate, Cohen's kappa (null when undefined: no pairs,
or chance agreement of 1), the thresholds, the pairs and the unmatched keys in
`$OFS_HOME/factories/<id>/scorers/<slug>/agreement.json`. The scorer is validated when
`n >= minSamples` and `agreement >= minAgreement`. A label the scorer does not define is an
error. Kappa is reported, not used as a threshold.

#### Labelling one sample at a time

The control room's Scorers page has a **label walk** for each scorer
([`ui/scorers.md`](ui/scorers.md#the-label-walk)): it shows one scored sample with what the judge
was shown except the change and the code, takes the person's label, and only then says what the judge said. Each label is written
at once to `$OFS_HOME/factories/<id>/scorers/<slug>/labels.json`:

```json
{
  "schemaVersion": 1,
  "slug": "pr-quality",
  "rubricDigest": "…",
  "labels": {
    "t-k3m9qa/implementer": { "label": "solid", "actor": { "kind": "person", "name": "sam", "via": "control-room" }, "channel": "control-room", "at": "2026-03-01T10:00:00.000Z" }
  }
}
```

A key is always `<task>/<target>`; the target of a score of the whole task is `task`. The walk is
the samples the validation needs (`minSamples`), half of them ones the judge failed and half ones
it passed where there are that many, in an order that is fixed for the scorer and is not the order
of time. A sample is the latest verdict of the scorer for that task and target under the current
rubric. Once `minSamples` are labelled, each further label writes the agreement record from all
of them, as `ofs score agreement` would from a file with the same labels; before that no record is
written, so a scorer is not marked "not validated" for a walk that is half done. A changed rubric
starts the labels again: a file for another digest reads as empty. Only a person labels
(`labelSample` in `src/runtime/label.ts` refuses inside an agent's session), and there is no
command for one label: at a terminal, `ofs score agreement --labels <file>` takes them all.

The rubric digest is a sha256 of the Markdown body, the labels (value, score, description) and the
version of what the judge reads (`JUDGE_READS`). Editing the scorer, or a runtime that gives its
judges something else to read, invalidates the record (the status says so) and old judge labels no
longer count: score again and label again. The record also names that version (`judgeReads`), so
that the control room, which compares records only, says the same.

## Benchmarks

`runBenchmark({ factory, suite, store, driverFor, judgeDriver?, checkouts, configurations?, tasks?, trials? })`,
or `ofs bench <suite> [--configuration <name>...] [--task <slug>...] [--trials N] [--json] [--out <file.md>]`.

For each configuration (one implicit `default` configuration when the suite declares none) x
each task x N trials (default 1), in order:

1. **Workspace.** From `startingRepoRefs`: a detached git worktree at the pinned 40-hex
   commit, made from the local checkout the machine config maps for `owner/name`. Several refs
   give one worktree per repository in a folder named after it; no refs give an empty
   directory. An unmapped repository, a checkout that is not a git repository, or a commit
   that is not in the checkout makes that trial an `error` that did not run; the run goes on.
   The worktree is removed (`git worktree remove --force`) after the trial, and the trial's
   [scratch folder](execution.md#the-scratch-folder-of-a-task) with it, unless
   `--keep-workspaces`.
2. **Configuration.** A copy of the effective factory with the configuration's per-worker
   overrides, by the rules of the worker cascade: `model: <id>` selects `<id>` on the default
   harness type and replaces the harness; `harness` overrides the inherited harness field by
   field.
3. **Run.** The target decides what runs:
   - `worker`: the task prompt is the request of a one-stage blueprint (stage `benchmark`)
     staffed by that worker: one stage turn with the usual result protocol and re-ask bound.
   - `stage`: a task created at that stage (`entryStage`) with the task prompt as the request.
     Its checks, output schema and gates apply; the task completes when the stage is done
     (after its checks and gates, before its edges; executor option `stopAfterStage`). A scope
     stage runs its whole nested scope.
   - `scopeMode: task`: the whole blueprint.

   A benchmark cannot wait for a human. A gate that opens is answered from the task's
   `x-ofs.gateAnswers` (by gate name, or `<stage>/<gate>`), through `answerGate` as
   `benchmark-script` on channel `benchmark` (a `gate.answered` event like any other). A
   string answer is the choice when the gate declares `x-ofs.answers`, else the text. A gate
   with no scripted answer ends the trial as `needs_human` and the trial's task is cancelled.
4. **Outcome, in code.** The task's `x-ofs.checks` run in the trial workspace after the run
   (also after a run that failed, since the workspace is what counts). All exit 0: `pass`;
   any other: `fail`. Without checks the outcome is `judge-only`. What the agent claims
   counts for nothing. A trial that measured nothing because the provider or the configuration
   refused is an error that did not run instead (see below); its checks do not decide anything.
5. **Judge, separately.** The built-in correctness judge (labels `pass` / `fail`) reads the
   task, its `successCriteria`, the check results, the diff against the starting commit, the
   returned result and the agent's last reply. Its model is the suite's
   `correctnessScorer.model`, else `scorerDefaults.model`; without one, or without a judge
   driver, the verdict is "not run". It never changes the outcome and is always unvalidated.

Each trial records: outcome and reason, check results, judge verdict, duration of the agent
run, agent turns, tokens and cost where the adapter reports them (judge usage is kept apart),
starting and final commits and whether the tree changed, scripted gate answers, errors.

`x-ofs` on a benchmark task (validated by the loader):

```yaml
x-ofs:
  checks:
    - name: tests
      run: node --test tasks/fix-median/median.test.mjs
      timeoutSeconds: 120
  gateAnswers:
    plan_approval: approve          # a choice (the gate has x-ofs.answers)
    review/risky_change:            # <stage>/<gate>
      text: Proceed; the migration is reversible.
```

### A configuration that could not run

An agent whose model id the account cannot use, or whose provider refuses the request, often
answers the turn instead of failing it: the reply is the provider's error (`{"error": {"code":
"model_not_found", ...}}`, an HTTP status line), the runtime finds no `ofs-result` block, asks
again to the attempt bound, and the checks then run on a worktree nobody touched. Counting that
as a failed attempt of the task would say "this model failed the tasks", which is not what
happened. **Choice:** such a trial is an **error of the configuration that did not run**, not a
`fail`: outcome `error` with `ran: false`, reported as `error, not run (<reason>)`, kept out of
the code and judge pass rates and out of the duration, token and cost figures.

The rule reads only what the adapter reports, never the prose of a reply. A trial **measured
nothing** when, over all its agent turns, there was no tool call, no readable `ofs-result` block
and no change in the workspace (`work` in the trial record holds those counts). On top of that,
one of two things must hold:

1. **Per trial:** every turn of it carried an adapter error — a stop reason that is not an end of
   the turn by the agent itself, or a reply that is one JSON document with a top-level `error`
   field. `end_turn`, `max_tokens`, `max_turn_requests` and `cancelled` are ends by the agent:
   the model answered, even cut short or stopped, so they are no signal. `refusal` and anything
   else the adapter sends (`error`, `api_error`, ...) are. The trial is not run; its checks and
   the judge are skipped, so nothing is spent on it. How long the turns took does not matter
   here: the adapter said it was an error, so a slow one is an error too.
2. **Per configuration:** every trial of every task of that configuration measured nothing and
   its turns ended at once (mean agent turn under 15 s, `FAST_TURN_MS`). This covers an adapter
   that reports a plain `end_turn` with an error line as prose: there is no signal of its own
   there, so speed is what separates a provider that answered at once from a model that worked
   and gave nothing. It is decided after the last trial of the configuration, from the trials
   together: the live lines of `ofs bench` and the trial's own `bench.trial.ended` event can
   still say `fail` where the report says not run.

Both are deliberately narrow, so a real failure stays a failure:

- A configuration where one trial made a tool call, returned a result block or changed a file is
  a configuration that ran: its other trials keep their outcomes, including a trial that did
  nothing (that is a model that answered badly, not a provider that refused).
- An agent that answers "I cannot do this" with a result block, one that works and fails the
  checks, and one whose turn ran out of tokens or turn requests, are all a `fail`.
- The limits of rule 2, the one that works without a signal of its own: a configuration whose
  turns all gave nothing but took 15 s or more each is reported as failures, and a configuration
  that really is broken enough to do nothing on every task, fast, is reported as not run even
  though the model answered. The 15 s bound is a guess about speed and nothing more; it does not
  apply to rule 1. The reason is always printed, so a reader can tell which happened.

`ofs bench` exits **1** when a configuration did not run (no trial of it ran and at least one
was an error), and names it on stderr; the report says it in the configuration table
(`not run`), in a line under the table and in `--json` (`summary[].notRunReason`).

### Isolation

**Choice:** trials are tasks in a separate store area, `$OFS_HOME/factories/<id>/bench/`
(its own `state.db`, blobs and workspaces; `Store.open(factory, { area: 'bench' })`). They
never appear in the factory's task list or gate inbox. Their logs hold the usual events plus
`bench.check.ran`, the judge's `score.*` events and `bench.trial.ended`.

### The report

Written to `$OFS_HOME/factories/<id>/bench/runs/<run-id>/report.json` and `report.md`, and
printed. `ofs bench report <run-id>` prints it again.

- Per configuration: the code pass rate (`pass / (pass + fail)`, with the denominator; trials
  without code checks are left out), the judge pass rate (marked unvalidated), the mean
  duration of the runs, tokens in / out and cost (summed over the trials that reported them;
  "not reported" otherwise; "(k of n trials)" when only some did), and the other outcomes.
- Per task: one row per configuration and trial with outcome, checks, judge verdict,
  duration, tokens and cost.
- Anything that did not run says so with the reason: `not run (filtered: ...)` for filtered
  configurations or tasks, `error, not run (...)` for setup errors and for a configuration the
  provider refused (above). A configuration where nothing ran shows `not run` instead of a pass
  rate, and the reason stands under the table.
- The judge's own usage is one line under the tables, never in the configuration figures.

The control room reads the same `report.json` and shows a run as a table of configuration by task,
with a chart of cost against pass rate ([ui/benchmarks.md](ui/benchmarks.md)). It never runs a
suite.

## The fixture

`examples/bench/make-repo.mjs <dir>` (Node 24 and git, no dependencies) creates a small git
repository with a fixed author, committer, dates and time zone, and without the machine's git
configuration, so its commits have the same SHAs everywhere. One commit per exercise:

| Task | Starts with | Outcome checks |
| --- | --- | --- |
| `fix-median` | a bug: `median` of an even-length list; a failing `node --test` test | the test file, plus hidden cases run inline |
| `add-word-count` | a test for a `countWords` function that does not exist | the test file, plus hidden cases |
| `extract-discount` | duplicated discount arithmetic; passing tests | the test file, plus a check that `applyDiscount` is exported and correct |

The hidden cases mean an agent cannot pass by editing the test file. `examples/bench/factory/`
is a factory (foreman and `implementer`) with the suite `fixture`: target worker
`implementer`, configurations `haiku` (`claude-haiku-4-5`) and `sonnet` (the Claude adapter's
`sonnet` alias), tasks pinned to the fixture's SHAs under `example/ofs-bench-fixture`,
and a scorer `change-quality`. To run it, create the repository, map `example/ofs-bench-fixture`
to it in the machine config's repository -> checkout map, and run the suite:

```sh
node examples/bench/make-repo.mjs ~/bench/ofs-bench-fixture
ofs bench fixture --factory examples/bench/factory
```

Model ids differ between accounts and change over time. If a configuration's model is not
available, its trials are reported as not run with the adapter's or the provider's message (see
"A configuration that could not run"), `ofs bench` exits 1, and the other configurations still
run; edit the suite's `configurations` to models your agent offers.

`test/measure/fixture.test.ts` checks that the script reproduces the pinned SHAs.

## CLI wiring

`src/cli/commands/score.ts` and `bench.ts` depend only on the `MeasureDeps` interface
(`src/measure/deps.ts`); their work is in `src/cli/actions/`, loaded when the command runs, and
the runtime's own deps are assembled then too (`src/cli/measure-deps.ts`, decision 371).
`src/runtime/measure.ts` implements it from the machine config and the registry: the factory is chosen as every other command chooses it, the repository -> checkout
map comes from `config.yaml`, and judges and trials get their own agent drivers with the
factory's adapters and permission policy. Tests pass their own `MeasureDeps` to
`createScoreCommand(deps)` and `createBenchCommand(deps)`.

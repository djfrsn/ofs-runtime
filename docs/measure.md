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
| `trust.ts` | The rule that validates a scorer, over counts alone |
| `agreement.ts` | Human-label agreement, Cohen's kappa, the agreement record, the validation status |
| `labels.ts`, `label-write.ts` | A person's labels, which samples a label walk asks for, and the write of both records |
| `repeat.ts` | `ofs score repeat`: ten tasks judged a second time |
| `last.ts` | `ofs score last`: which tasks are the last finished ones whose change can be read |
| `standing.ts`, `scorer-facts.ts` | What may be said of a scorer at any time: its state, tasks graded, cost, labels done |
| `veil.ts` | Takes the grades of a scorer that is not validated out of what a reader of the log gets |
| `suite.ts` | Suites, tasks, configurations, the worker-target blueprint |
| `trial.ts`, `bench-work.ts` | One trial; what the trials of a run share, and the report at its end |
| `bench-plan.ts`, `bench-run.ts`, `bench-estimate.ts` | How large a run must be; the state of a queued run from its events; what is left of it by earlier trials |
| `benchmarks.ts` | `runBenchmark`: a suite in this process, one trial after another, for tests and fixtures |
| `trial-workspace.ts`, `trial-git.ts` | A copy of the starting commits, each a repository of its own |
| `trial-setup.ts` | The factory's setup in a copy |
| `trial-request.ts` | What the agent is told; the repository's own pages among its tool calls |
| `trial-drive.ts` | The agent's run: scripted gate answers, the time limit |
| `trial-change.ts` | The agent's change as patches, and patches put into a copy |
| `trial-exam.ts` | The exam's files, and the grade of a change in a fresh copy |
| `trial-judge.ts` | The correctness judge |
| `trial-talk.ts`, `trial-facts.ts`, `trial-keep.ts` | What a trial keeps: the conversation, how it was run, the files |
| `candidate.ts`, `candidate-write.ts` | A benchmark task from a finished task, and its files in the suite |
| `real-change.ts`, `task-names.ts` | The change a task was made from; the names its exam needs and only that change has |
| `task-check.ts`, `task-read.ts`, `task-state.ts` | The checks code decides; the model that compares request and exam; how a task stands |
| `trial-judge-again.ts` | The verdict a judge at its usage limit could not give |
| `no-work.ts` | A trial or a configuration that measured nothing because the provider refused |
| `report.ts`, `report-notes.ts`, `report-files.ts`, `report-grades.ts` | The report (JSON and Markdown); what it says after the tables; its two files; reading one of an earlier version without its judge's grades |
| `verdict.ts`, `verdict-types.ts` | [The verdict](#the-verdict) of a run, from its report; what it holds |
| `verdict-cells.ts`, `verdict-draws.ts` | Which trials count, and what became of the others; the drawn tasks and the ranges |
| `verdict-recommend.ts`, `verdict-words.ts`, `verdict-markdown.ts` | Which configuration is named for what; how a number is written; the verdict in `report.md` |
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

### The built-in scorer, `quality`

`examples/sample-factory`, which a new factory is copied from, has one scorer that fits any factory:
[`scorers/quality/scorer.md`](../examples/sample-factory/scorers/quality/scorer.md). It asks whether
the change does what was asked, of the whole task:

| Label | Score | When |
| --- | --- | --- |
| `meets the request` | 1 | the code for each thing that was asked is there and does it |
| `cannot tell` | 0.5 | nothing is seen to be missing, and there is not enough to be sure |
| `misses something` | 0 | something that was asked is missing, wrong or partly done |

The passing score is 0.8, so `cannot tell` does not pass. It is a file as every other scorer: edit
its rubric to what your team means. A changed rubric needs labels of its own
([below](#when-a-scorer-is-validated)).

- It names no model, so the most independent one judges ([below](#which-model-judges)).
- Its `samplingRate` is 0: it judges only when a person asks, with `ofs score <task>` (every scorer
  of the factory), `ofs score <task> --scorer quality` or `ofs score last 10 quality`.
- **A factory without it** gets a line in `ofs doctor` with the command that copies the file. The
  doctor writes nothing.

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
    minSamples: 20       # labels needed; default 20
    minAgreement: 0.8    # agreement needed on the tasks the judge failed; default 0.8
  maxAttempts: 2         # re-asks after an invalid label (default: the factory's maxAttempts, 3)
```

### Scoring a task

`scoreTask({ factory, store, taskId, driver, scorer?, ignoreSampling?, force? })`, or
`ofs score <task> [--scorer <name>]`. The task is named by its id or by a ticket key only one task
of the factory carries ([`cli.md`](cli.md#naming-a-task-by-its-ticket-key)). A task
whose key this command reads as its own subcommand (`list`, `agreement`, `repeat`, `last`) is named
by its id.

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
**Choice:** sampling applies to automatic scoring. A task or a scorer a person names is an explicit
request and is scored regardless, so `ofs score` never leaves a scorer out. Nothing
scores a finished task by itself today.

### Scoring several at once

`ofs score last <n> <scorer>` scores the last `n` finished tasks, the newest end first. It takes the
completed and failed tasks that the scorer applies to and whose change can still be read: a task that
changed nothing, or whose commits are gone, is passed over and counted. Before the first call it says
how many judge calls that is and what one cost on average so far, or that this is not known yet:

```console
$ ofs score last 10 quality
quality: 10 judge calls for 10 finished tasks (more when an answer has to be asked for again)
  passed over, because they changed nothing or it cannot be read any more: 2
So far: cost $0.0600, $0.0200 on average over 3 judge calls
```

It does not ask whether to go on. A task that is scored under the current rubric counts among the
`n` and is not judged again. Each score is written down as it is made, so after a stop the same
command makes the calls that are left, as long as no other task has finished since.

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

### When a scorer is validated

An LLM judge is a measurement only after it agrees with a person. Nearly all finished work is
good, so a judge that always answers "pass" agrees nearly always: what counts are the tasks it
**failed**. A scorer is validated when all three hold:

- a person gave at least `minSamples` labels;
- at least 10 of them are on tasks the judge failed (**Choice:** a fixed number, no setting);
- on at least `minAgreement` of those the person agrees.

The person **agrees** when their label is on the same side of the passing score as the judge's.
Agreement on the tasks the judge passed is computed and shown, and decides nothing. How often the
person chose the very same label, and Cohen's kappa, are reported only.

The status always has the count beside the word, and says what is missing
(`6 more labels needed on tasks the judge failed (4 of 10)`):

```console
$ ofs score list
pr-quality (PR quality): validated, you agree on 8 of 10 tasks the judge failed and on 10 of 10 it passed
  the same label twice on 9 of 10 tasks
  34 tasks graded, cost $0.8800, $0.0200 on average over 44 judge calls, 20 of 20 labels done
```

Trust is in one judge, and ends when that judge changes. The status then says which of these
changed since the record was made:

- the rubric or the labels, or what a judge reads (below);
- the passing score;
- **the model**. The record names each model that judged, with its count. A scorer that names its
  model needs a record on that model alone. For one whose model the runtime picks for each task,
  the scorer is not validated while its newest verdict is of a model the record does not have.

A single grade made under another rubric, or by a model the record does not name, is a grade of a
scorer that is not validated, also while the scorer is. A record from before this rule validates
nothing, and the status says so; the labels of a walk are kept, so `ofs score agreement <scorer>`
makes the record again from them. Those that only ever stood in a file are given again with
`--labels`.

To validate a scorer, label its tasks in [the control room](#labelling-one-sample-at-a-time), or
at a terminal:

1. Score at least `minSamples` tasks with it.
2. Label the same tasks yourself, in a YAML or JSON file mapping task ids to labels. When a
   task has several scores of the scorer (several workers or stages), use `<task>/<target>`:

   ```yaml
   t-k3m9qa: solid
   t-p7wd2c: wrong
   t-x4hn8s/implementer: unverified
   ```

3. Run `ofs score agreement <scorer> --labels <file>`.

The command adds the file's labels to those there are, the file's winning where both have one, and
compares all of them with the judge's latest labels **of the judge as it is now** (the current
rubric, and the model the scorer names). It stores `n`, the counts on failed and on passed tasks,
the models, the share of the very same label, Cohen's kappa (null when undefined: no pairs, or
chance agreement of 1), the thresholds, the pairs and the unmatched keys in
`$OFS_HOME/factories/<id>/scorers/<slug>/agreement.json`. A label the scorer does not define is an
error, and then nothing is written. While the scorer is not validated the output has the counts
and not the pairs, which name the judge's label of each task.

**Later labels count.** A label given after the walk, in the control room or from a file, goes to
the same record. A scorer whose agreement falls under the limit that way is not validated any more.

### Hidden until validated

A grade nobody has checked leans on whoever reads it, and most of all on the person who labels.
While a scorer is not validated, its labels, scores, reasons and pass rate are in no output of the
runtime: `ofs score`, `ofs log`, `ofs show`, `ofs improve`, the MCP tools, the published events and
every answer of the control room's server. They are taken out before the answer is sent, not on
the page. In their place are what may be known at any time: that the task was graded, why the
grade is hidden, how many tasks the scorer graded, what that cost, and how many labels are done.

```console
$ ofs score t-k3m9qa
t-k3m9qa:
PR quality on worker implementer: graded; the grade is hidden until the scorer is validated
  not validated: no agreement record yet
  3 tasks graded, cost $0.0600, $0.0200 on average over 3 judge calls, 0 of 20 labels done
```

- The state is decided on each reading, from the scorer's file, its record and the log; not from
  the `validated` an event or a record carries. A scorer that loses its trust has its grades
  hidden again, the earlier ones too. A scorer the factory's files do not have, or files that
  cannot be read, hide the grades as well.
- **The event log stays complete.** What a reader gets is a copy of the event with `hidden` in
  the place of the grade, and the judge's reply, which holds it, replaced by a notice.
  Whoever opens the files in `$OFS_HOME` reads everything.
- Whether a judge gave a valid label is not hidden: `score.failed` says so, without what the
  judge answered.
- A benchmark's built-in judge has no record and is never validated: a report says how many trials
  it graded.
- In self-improvement a failing score counts only while its scorer is validated
  ([`improve.md`](improve.md#judges)).

### The same label twice

A judge that answers differently the second time has a rubric that does not tell it what to answer,
and labels given to it are wasted. `ofs score repeat <scorer>` judges ten scored tasks a second
time, the newest ones, each in a new conversation and by the model that judged it the first time,
and records how often the label was the same:

```console
$ ofs score repeat pr-quality
PR quality: 10 judge calls (more when an answer has to be asked for again). So far: cost $0.2400, $0.0200 on average over 12 judge calls
the same label twice on 9 of 10 tasks
```

It says how many calls it makes and what the scorer's calls cost so far before it makes the first.
Under 8 of 10 the scorer's status says that the rubric is unclear and should be changed before
anybody labels. It is a measurement and stops nothing: it changes neither the scores nor whether
the scorer is validated. Each call is written down as it is made (`score.repeated`), so a run that
was stopped goes on where it was when the command is given again; after a whole one the command
starts a new one. A judge that gives no valid label leaves the run open for that task, and the
command exits 1. A scorer with fewer than ten scored tasks is refused before any call.

### What a scorer costs

`ofs score list` and the Scorers page give for each scorer the sum of its judge's calls and the
average of one, in dollars: every call under any rubric, with those of a second judgement and those
whose answer was refused. A call whose adapter reported no cost is counted apart, never as zero.

### Labelling one sample at a time

The control room's Scorers page has a **label walk** for each scorer
([`ui/scorers.md`](ui/scorers.md#the-label-walk)): it shows one scored sample with what the judge
was shown except the change and the code, and takes the person's label. What the judge said comes
**after the last label of the walk**, for all of them at once: told after each, it would lean on
the next answer. Each label is written at once to
`$OFS_HOME/factories/<id>/scorers/<slug>/labels.json`:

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
the samples the validation needs (`minSamples`, and at least twenty), half of them ones the judge
failed and half ones it passed where there are that many, in an order that is fixed for the scorer
and is not the order of time. A sample is the latest verdict of the judge as it is now for that
task and target. When a full walk held fewer than ten failed tasks, failed ones scored since are
asked for later, with as many passed ones, so that being asked again does not say what the judge
said.

With the last label the agreement record is written from all of them, as `ofs score agreement`
would write it, and the answer to that label has the judge's verdicts. They are given once: a
reload of the page does not say them again. Before that the walk says neither the scorer's state nor
a count by verdict, since what moves with one label tells what the judge said, and no record is
written. A scorer that is validated already is walked the same way, but its record is written with
each label, so that any of them can end its trust. When the walk is over any other sample may be
labelled too, and each such label writes the record again and is answered with the verdicts.

A walk is not over while the scorer has fewer verdicts than `minSamples`: when every one has a label
the walk waits, goes on with the tasks scored next, and says nothing of the verdicts until then.
Else each task scored after that would be a walk of one, answered with its verdict at once.

A changed rubric starts the labels again: a file for another digest reads as empty. Only a person
labels (`labelSample` in `src/runtime/label.ts` refuses inside an agent's session), and there is no
command for one label: at a terminal, `ofs score agreement --labels <file>` takes them all.

The rubric digest is a sha256 of the Markdown body, the labels (value, score, description) and the
version of what the judge reads (`JUDGE_READS`). Editing the scorer, or a runtime that gives its
judges something else to read, invalidates the record (the status says so) and old judge labels no
longer count: score again and label again. The record also names that version (`judgeReads`), so
that the control room, which compares records only, says the same.

## Benchmarks

A person queues a run with `ofs bench <suite>` ([cli.md](cli.md)) or through the control room's
server, and `ofs start` runs it.

### A queued run

**The plan.** Queueing writes down what the run does: its name, the suite with the sha256 of its
manifest, the tasks, the configurations, the trials, the commit the factory is read from and who
asked. The run follows it, whatever changes in the files meanwhile: the factory and its suite are
read at that commit. The commit is the present one, or the head of a branch the person names
(`--branch`). So the factory must be in a git repository, and a folder with changes that are in no
commit is refused. Not part of the plan is the machine: the models its config gives the roles, its
adapters and its checkouts are read when a runner takes the run up.

**Who and how large.** Only a person starts, hurries or cancels a run: it costs hours of agent
time. An agent's session, a delegate and an automation are refused on every way in, and the MCP
server has no tool for it. A run has at least **20 tasks and 3 trials**; a smaller one is refused
with that reason, since it cannot tell a better configuration from chance. The exception is a
**try-out**: one configuration and one trial for each task, of as many tasks as you like. It compares
nothing and names no winner, and its record and report say "try-out". A comparison takes only tasks
that [passed every check](#checking-a-task) and names the ones it leaves out, with the reason; when
fewer than 20 remain it is refused.

**Where trials run.** The runner starts trials side by side, in the run slots that real tasks leave
free; the limit of the machine (`limits.parallelRuns`) and the factory's share, or its own number, count both. A trial
takes a slot only when no real task waits for one it could have, so the next slot that comes free
goes to the real task. A factory can keep slots for benchmarks
([`queue.md`](queue.md#pauses-and-slots)): as many trials as those take the next free slots before its queued tasks, also while the factory of their run is still being read. A run that a person starts **now** (`--now`, `ofs bench now <run>`) asks
before the tasks that wait. Nothing that runs is stopped for either. Runs are served in the order
they were queued: while one waits for slots, a later one starts no trial, unless the first waits only
for its own factory's share and the later one is of another factory. A run of a factory that
[has no slot left](queue.md#pauses-and-slots) holds back no other, and `ofs bench show` says that it waits for that. A run whose factory is still
being read counts as one that waits. A later run that has nothing left to start still gets its report.

**Compared alike.** The configurations of a run do the same task and trial number at the same time.
The next group starts when there is a slot for each of its configurations. When none of the run's
trials is running, or the run goes "now", it starts with the slots there are, and the rest of the
group follows first.

**A stop, a crash, a limit.** A trial is recorded when it ends. When the runner stops, a trial under
way is cut before its next step; when it is killed, the next runner finds the trial without its end.
Either way finished trials stay, and the cut one is kept as `not-run` with `cut: true`, counted as
not run, and run again under a new number. A trial that had written its record before the crash
counts as ended. When an agent is at its usage limit its trial is cut the same way and the run
waits, as a task does: when the time has come one trial tries, and the others follow it. A run whose
factory cannot be used is tried again after a minute. `ofs bench show` says why a run waits.

A limit of the judge's agent cuts nothing: the trial keeps its checks, and its verdict is open. The
other trials go on. When the time has come the judge is asked again, about one trial first, from what
the trial kept; its agent does not run again. The report waits for the open verdicts. A cancelled run
ends without them.

**A cost nobody knows.** The cost of a trial is recorded at its end, so the cost of one whose runner
was killed is lost. `ofs bench show`, the server's read of the run and the report say of how many
trials that is, and their figures are without it.

**Cancel.** `ofs bench cancel <run>`: running trials finish, nothing new starts, the results stay, and
the report is marked incomplete with the number of trials that did not run. A run without a trial
is over at once, without a report.

**How it stands.** `queued`, `running`, `cancelling`, `cancelled`, `succeeded`, or `failed` when a
configuration [measured nothing](#a-configuration-that-could-not-run). All of it is read from the
run's [events](events.md#benchmark-runs), in the factory's benchmark store under the run's id. The
control room's server gives it at `GET /api/bench-run?run=<run-id>`.

**The estimate** of what is left is, for each configuration, the mean cost and time of its earlier
trials on the suite, times its trials that are left. The time is agent time, not time on the clock.
A configuration without an earlier trial that reported a cost has no number: it is named, and comes
on top.

### A task from finished work

`ofs bench candidate <task> <suite>` writes a finished task of the factory into a suite as a benchmark
task. It reads the task's log and git, and asks no forge and no model. The suite's folder with its
`suite.yaml` has to be there. It works on the files in the factory's own folder; a person looks at
them and commits them.

| In the task's file | From |
| --- | --- |
| `startingRepoRefs` | the commit before the one that landed the change, or the task's own base when its commits were taken as they are |
| `prompt`, `successCriteria` | the request as it was written, with the acceptance criteria. The grades of a scorer, which the request of [a proposal](improve.md) can quote, are left out, and the command says so |
| `examFiles` | the [test files](review.md) that landed with the change, under `exams/<task id>` |
| `checks` | the commands of the approved proof plan that run those tests. Without such a plan, the task's own checks that passed |
| `otherTests` | with a proof plan, the task's other checks that passed: the repository's other tests |
| `names` | the names the exam uses and only the real change has, each with where it is |
| `origin` | the task, the real change and who wrote it: the model of the task, or a person when a person finished it |

**The names** are found by their text, in no language's own way: words of the exam that the change
added outside its tests and that stand nowhere in the starting commit, and new files the exam names.
A trial's agent is given the list. Edit it in the file: a word can be there by chance, and one with a
common name can be missed.

The task has to have worked in one repository, and its log has to name the commit that landed the
change: the factory landed it or noticed its merge, or a person resolved a failed task with it. A
person's note of a merge names none.

A change without a test is refused, and so is one of which the landing commit holds only a part. When
the task's own last commit is not in its log, or gone from the checkout, the two cannot be compared,
and the command says so. A task that is in the suite already is left alone.

A command that was stopped halfway leaves the factory valid, and can be given again. The task's file
and `suite.yaml` have to change together, so `suite.yaml` is away for that moment: a command killed
right then leaves a suite the factory ignores, with a warning. The old `suite.yaml` is then in the
suite's folder as `.adding/before.yaml`, and the same command given again puts it back first. So does
any later `ofs bench candidate` of the factory that is not refused before it reads the suites.

### Checking a task

A faulty task measures nothing: a test that asks for something the request never said fails good work.
So a task counts in a comparison only after five checks.

| Check | Passes when |
| --- | --- |
| `names` | the agent is told every name the exam needs and only the real change has |
| `exam` | the exam fails on the starting commit and passes on the real change, three times each; the repository's other tests pass once on the starting commit and three times on the change |
| `faults` | the exam notices at least half of the faults made in the real change. A fault is the change without what it did to one file, at most 20 of them, as in the [mutation check](proof.md) of a proof. Tests and documents are no faults |
| `request` | a person accepted the task, on a model's list of what the exam asks for and the request does not say, and the other way round |
| `trial` | a try-out of the suite graded it, by a configuration the comparison does not compare |

`ofs bench check <suite>` makes the first three and asks the model for its list, in this order. Before
it starts it prints how many runs of the exam it will do at most and how many model calls. Each run is in a
fresh copy, made and graded as [a trial's](#how-a-change-is-graded) is. A task stops at the first
check it fails, and the message names the test, the name or the file. The model is the most
independent one the machine has of who wrote the change. Checks take no run slot.

**The person decides.** `ofs bench accept <suite> <task...> --note <text>` or `ofs bench leave-out
...`, also when the model found nothing. Agents are refused, there is no `--as`, and the MCP server
and the control room have no way to it.

**The version.** Each result is kept in the benchmark store with the sha256 of the task's file and its
exam ([events](events.md#checks-of-a-benchmark-task)). A changed file or exam is another version,
which has passed nothing. A check that passed is not made again for the same version; one that failed
or was stopped is. A model's list is made once for a version, also when the person left the task out.

`ofs bench tasks <suite>` shows how each task stands, and so does `tasks[].state` of the server's
`GET /api/measure?factory=<id>`, beside `tasks[].author`, who wrote the original.

A suite needs a configuration to try its tasks out besides the ones it compares. The runs of
`ofs improve compare` compare factories, and there any of them will do.

A task written by hand passes the same checks. It needs `origin.change`: without a real change there
is nothing to check the exam on, and a comparison leaves the task out.

### A trial

For each configuration (one implicit `default` configuration when the suite declares none) x
each task x N trials (default 3):

1. **The agent's copy.** From `startingRepoRefs`: for each ref a git repository of its own, in a
   folder named after it, with the pinned 40-hex commit checked out and on no branch. It is made
   from the local checkout the machine config maps for `owner/name`, and holds what the commit
   can reach and nothing else: no later commit, no branch, tag, note or remote, and no object
   store shared with the checkout. With one ref the agent works in that repository, with several
   in the folder that holds them, without refs in an empty folder. An unmapped repository, a
   checkout that is not a git repository, or a commit that is not in the checkout makes that
   trial an `error` that did not run; the run goes on.
   Then the factory's own
   [setup steps](execution.md#steps-that-run-once-before-the-first-stage-x-ofssetup) run in the
   copy, as they do for a real task, before the agent starts. Their time is recorded apart from the
   agent's. A setup that fails makes the trial an `error` that did not run. **Choice:** when the
   task does not start from every repository of the factory that is not `deferred`, a step may need one that
   is not there. A step that fails in such a copy is passed over and the next one runs; the record
   and the report name it (`setup.passedOver`), and in the second copy the same step may fail too.
   The factory's `x-ofs.finally` steps start in a folder of the trial's task and not in the copy,
   because the change in the copy is read after they ran.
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
4. **Outcome, in code.** The agent's change is graded [in a second copy](#how-a-change-is-graded)
   by the task's `x-ofs.checks` (also after a run that failed, since the change is what counts).
   All exit 0: `pass`; any other: `fail`. Without checks the outcome is `judge-only`. What the
   agent claims counts for nothing. A trial that measured nothing because the provider or the
   configuration refused is an error that did not run instead (see below); its checks do not
   decide anything.
5. **Judge, separately.** The built-in correctness judge (labels `pass` / `fail`) reads the
   task, its `successCriteria`, the check results, the diff against the starting commit, the
   returned result and the agent's last reply. Its model is the suite's
   `correctnessScorer.model`, else `scorerDefaults.model`; without one, or without a judge
   driver, the verdict is "not run". It never changes the outcome and is never validated, so what
   it said is in the benchmark store's log and in no report
   ([above](#hidden-until-validated)).

After the trial its two copies are deleted, and its
[scratch folder](execution.md#the-scratch-folder-of-a-task) with them. While it runs the copies are in
`$OFS_HOME/factories/<id>/bench/trials/<run-id>/trial-<n>/`, as `agent/` and `exam/`, and the scratch
folder is `$OFS_HOME/factories/<id>/bench/scratch/<task>`.

`x-ofs` on a benchmark task (validated by the loader), every key optional:

```yaml
x-ofs:
  checks:
    - name: tests
      run: node --test tasks/fix-median/median.test.mjs
      timeoutSeconds: 120
  examFiles: exams/fix-median       # a folder of the suite: files the agent is not shown
  names:                            # the names the tests use; the agent is given them
    - median(values) in src/stats.mjs
  otherTests: [lint]                # checks that are not the exam: they pass on the starting commit too
  origin:                           # the work the task was made from; no agent is told of it
    task: t-k3m9qa
    change: ["github.com:acme/shop@<40-hex commit>"]
    author: { kind: model, adapter: claude-code, model: sonnet }    # or { kind: person }
  gateAnswers:
    plan_approval: approve          # a choice (the gate has x-ofs.answers)
    review/risky_change:            # <stage>/<gate>
      text: Proceed; the migration is reversible.
```

And on the suite (`suite.yaml`):

```yaml
x-ofs:
  timeLimitSeconds: 1800            # how long the agent of one trial may work; default 3600
```

### How a change is graded

The checks never run where the agent worked. The runtime reads the agent's change, the difference
to the starting commit, and grades it in a second copy, made like the first one:

1. The change is put into the fresh copy.
2. The factory's setup runs there. When it fails here, after it succeeded on the starting commit,
   the trial is a `fail` that says so.
3. The files of `x-ofs.examFiles` are put in place. The folder is relative to
   `benchmarks/<suite>/` and is laid out as seen from the folder the checks run in. Each file
   replaces whatever the change has there, a link or a folder too.
4. The checks run.

So a test tool the agent broke in an ignored folder, a file it left outside its repository and its
git settings do not reach the grade. The change is every file that differs from the starting commit,
committed or not. Left out are files git ignores, unless the agent has them tracked, and files that
are exactly as the setup left them. When the change touches a file of the exam, the exam's own
version counts and the trial names the file (`exam.touched`).

The exam's files are read before the first trial starts; a folder that is missing or empty, holds
anything but plain files, or belongs to a task without checks refuses the run when it is queued. Keep
nothing else of the exam in the repository or in the task's prompt: the prompt goes to the agent.

### What the agent is told

The task's prompt is the request. A task with checks or names adds a section to it, in the same
words for every configuration: tests that the agent cannot see will check its work after it has
ended, and the list of `names`, when there is one. The checks and the exam's files are not
mentioned. Give in `names` what a correct solution could not guess: a function, a command, a file,
a format.

### What the agent can reach

- **In a suite with hidden files** (a task of it has `examFiles`, selected for the run or not) the
  agents and everything they start work in a sandbox where these folders are not there: the
  factory's folder, the mapped checkouts, the whole git repository each of them is in with all its
  working trees, and the runtime's state folder with what earlier trials kept. The exceptions are
  the agent's own copy, its scratch folder and, to read only, the packages the runtime itself is
  made of. It does not depend on whether an agent asks for permission. The sandbox is bubblewrap (`bwrap`) on Linux and
  `sandbox-exec` on macOS; the macOS one is tested as a profile and has not been run. What a worker
  needs from a hidden folder, such as a server of its `mcpServers` that is started from there, does
  not work in such a suite.
- **Old conversations** are hidden by the same sandbox. The agents that made the original changes
  left theirs in the person's home, so a trial's agents do not find what is in Claude Code's
  `projects` and Codex's `sessions` and `archived_sessions`, but for the trial's own, which they
  write and resume as ever. Claude Code keeps a folder for each working folder, and only the one of
  the trial's copy is there. Codex keeps all of them together, so it is started with a `CODEX_HOME`
  of its own in the trial's folder: links to everything in the person's, less the conversations and
  the files that list them. A Codex whose sign-in is in the system's keyring, and not in
  `auth.json`, may not find it there. A state folder so deep that Claude Code would shorten the name
  it gives the copy (over 200 characters) makes the trial an error that did not run. Not hidden are
  other notes these programs keep in the home (Claude Code's `history.jsonl` and `file-history`,
  Codex's `history.jsonl` and databases at their own place), nor the conversations of OpenCode,
  Antigravity and other programs.
- **Without a working sandbox** (Windows, a Linux without `bwrap` or without user namespaces) no agent
  starts on any task of such a suite: its trials are errors that did not run, with the reason.
- **A suite without hidden files has no sandbox**, and its workers use the factory's folder as before.
  The permission policy refuses the checkouts and their repositories, but not the factory's folder in
  them, to an agent that asks. One that does not ask, as Codex and OpenCode were seen
  ([harness.md](harness.md#what-each-adapter-asks-about)), can read a checkout it knows or finds. The
  record of a trial says which it was (`isolation`).
- **What the sandbox leaves open.** Everything else is as in a real task: the network, the rest of
  the disk and the person's home. A copy of the repository or of the exam that the machine config
  does not name is not hidden.
  A folder that the person's home itself lies in is not hidden; its git store is.
- **The control room, while it is on**, answers any process of this machine, so also an agent in the
  sandbox, which leaves the machine's ports open. There an agent could read all that earlier trials
  kept, those of its own task too: the change, the conversation, what the setup and the checks wrote,
  the notes and the result. The score of a trial whose agent copied an earlier answer would be too
  high. Nothing prevents it and nothing marks such a trial. The tool calls of its conversation are the
  place to look. With the control room off while a run goes on, this way is closed.
- **The web** is as open as in a real task. A trial whose agent opened a page of a repository the
  task starts from (an address on its forge, a git remote, a `gh` or `glab` command that names it)
  is marked with those pages in the record and in the report. It is not failed: read what it
  opened. Only what a tool call's title or command names is seen, so a search result or an address
  a script puts together is not.

### No other memory

Every trial has a conversation of its own: a new task, a session table no other run shares, and a
folder no agent has worked in, so what an adapter keeps by folder (Claude Code's
`~/.claude/projects/<folder>`) is empty. What an adapter still reads from the person's home:

- **Claude Code:** its own sign-in, and the policy settings an organization manages on the machine,
  which no client can switch off. The person's settings, hooks, plugins and `CLAUDE.md` are off
  (`settingSources: []`). A `sessionMeta` in the machine config that replaces the preset's may turn
  them on again.
- **Codex and OpenCode:** their configuration folder, with whatever settings and instructions the
  person keeps there. The runtime has no setting that switches these off.
- **Antigravity:** its sign-in and a configuration folder of its own, `~/.gemini/ofs-runtime`, not
  the one of the person's own `agy`; an administrator's settings stay on, by
  Google's documentation and not tried ([harness.md](harness.md#what-of-your-own-settings-reaches-it)). No benchmark trial has run on it,
  with or without the sandbox.

The runtime does not give a trial another home. The sign-in is in the home, so an agent
elsewhere would need a copy of it, and the runtime never copies or moves a sign-in (the
`CODEX_HOME` of a trial with hidden files holds a link to it). When a
comparison must be free of the person's instructions for such an agent, take them out for the run.

### The time limit

The agent of a trial may work 60 minutes, or the suite's `x-ofs.timeLimitSeconds`. The setup, the
checks and the judge are not in it. At the limit the agent is stopped, its task is cancelled and the
trial is a `fail` whose reason says that it ran out of time (`timedOut`). The exam still runs on
what is there, for the record; it does not change the outcome, and the judge does not run. A trial
whose agent never started is an `error` with `ran: false`: it is in no pass rate, and the report
counts it among the other outcomes and gives the reason.

### What a trial keeps

In `$OFS_HOME/factories/<id>/bench/runs/<run-id>/trials/trial-<n>/`, for every trial, also one that
broke, ran out of time or never started:

| File | What is in it |
| --- | --- |
| `patches/<folder>.patch` | The agent's change of each repository, against its starting commit; empty when it changed nothing. None when the agent never started |
| `conversation.json` | Every turn of the agent: the prompt, the tool calls, the reply, what it cost, or why it broke. Without a turn, why there is none |
| `exam.txt` | What the setup and the checks wrote in the second copy (the last million characters of each check), or why no check ran |
| `trial.json` | The trial's record, as in `report.json`. Written when the trial ends, and again at the end of the run when the whole configuration turns out [not to have run](#a-configuration-that-could-not-run) |

The record holds the outcome and its reason, the check results, whether the judge graded it, the agent's
turns, tokens and cost where the adapter reports them (the judge's are apart), the scripted gate
answers and the errors, and:

- `durationMs`, the agent's run alone; `setup` and `exam.setup`, the time of the setup in each copy,
  or why it did not run.
- `models`: the model asked for and the one the adapter says it ran; for a trial without a turn, the
  models it would have asked for, or none when the configuration itself could not be applied.
- `isolation`: how the agent was kept from the exam.
- `versions`: the sha256 of the suite's file and of the task with its exam files, the digest of the
  factory as declared, and the version of the runtime.
- `limits`: the time limits of the agent and of each check.
- `machine`: platform, processors, memory, and the load and free memory when the trial began and
  when its agent ended.
- `repos`: the starting and final commits and whether the agent changed anything.

**Grading a kept change again.** `gradeChange` (`trial-exam.ts`) needs only the patches, the
starting commits and the suite, and runs no agent. No command does it yet.

**A run that is stopped halfway** has kept the files of the trials that ended, and
[goes on](#a-queued-run) with the next runner, which removes the copies a killed one left.

### A configuration that could not run

An agent whose model id the account cannot use, or whose provider refuses the request, often
answers the turn instead of failing it: the reply is the provider's error (`{"error": {"code":
"model_not_found", ...}}`, an HTTP status line), the runtime finds no `ofs-result` block, asks
again to the attempt bound, and the checks then run on a change that is empty. Counting that
as a failed attempt of the task would say "this model failed the tasks", which is not what
happened. **Choice:** such a trial is an **error of the configuration that did not run**, not a
`fail`: outcome `error` with `ran: false`, reported as `error, not run (<reason>)`, kept out of
the code pass rate and out of the duration, token and cost figures.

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
   together: the live lines of `ofs bench --wait` and the trial's own `bench.trial.ended` event can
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

The run is `failed` when a configuration did not run (no trial of it ran and at least one
was an error). `ofs bench --wait` then exits **1** and names it on stderr; the report says it in the configuration table
(`not run`), in a line under the table and in `--json` (`summary[].notRunReason`).

### Isolation

**Choice:** trials are tasks in a separate store area, `$OFS_HOME/factories/<id>/bench/`
(its own `state.db` and blobs; `Store.open(factory, { area: 'bench' })`). They
never appear in the factory's task list or gate inbox. The run has a log of its own there. Their logs hold the usual events plus
`bench.setup.ran`, `bench.check.ran`, the judge's `score.*` events and `bench.trial.ended`.

### The report

Written to `$OFS_HOME/factories/<id>/bench/runs/<run-id>/report.json` and `report.md` when
the run ends. `ofs bench report <run-id>` prints it. The one of a queued run names the run and the
commit of the factory, and says whether it is a try-out or incomplete.

- First [the verdict](#the-verdict), under `## Result`.
- Per configuration: the code pass rate (`pass / (pass + fail)`, with the denominator; trials
  without code checks are left out), how many trials the judge graded, the mean
  duration of the runs, tokens in / out and cost (summed over the trials that reported them;
  "not reported" otherwise; "(k of n trials)" when only some did), and the other outcomes.
- Per task: one row per configuration and trial with outcome, checks, whether the judge graded it,
  duration, tokens and cost, the time of the setup, and notes: out of time, files of the exam the
  change touched, pages of the repository the agent opened.
- Anything that did not run says so with the reason: `not run (filtered: ...)` for filtered
  configurations or tasks, `error, not run (...)` for setup errors and for a configuration the
  provider refused (above). A configuration where nothing ran shows `not run` instead of a pass
  rate, and the reason stands under the table.
- The judge's own usage is one line under the tables, never in the configuration figures.
- The tasks a comparison left out, with the reasons, and the trials whose cost is not known.

The control room reads the same `report.json` and shows the same verdict, with a chart of
correctness against cost ([ui/benchmarks.md](ui/benchmarks.md)). Its server writes down that a person
starts or cancels a run ([ui.md](ui.md)), and never runs a trial.

### The verdict

What follows from a run: which configuration is best, which is most efficient and which costs least,
or that the run cannot tell. It is worked out by rule when the report is written (`verdictOf` in
`verdict.ts`) and stored in it as `verdict`, sentences included, so `report.json`, `report.md`,
`ofs bench report`, the server and the page all say the same. No model writes a word of it. A report
of an earlier version has none and reads as before.

**The scores** of a configuration, each from 0 to 1:

- **Correctness**: the share of its trials whose checks passed. A trial that ran out of time, or
  stopped at a gate nobody answered, counts as 0. One that never started, broke off with an error or
  has no check is left out, and the report says how many count ("178 of 180") and why the others do
  not: with more than four reasons, the three most frequent and how many trials the others hold.
  Each configuration says how many of its trials ran out of time. The code pass rate in the tables leaves out a trial that stopped at a gate, so it can be
  higher.
- **Quality**: the mean grade of a scorer, only when the scorer is validated and graded trials of
  every configuration. No run has one yet: the built-in judge is never validated.
- **Overall**: the plain mean of the two. Without quality it is correctness alone, and the report
  says so.

**The range** of a score, "likely between", is where 95% of 50,000 draws are. A draw takes as many
tasks as the run has, with replacement, each with all its trials, and the same draws serve every
configuration and the difference of two. The seed is fixed, so a report gives the same range each time.

**What is named:**

- **Highest quality**: the best Overall, when the range of its lead over every other configuration
  stays above 0. Otherwise there is **no clear winner**, and the report says how much better each of
  the two could still be.
- **Most efficient**: with a clear winner, the winner; each cheaper one says what it gives up: "19
  points lower, for 46% of the cost". Without one, the cheapest of those the run cannot tell apart, and
  no sentence says which of them is best.
- **Lowest cost option**: the cheapest with at least half of its trials right, or none.
- The cost of a configuration is what a trial of it cost on average, with the attempts that were cut,
  run again or not. A cost that a trial or such an attempt did not report makes it a lower bound. Where the
  true cost could change which one is cheapest, none is named and the report says why.

**A task that failed in every configuration** is marked "Check this task": the fault may be in the
task. It counts as failed all the same.

**Nothing is named** for a try-out, a cancelled run, a run in which a configuration measured nothing,
a run of fewer than 20 tasks or 3 trials, a run of one configuration, or where the trials of a
configuration that count are of fewer than 20 tasks. The report says which it is, and shows what was
measured.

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
to it in the machine config's repository -> checkout map, register the factory and, with
`ofs start` running, run the suite. Its three tasks are too few for a comparison, so each
configuration is a try-out of its own:

```sh
node examples/bench/make-repo.mjs ~/bench/ofs-bench-fixture
ofs bench fixture --factory examples/bench/factory --configuration haiku --trials 1 --wait
```

Model ids differ between accounts and change over time. If a configuration's model is not
available, its trials are reported as not run with the adapter's or the provider's message (see
"A configuration that could not run"), and `ofs bench --wait` exits 1; edit the suite's `configurations` to models your agent offers.

`test/measure/fixture.test.ts` checks that the script reproduces the pinned SHAs.

## CLI wiring

`src/cli/commands/score.ts` depends only on the `MeasureDeps` interface
(`src/measure/deps.ts`); its work is in `src/cli/actions/`, loaded when the command runs, and
the runtime's own deps are assembled then too (`src/cli/measure-deps.ts`, decision 371).
`src/runtime/measure.ts` implements it from the machine config and the registry: the factory is chosen as every other command chooses it, the repository -> checkout
map comes from `config.yaml`, and judges and trials get their own agent drivers with the
factory's adapters and permission policy (a trial's with one rule more and, with hidden files, in
[a sandbox](#what-the-agent-can-reach); `src/runtime/trial-apart.ts`). Tests pass their own `MeasureDeps` to
`createScoreCommand(deps)`.

`ofs bench` and the control room's server queue a run through `src/runtime/bench-queue.ts` and read
it through `bench-read.ts`; `ofs start` runs it (`bench-runner.ts`, `bench-live.ts`) with the drivers
`measure.ts` makes. `bench-tasks.ts` makes candidates and checks tasks, `bench-task-read.ts` reads how
they stand, and `bench-decide.ts`, which no agent's way in imports, records a person's decision.

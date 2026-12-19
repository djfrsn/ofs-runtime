# Self-improvement, local: a design proposal

**Status: proposal.** Nothing in it is built and no runtime code changes with it. The owner
decides; every point that needs a decision is a numbered question (Q1 to Q15) with a
recommendation, listed again at the end.

**Revised 2026-12-19 after the owner's first reading** (relayed by the foreman session). The
owner agreed with the proposal apart from one point and is reading further. The point: sampling
and the count threshold stay as the spec has them, sized for the volume that daily use of the
factory will produce; the paired replay benchmark and the "say the `n`" rules are the
*alternate* way for a factory with few tasks, on a person's command. Hard problem 1, Q10, Q13,
the configuration example and the build order are rewritten to that.

It answers one request: build the feature described in the self-improvement spec (a document
kept outside this repository, "Self-Improvement — OFS Factory Feature Spec", version 0.1,
December 2026; called **the spec** here and cited by section, as §4.1) inside `ofs-runtime`, as a
**local** feature that **replaces** the model built in 0.2.1 (`ofs improve`,
[`improve.md`](../improve.md)). The spec describes a hosted product. This document says what of
it fits a runtime on one machine, what has to take another form, and what is hard.

It describes the code on `main` after `v0.2.4`, and names a file and a symbol, not a line. A
claim that matters says how it is known: **(read)** in a source of this repository or of the
spec, **(ran)** on the machine used for this research, **(inferred)**.

## Summary

The spec's loop is: scorers grade finished runs; failing grades collect per agent; when enough
have collected, or the oldest is a week old, an agent reads them, finds what they share and
opens a pull request; a person reviews it; the pass rates show whether it helped.

**Most of the machinery exists here, in another arrangement.** Scorers, judges, the event
`score.recorded`, the proposal session in a worktree, the mechanical check of a proposal
(`src/improve/loosen.ts`), benchmarks, the pull request the runtime opens (0.2.4), gates, waits
(0.2.3) and the factory digest (E7) are all built. What the runtime lacks is the *connection*
between them: nothing scores a task unless a person types `ofs score` (read: the CLI is the only
caller of `scoreTask`), so the pool the whole loop feeds on is empty; a proposal is a JSON file
beside the log, not part of it; and nothing closes the loop after a merge.

**The proposal in one paragraph.** A self-improvement run becomes a **task** with a built-in
blueprint, marked as a run of this kind in the factory's own store. Its log holds what
it was given (the failures, by event id), what it proposed, the mechanical check, the delivery
and the person's answer, so the failure pool, the inbox and the approval figures are all
functions of event logs and no file can claim what a log does not hold. Scoring becomes
automatic for sampled tasks. The trigger is a condition on the log that `ofs start` tests at
each poll, so it needs no always-on service. Review is a gate on this machine, or the pull
request when the factory delivers to a forge; adoption stays a person's act in both. The
mechanical check and the hard signals of the current model are kept: the first as the guard that
the spec does not have and a local loop needs, the second as evidence for the run and no longer
as its trigger.

**What is really hard** (ranked, [below](#what-is-really-hard)): knowing that a change helped,
when there is no control group at any volume and, until the factory is in daily use, too few
scored runs for the spec's thresholds and trends to say anything; the loop's only input is an LLM judge that nobody has validated and that
shares the owner's sign-in with real work; a proposal changes the factory under tasks that run
under a digest of it, and what the digest does not cover is exactly what proposals like to
change; and a person's review is a convention, not a boundary, on a machine where the agents run
as that person.

**What is not hard**, although it looks it: the schedule. §4.1's triggers are conditions on
state (a count, an age), not points in time. A condition tested whenever the runtime runs loses
nothing while the machine is off, because nothing fails while it is off either.

## The two models side by side

| | Built in 0.2.1 (read: [`improve.md`](../improve.md), decisions 150 to 165) | The spec |
| --- | --- | --- |
| Input | 13 kinds of hard signal from the log; a judge's failing score only when its scorer is validated | Failing scorer results only, from scorers that opt in |
| Grouping | A *pattern*: kind, stage, worker, detail | An *agent*: the worker or stage a scorer targets |
| Start | A person, once per command (decision 150) | A schedule (count 25 or age 7 days), or "Run now" |
| Who chooses the evidence | The person can (`--pattern`, `--task`) | Nobody (§4.2, §12) |
| The agent | One session on the foreman's harness, no tools beyond file edits, excerpts pasted into the prompt | A singleton with its own file, model and skills, with access to the whole stack and to transcripts |
| What it may change | `factory.yaml`, `workers/`, `skills/`, named prompt files; checked mechanically, deny by default (decisions 160, 161) | Anything: prompts, skills, configuration, the environment, product code (§5.1) |
| Result | A commit on a local branch or a patch file; a JSON record (decision 156) | A pull request with Problem, Solution and "Regressions addressed" |
| Review | The person reads the diff and merges with git; `dismiss` | A reviewer from a pool; merge is adoption |
| Test before adoption | `ofs bench`, by hand, from commands in the record | A benchmark of the two definitions, with the same scorers |
| After adoption | Nothing | Pass-rate trends per scorer; background spend apart |

The dogfood record judged the built model on a real log: its mechanical part held, its judgement
was weak, because "the evidence it hands the agent is a class and a count" and the real causes
sat outside the factory files (read: [`dogfood.md`](../dogfood.md), "The improvement loop on
this log"; roadmap D4). The spec's answers to exactly that are a scorer's written diagnosis per
run, access to the transcripts, and fixes anywhere in the stack. That is the strongest reason to
make the move.

## The proposed local shape

### 1. Scores arrive by themselves

Today `score.recorded` exists only after `ofs score <task>` (read). Proposed: a finished task
(completed or failed, as `scoreTask` already accepts) is **due** for each scorer whose sampling
hash selects it and for which its log holds neither a `score.recorded` under the current rubric
digest nor a `score.failed`. "Due" is a function of the log and the factory's files; nothing
stores a queue. `ofs start` works due scores off when no task wants a run slot, within a daily
cap; `ofs score --due` does the same by hand.

A score records two new fields: `selfImprovement` (the scorer's opt-in when the verdict was
made) and `trigger` (`auto` or `manual`). With the first, the pool is readable from the log
alone.

### 2. The failure pool is a function of the logs

A **failure** is the latest `score.recorded` for one (task, scorer, target) with `passed: false`
and `selfImprovement: true`, whose scorer still opts in. "Latest" gives invariant 4 of §9 for
free: a re-score that passes removes the failure because the newer event wins.

The **agent** of a failure is the score's `target`, which the event already holds: `worker
<name>`, `stage <name>`, or `task` for a whole-task scorer. This answers the spec's open
question on `scope_mode: task` (§13) without inventing a root worker: whole-task failures are
one group of their own.

Its **state** is derived from the self-improvement runs' logs (next section):

| State | When |
| --- | --- |
| `open` | No run holds it, or the run that held it failed or was cancelled |
| `covered` | A run that has not been reviewed lists it in its `task.created` |
| `reviewed` | That run's proposal was approved or rejected by a person |
| `examined` | That run ended with no proposal ("no common cause found") |

`examined` is not in the spec (§5.3 only infers that a run can end without a change). Without it
the same thin failures would start a run again at every check once they are a week old.
Reviewed and examined failures no longer count towards a trigger; they are still handed to the
next run for the same agent as history, a rejection with the person's words.

Counting is per distinct (task, agent), as invariant 1 of §9 says: a task that fails two
scorers for the same worker counts once and both reports are evidence.

### 3. A run is a task

A self-improvement run is a task of a **built-in blueprint**, in the factory's own store,
marked with a kind. The blueprint is the runtime's, as the one-stage blueprint of a worker
benchmark is (`src/measure/suite.ts`):

```text
propose ──► (mechanical check, validation: checks of the stage, run by the runtime)
   │
   ├─ no change ───────────────────────────────► end   (failures: examined)
   ▼
deliver ──► local branch, or push and draft pull request (x-ofs.deliver, 0.2.4)
   ▼
review  ──► gate `adopt` (approve / revise / reject), or a wait on the pull request's state
   │            └─ revise, with the person's text ──► propose (same conversation)
   ▼
end
```

Its `task.created` carries the run's subject in a new `origin` field:

```yaml
origin:
  kind: self-improvement
  agent: { kind: worker, name: implementer }
  trigger: schedule | manual
  failures:                 # the "Regressions addressed" of §5.2, as references
    - { task: t-k3m9qa, event: e-..., scorer: efficiency }
  base: { commit: <sha>, factoryDigest: <sha256> }   # the factory it proposes against
```

What this buys, each from code that exists:

- **The log is the record.** The proposal, its files, the refusals of the mechanical check, the
  delivery, the answer with who and how (`by`, `channel`, `interactive`) and the cost are
  events. Decision 156 put proposals in JSON files because "the event log is per task and a
  proposal belongs to the factory"; with a task per run that reason is gone.
- **No recursion** (§3.1, invariant 3). A task with an `origin.kind` is never due for scoring
  and never in the pool.
- **Background spend apart** (§7). Three sums: the turns of tasks of this kind, the judge turns
  (`turn.completed` with `kind: judge`, already told apart), and the benchmark store.
- **The run can be talked to** (§5.2 step 7). `revise` at the gate sends the person's text back
  into the same conversation today; a thread while the run is in flight is the follow-ups of
  0.2.10 and 0.2.11, with nothing extra.
- **Crash and resume, retries, the inbox, `ofs answer`, `ofs show`, `ofs log`, `ofs verify` and
  the control room's task page** work as for any task, because it is one, in the store every
  one of them already reads.

Two things such a task must *not* inherit:

- **It is not counted as the factory's work.** A new column `tasks.kind` caches `origin.kind`,
  and `Store.listTasks` leaves such tasks out unless the caller asks for them. So the task
  list, the Numbers view, the triggers of 0.2.7 and "due for scoring" do not see a run by
  default; the start loop, the Self-improvement view and the pool ask. A reader that forgets
  gets too little, never a run scored as work.
- **It does not run under the factory's digest.** Its subject is the factory, so a factory edit
  must not stop it the way E7 stops a product task: a run waiting at its gate while the person
  adopts another proposal would otherwise need `ofs accept` for a change that is the point. The
  executor already takes the digest as an option (`ExecutorOptions.factoryDigest`; read), so a
  run's digest covers the built-in blueprint, `self-improvement/agent.md` and
  `x-ofs.selfImprovement`. The factory it proposed against is in `origin.base`, and the
  mechanical check runs again against the files as they are when the person approves (it costs
  nothing), so an approval never applies a change checked against an older factory.

**The alternative: a store area of its own**, as benchmark trials have
(`Store.open(factory, { area })`, decision 36). It separates runs from work with no filter at
all. It was the first design here and is not recommended, for a reason found in the code (ran:
a search for every user of an area): only `src/measure/paths.ts` opens one. Trials are run
in-process with scripted gates, so no shared reader ever learned about areas: not the start
loop, not the inbox or `ofs answer`, not one command that takes a task id, not the control
room's read-only home. A run needs all of them, and each would have to learn which store an id
lives in.

**Q1.** A run as a task of the factory's store with a kind, replacing the JSON records.
*Recommended: yes.* Keeping `proposal.json` and adding files for runs and failure states would
be a second store of truth beside the log.

### 4. The agent

A synthetic worker `self-improvement`, as `scorer:<slug>` is for judges (read:
[`measure.md`](../measure.md)); never an entry of `workers/` (§5.1). One run per agent key at a
time, which is the spec's "singleton" in the only sense that matters here.

- **Model.** From `self-improvement/agent.md`; when absent, a machine role `self-improvement` in
  `config.yaml` (roles are the machine's, decision 55), else the foreman's harness, which is
  what decision 163 does today.
- **What it reads.** The runtime writes an evidence folder into the run's workspace before the
  first turn: per failure the scorer's label and reason, and per failing task what a judge is
  given (`src/measure/evidence.ts`: turns, outputs, checks, gate answers), plus the task's hard
  signals (`src/improve/signals.ts`). The agent reads files; it gets no access to `$OFS_HOME`
  and no `ofs` command. This is the spec's "can inspect the underlying run transcripts", bounded
  and made of what the runtime already extracts.
- **What it writes.** Its own worktree only: a worktree of the repository that holds the factory
  folder (`src/improve/workspace.ts`, kept), or a copy and a patch when the factory is not in
  git. It does not push and does not open the pull request; the runtime does (delivery).
- **No MCP servers, no secrets, no hooks**, as today (decision 163) and as this runtime does for
  every worker it cannot enforce them for.

### 5. What a run may propose

The spec gives the agent the whole stack and relies on review alone (§5.1, §6). A local runtime
has a weaker review (see hard problem 4) and already has a guard, so the three kinds get three
routes:

| Kind (§5.3) | Local form |
| --- | --- |
| **Factory definition** | A change in the factory folder, under the **mechanical check as it is** (decisions 160, 161): deny by default; gates, checks, limits, permissions, review, proof, scorers, benchmarks and the loop's own settings cannot be loosened or touched. `self-improvement/**` joins the refused paths: the agent does not rewrite its own guidance. |
| **Product code** | Not edited by the run. The run writes a **request**, and on the person's approval the runtime starts an ordinary task of the factory with it (`ofs run`'s path, with `origin` naming the run). The change then gets the factory's own implementer, checks, review and gate, which is §5.3's "normal code review" with more behind it. Decision 161's reason ("product code is a task, not a proposal") survives; its refusal becomes a route. |
| **Environment** (§5.1: runner setup commands) | There are no runners here. What the dogfood record found in that place is the machine: a tool that is not installed, a permission default, a variable a command does not see. These belong to `$OFS_HOME/config.yaml` and the machine, which are the owner's and in no repository. The run writes a **note**: what to change, with the exact lines, applied by nobody but the person. |

A run may produce several of these. Each is a proposal with its own state.

**Q2.** Keep the mechanical check as a refusal, where the spec has none. *Recommended: keep.* It
is the only part of a proposal's review that does not depend on someone reading closely, and
"prompt-level loosening" (a known gap, [`improve.md`](../improve.md)) is already more than a
reader catches reliably.

**Q3.** Product-code proposals as tasks of the factory, not edits by the run. *Recommended:
yes.* It keeps one path for product changes and makes the run's access model small.

### 6. Review and adoption

Two modes, chosen by the factory (`x-ofs.selfImprovement.review`):

- **`gate`** (default; the only mode for a factory without a forge or outside git). The run
  stops at its `adopt` gate. The person reads the proposal (`ofs show`, the control room) and
  answers `approve`, `revise` with text, or `reject` with a reason. This is the spec's
  "local approve" (§13), recorded like every answer.
- **`pullRequest`** (a factory with a code forge whose folder is in a delivered repository).
  The runtime pushes the branch and opens a **draft** pull request; the run waits on its state
  with a command wait (0.2.3) that holds no run slot. Merged is approved; closed is rejected. A
  squash or rebase merge is seen, because the forge says "merged" whatever the method
  (inferred from `gh pr view --json state`; not run here), which the ancestor test of decision
  157 could not do.

**Adoption is two facts, and locally they come apart.** In the hosted product merging updates
the factory. Here the factory *is the registered folder on this disk*. An approval, or a merge
on GitHub, changes nothing until those files change. So a proposal has the states

`pending → approved → applied` &nbsp;or&nbsp; `pending → rejected`, &nbsp;and&nbsp; `superseded`

where **applied** means: the registered folder holds the change (the proposal's commit is an
ancestor of the checkout's `HEAD`, or the pull request is merged and the folder's digest moved).
"Approved, not applied on this machine" is shown as its own state, with the command that
applies it. The spec's "in review" tab (§6) has no local counterpart without a second person
and is dropped from the gate mode; in `pullRequest` mode it is a draft that was marked ready.

**Q4.** One command that applies: `ofs improve adopt <proposal>` (human-only) answers the gate,
runs the mechanical check against the current files, merges the proposal's commit into the
checkout that holds the factory **only** when its tree is clean and it is on the branch the
proposal was cut from (otherwise it stops and prints the git commands), and names the tasks the
change will hold ([hard problem 3](#3-the-factory-changes-under-the-tasks-that-run-under-it)).
*Recommended: yes*, with the merge as the one place the runtime writes to the person's checkout,
on the person's own command. Without it "approve = apply" (§13) is two steps and the second is
forgotten: the one real proposal of the dogfood record was never merged or dismissed (read).

**Q5.** A rejected proposal's failures are retired, not reopened (§13 leaves this open).
*Recommended: retire*, and give the rejection's text to the next run for that agent, so it does
not propose the same thing again.

**Reviewers** (§6: `reviewerType`, `reviewerEmails`). There are no accounts and no team here.
*Proposed:* in `gate` mode the reviewer is whoever answers; in `pullRequest` mode the forge
assigns (CODEOWNERS, as §6 itself recommends) and `x-ofs.selfImprovement.reviewers` may name
forge logins the runtime passes to `gh pr create --reviewer`, one drawn at random. E-mail
addresses are not accepted: the runtime cannot check that one is a team member (acceptance 8),
and a factory file in a public repository is no place for them.

### 7. Triggers

- **Scheduled** (§4.1). At each poll of `ofs start`, for each factory with at least one scorer
  that opts in: compute the pool; for each agent with no run in flight, start a run when its
  open failures reach `failedRunThreshold` distinct tasks, or its oldest open failure is
  `maxFailureAgeDays` old. The test reads the log and costs nothing, so it leaves no record of
  its own when it starts nothing; `ofs improve status` prints the same computation (pool per
  agent, what is missing for a trigger, the caps). When it fires, the record is the run's
  `task.created`.
- **Run now** (§4.2). `ofs improve run [--factory F]`, human-only, in the foreground as
  `ofs run` is. Thresholds do not apply; every agent with at least one open failure gets a run.
- **Caps**, which the spec leaves to the platform: at most one run per agent in flight; at most
  `maxRunsPerDay` (default 2) started by the schedule; no scheduled run while a task waits for a
  run slot. Decision 150 refused a schedule and a budget together; a schedule without a budget
  would be the wrong half to take.

"The local runner offline ⇒ the loop pauses" (§13) is all the difference from the hosted
schedule, and the age condition catches up by itself at the next start.

**Q6.** Reverse decision 150 (no schedule, no budget) and the roadmap's "Not planned: a
schedule, replay or budget for `ofs improve`". *Recommended: yes for the schedule and the caps*,
off unless `x-ofs.selfImprovement.schedule: true`; the manual path works without it.

**Q7.** "The user cannot choose which agents or failures" (§4.2, §12). For one owner at a
terminal that rule protects nothing. *Recommended: keep `--agent <key>` and `--task <id>` on
`ofs improve run`* as local extensions, recorded in `origin` so a run on hand-picked evidence
says so.

### 8. Measurement

Before adoption, the spec's test is a benchmark of both definitions "on the same fixed tasks
with the same Scorers" (§7). Two gaps (read: [`measure.md`](../measure.md)): a trial is judged
by the built-in correctness judge only, not by the factory's scorers; and this repository's own
factory has no suite (D4). After adoption, the spec reads pass-rate trends; the Measure view's
pass rate is all-time, with no window (read: `src/numbers/measure.ts`). The proposal is under
[hard problem 1](#1-knowing-that-a-change-helped-and-what-to-do-until-there-is-volume), because what
to build depends on what can honestly be claimed.

## The spec, section by section

Each row says: **exists** (where), **fits** (what to build), **rethink** (why, and the local
form), or **n/a** (why).

| Spec | Verdict | Here |
| --- | --- | --- |
| §1 Premise: scorers, then an agent that opens pull requests, human review | fits | The shape above |
| §2 Glossary | fits | "Run" is a task; "follow-up run" is a task with `origin.kind: self-improvement`; "reviewer pool" → see §6 |
| §3.1 Scorer file, labels, `passingScore`, `samplingRate`, `model` | exists | `scorers/<slug>/scorer.md`, `src/measure/scorers.ts`; the open spec's keys are `scopeMode`, not `scope_mode` (read: `schemas/ofs-0.2.0/scorer.schema.json`) |
| §3.1 `selfImprovement: true` on a scorer | rethink | Not in the open spec's scorer schema, which forbids unknown keys. Exists as `x-improve` (decision 152). See [configuration](#configuration) |
| §3.1 One target per scorer | exists | `workers`, `stages` or `scopeMode: task`; `score.recorded.target` |
| §3.1 Classification, score, reasoning | exists | `score.recorded`: `label`, `score`, `reason` |
| §3.1 Judge and self-improvement subtrees not scored | fits | A task with an `origin.kind` is never due for scoring; benchmark trials are in their own store already |
| §3.1 Re-scoring replaces the result | fits | Nothing is replaced in an append-only log; the *latest* event per (task, scorer, target) is the result. `ofs score --force` exists |
| §3.1 Sampling of eligible completed runs | fits, one part missing | `samplingRate` and its default of 10 stay as written, and the hash that applies it exists; **automatic scoring does not**. [Shape 1](#1-scores-arrive-by-themselves) |
| §3.2 "Insufficient evidence" just inside the passing range | fits | Authoring guidance; goes into the scorer documentation |
| §4.1 Scheduled check per factory, per agent | rethink | No service: a condition tested at each `ofs start` poll. Shares the timer of 0.2.3, and the trigger record of 0.2.7 |
| §4.1 Threshold 25, range 1 to 50 | fits | Default 25 and the range, as written (validation). What a factory with few tasks sees until it gets there: hard problem 1 |
| §4.1 Age 7 days | fits | `maxFailureAgeDays`, default 7 (answers §13: exposed) |
| §4.1 One run per agent; ≥10 cases recommended | fits | Shape 2 and 3; the run's prompt is told how many cases it has and to say when they are too few |
| §4.2 Run now | rethink | A command now; a button after 0.2.9, because the page cannot write. Q7 |
| §4.3 Failure lifecycle | fits | Derived from logs, with `examined` added. Q5 |
| §5.1 Platform-managed singleton, not a worker | fits | Synthetic worker; one run per agent key |
| §5.1 Full access to code and stack | rethink | Three routes (shape 5): a checked change to the factory, a task for product code, a note for the machine |
| §5.2 Steps 1 to 4 (collect, read, find a pattern, Problem and Solution) | fits | The `propose` stage; outputs `problem`, `solution`, `evidenceStrength`, `changes` under an output schema the runtime owns, as a delivering stage's are (decision 301) |
| §5.2 Step 5 (change, open a pull request) | exists / fits | The agent changes; the runtime commits, pushes and opens it ([`delivery.md`](../delivery.md)) |
| §5.2 Step 6 "Regressions addressed" | rethink | References in `origin.failures`, resolved by the control room on this machine. In a pull request: task and event ids and counts only (decision 159); scorer reasons and transcripts never leave the machine. Q8 |
| §5.2 Step 7 interactive run | rethink | `revise` at the gate now; a thread with 0.2.10 and 0.2.11 |
| §5.3 Output kinds | rethink | Shape 5 |
| §5.3 A run with no change | fits | `examined` |
| §6 No adoption without review | fits | A gate or the pull request; `interactive` is recorded. What it is worth: hard problem 4 |
| §6 Reviewer pool, random reviewer, e-mails | rethink / n/a | No accounts. Shape 6 |
| §6 CODEOWNERS | exists | The forge's; nothing to build |
| §6 States pending, in review, approved, rejected | rethink | `pending`, `approved`, `applied`, `rejected`, `superseded` |
| §6 List of pull requests, approval stats, cost | fits | Numbers over the tasks of this kind |
| §7 Pass rate by scorer, overall, lowest, improving, trends | fits | New numbers in `src/numbers/` over `score.recorded`, with a window; each with its `n` |
| §7 Background spend apart | fits | Three sums: judge turns, tasks of this kind, the benchmark store. Each a lower bound until C1 is closed |
| §7 Benchmark the definition branch against production | rethink | `ofs bench` exists; it must run the factory's scorers on trials, and a suite must exist. Hard problem 1 |
| §8.1 `selfImprovement` in `factory.yaml` | rethink | Top-level key is invalid under the open spec. `x-ofs.selfImprovement` |
| §8.2 `self-improvement/agent.md` | fits, with fields cut | [Configuration](#configuration) |
| §8.3 `self-improvement/skills/` and shared `skills/` | fits | Handed to the run; workers' private skills are not |
| §8.4 Per-scorer switch | exists | Renamed, Q9 |
| §8.5 Hooks do not apply | n/a | This runtime rejects hooks everywhere |
| §8.5 A schema of its own; validated at apply time | rethink | `ofs validate` validates it like every other file; the schema is written here from the spec's field table (§8.2); no file of Warp's is copied |
| §9 `ScorerResult` | exists | `score.recorded` |
| §9 `Failure` | fits | No table: a function (shape 2) |
| §9 `SIRun` | fits | A task of this kind; `status` is the task's |
| §9 `Proposal` | fits | Events of that task: `improve.proposed`, `deliver.*`, `gate.answered`, `improve.applied` |
| §9 `Metrics` | fits | `src/numbers/` |
| §9 Invariants 1 to 4 | fits | 1: counting per (task, agent). 2: the `selfImprovement` field. 3: the task's kind. 4: latest event wins |
| §10 Self-improvement page | fits | Replaces the Improve view. Actions wait for 0.2.9 |
| §10 Scorer detail; Scorers metrics tab | fits | The Measure view grows a per-scorer page and the windowed numbers |
| §10 Run detail, interactive | fits | The task page, as for any task |
| §12 Non-goals | fits, one exception | No automatic adoption; a per-agent threshold; versioned file changes, not memory. Exception: Q7 |
| §13 Open decisions | answered | Proposals: Q1, Q4. Cadence: every `ofs start` poll. Rejected failures: Q5. Whole-task grouping: the `task` group. Age: a setting |

### The acceptance criteria (§11)

| # | Criterion | Local form |
| --- | --- | --- |
| 1 | Opt-in gating | As written, on the `selfImprovement` field of the score |
| 2 | Threshold trigger | As written, with a fake clock and a scripted agent; "the scheduler checks" is one poll of `ofs start` |
| 3 | Age trigger | As written |
| 4 | Per-agent grouping | As written; two tasks, one per agent |
| 5 | Ad-hoc override | `ofs improve run`; "cannot preselect" unless Q7 |
| 6 | Proposal content | The stage's output schema refuses a result without Problem, Solution, a change and its failures |
| 7 | Review-only adoption | No code path applies a change without a `gate.answered` by a person or a merged pull request; a test like the control room's import-graph test checks that the schedule cannot reach the apply function |
| 8 | Reviewer pool | Changed: logins, not e-mails; `gate` mode has no pool |
| 9 | Threshold bounds | `ofs validate`: 0 and 51 are errors |
| 10 | No recursion | A test that no task with an `origin.kind`, and nothing in the benchmark store, is ever due for scoring |
| 11 | Loop closes | Numbers per factory digest and per window, with `n`; never "improved" below a stated `n` (hard problem 1) |
| 12 | Guidance cap | `ofs validate`: a body over 16,384 bytes is an error |

## Configuration

**What Warp's schema allows (ran).** The open spec's `factory.schema.json` and
`scorer.schema.json` forbid unknown properties and allow `x-…` keys. Neither the vendored
v0.2.0 files nor the three schema files fetched from the spec's repository at commit `131a6e0`
(2026-12-18: factory, scorer, settings) mention `selfImprovement`. The keys of §8 are the hosted
product's, not the open spec's. Decision 152's reasoning stands: this runtime does not give a
meaning to another vendor's key.

```yaml
# factory.yaml
x-ofs:
  selfImprovement:
    failedRunThreshold: 25       # 1 to 50; default 25, as the spec has it
    maxFailureAgeDays: 7
    schedule: false              # true: `ofs start` may start runs (Q6)
    maxRunsPerDay: 2
    review: gate                 # gate | pullRequest
    reviewers: []                # forge logins; pullRequest mode only
    includeUnvalidated: false    # Q11
```

```yaml
# scorers/<slug>/scorer.md, frontmatter
x-ofs:
  selfImprovement: true          # replaces x-improve (Q9)
```

`self-improvement/agent.md` and `self-improvement/skills/<name>/SKILL.md` live at the spec's
paths. The loader reads the resource folders it knows by name (read: `src/load/loader.ts`,
whose layout warnings are about entries *inside* those folders, [`validation.md`](../validation.md)),
so a `self-improvement/` folder is not looked at today (inferred from that reading; not run), and
adding it to the loader is ordinary work.

| Field of `agent.md` (§8.2) | Here |
| --- | --- |
| `model` | Accepted. With a machine role `self-improvement` mapped, the role wins, as for every worker with a role |
| `runner` | Refused unless local execution is acknowledged, the rule for workers |
| `secrets`, `mcpServers` | Must be empty or absent: the runtime injects no secret and gives this run no server. Anything else is an error, because the runtime rejects what it cannot enforce |
| `spawnableBy` | Must be absent or `[]`: no worker here can start another agent |
| `workerRole`, `agentType`, `harness` | Rejected, as in the spec |
| Body | Guidance, at most 16,384 bytes |

When the open spec gains these keys, the runtime reads the standard ones and keeps `x-ofs` for
what is local (`schedule`, `maxRunsPerDay`, `review`).

**Q9.** Rename the scorer's `x-improve` to `x-ofs.selfImprovement`, with a validation error
that names the new key for one version. *Recommended: yes.* No factory or example in this repository sets either key (ran).

## What happens to the current model

| Part (read: [`improve.md`](../improve.md)) | Fate |
| --- | --- |
| The mechanical check, `loosen.ts`, `validate.ts` (decisions 160, 161) | **Kept**, as the check of the `propose` stage and again at approval. `self-improvement/**` added to the refused paths |
| The worktree or copy, one commit by the runtime, ids-only message (`workspace.ts`; decisions 158, 159) | **Kept** |
| Signals (`signals.ts`, `excerpts.ts`; decisions 151, 153) | **Kept as evidence**, written into the run's evidence folder for the failing tasks. No longer a trigger |
| The command class shared with Numbers (decision 190) | **Kept**; it is in `src/model/commands.ts` |
| Patterns, candidates, roll-ups, thresholds `minSignals` / `minTasks` (`patterns.ts`; decisions 154, 155) | **Removed** as the loop's input. Q12 keeps the report |
| `ofs improve --report` | **Changed** to `ofs improve status` (the pool). Q12 |
| `ofs improve` (one session), `prompt.ts`, `propose.ts` | **Replaced** by the task and `ofs improve run` |
| `ofs improve list` | **Kept**, reading the tasks of this kind |
| `ofs improve dismiss` | **Replaced** by `reject` at the gate |
| `proposal.json` records (`records.ts`, `record-write.ts`; decisions 156, 157, 182) | **Removed.** Existing records stay on disk and are listed read-only as "before 0.x", never counted |
| `x-ofs.improve` (`minSignals`, `minTasks`, `worker`, `maxTurns`; decision 163) | **Replaced** by `x-ofs.selfImprovement` and `agent.md`. `maxTurns` becomes the stage's `maxAttempts` |
| A judge counts only when validated (decisions 35, 151) | **Open**: Q11 |
| Human-only start; agents denied `ofs improve` (decisions 165, 240) | **Kept** for `run` and `adopt`; the schedule is the runtime's own start and is new |
| Bench commands printed in the record (decision 164) | **Changed**: `ofs improve bench <proposal>` runs them (hard problem 1) |
| The Improve view and `GET /api/improve` | **Replaced** by a Self-improvement view on the same base |

Decisions this reverses or narrows: 150 (schedule, budget, replay), 151 (signals as the input),
152 (the key's name, not its reasoning), 154, 155, 156, 157, 161 (product code), 163, 164; and
the roadmap line under "Not planned".

**What a factory that uses `ofs improve` today does to move.** Little, because little is in
use (ran: a search of `factory/` and `examples/`): no factory here declares `x-ofs.improve` or a
scorer with `x-improve`, this repository's factory has no scorer at all, and the one real
proposal was made on a copy of the dogfood home and never merged (read:
[`dogfood.md`](../dogfood.md)). What `ofs improve` used so far were the hard signals, which need
no setting.

1. A factory that does set `x-improve: true` on a scorer or `x-ofs.improve` renames them;
   `ofs validate` names both.
2. Nothing to migrate in the data. Signals were never stored; proposal records that exist stay
   readable and inert. Remove an old proposal's branch and worktree with the git commands
   `dismiss` already prints.
3. `ofs improve --report` → `ofs improve status`; `ofs improve` → `ofs improve run`;
   `ofs improve dismiss` → answer the gate.
4. Write a scorer and opt it in. With none the loop is idle (§8.4), and a factory whose
   improvement so far came from hard signals alone gets nothing from the new loop until it has
   one: that is the real cost of the move, and the reason for Q12.
5. Documents: `improve.md` rewritten; `measure.md` (automatic scoring), `cli.md`, `events.md`,
   `ui.md`, `validation.md`, the README's "Measure and improve" and "Known limits".

**Q12.** The hard-signal report costs nothing and found the two real problems of the dogfood
log (permission denials, the review loop) that no scorer was looking for. *Recommended: keep it,
moved*: the same patterns as a section of the Numbers view and `ofs improve status --signals`,
as a way to decide which scorer to write. A further step, not proposed now: built-in scorers
computed in code ("was work sent back", "was a command denied") that write `score.recorded`
with no model, so hard facts enter the pool as validated-by-construction failures.

## What is really hard

Ranked. Each has the reason and at least one way through. Ordinary work is not listed; what
looked hard and is not comes after.

### 1. Knowing that a change helped, and what to do until there is volume

**Why.** Two things, and only one of them passes with time.

- *The one that stays.* There is no control group. After adoption every task runs under the new
  factory, the task mix differs from week to week, and a model changed in the machine's role
  mapping moves the scores without changing the factory at all (the mapping is outside the
  digest; read: [`execution.md`](../execution.md)). A pass rate that rises after a merge is a
  description, not a cause, at 20 tasks and at 2,000. This is the measurability the spec sells
  (§7), and a rising line alone does not deliver it.
- *The one that passes.* The spec's figures are sized for steady use: 25 distinct failures per
  agent at a sampling rate of 10 percent, "11 builder runs" that share a cause (§5.2), at least
  10 cases to avoid fitting one piece of feedback (§4.1). The dogfood record lists 19 tasks in
  total (ran: a count of its table), after a few days of work. The owner expects far more once
  the factory builds the factory, and the design is sized for that, not for today. The open
  point is what the loop does in the meantime and in any quiet factory.

**The main path is the spec's, unchanged.** `samplingRate` per scorer with its default of 10,
`failedRunThreshold` with its default of 25, the age of 7 days. Nothing in the defaults is
lowered for one machine. A factory in daily use reaches the count; the run then has the number
of cases the spec's pattern-finding assumes, and trends have an `n` worth reading.

**What a factory with few tasks sees meanwhile**, said plainly:

- Most finished tasks are not scored (9 in 10 at the default rate), and the count trigger does
  not fire. `ofs improve status` says so in figures: per agent, the open failures against the
  threshold, the scored tasks of the last 30 days, and that at this rate the count is not
  expected to be reached.
- The only scheduled start is the **age trigger**, a week after a first failure, with one to
  three cases. That is the spec's own rule (acceptance 3) and it is kept; it is also the
  overfitting §4.1 warns of. So the run is told how many cases it has, "no common cause" is a
  first-class result (`examined`), and a proposal made from fewer than 10 cases is marked **thin
  evidence** in its first line, in the inbox and in a pull request's title.
- Every number of §7 reads "too few tasks to say" under a stated minimum, and shows its `n`
  when it shows a figure. No view says "improving" on five tasks.
- Nothing else happens by itself. The loop is quiet, and says why.

**The alternate way, on a person's command.** For a factory with few tasks, and for the control
group no volume gives:

- **Score more, by hand.** `ofs score <task>` and `ofs score --due --ignore-sampling` score
  tasks the sampling left out; a person who wants every task of one scorer judged raises that
  scorer's `samplingRate`, which is their setting. `ofs improve run` starts a run without the
  threshold (§4.2).
- **A paired replay of the tasks that failed.** A failing task's log holds its request and the
  base commit of its workspace (`workspace.prepared`; read). From a proposal's failures the
  runtime can write a benchmark suite: those requests, pinned to those commits, scripted gate
  answers taken from the answers the log holds, two configurations (the factory at
  `origin.base` and the proposed folder), scored by the same scorers. `ofs improve bench
  <proposal>` runs it. Same tasks, same judge, two factories: that is a control, and it is what
  §7 means by benchmarking before applying. It needs `ofs bench` to run the factory's scorers
  on trials, and it reverses decision 150's "no replay", by a person's command only, because it
  costs twice the failed tasks. The generated suite holds requests and gate answers, which are
  log text: it is written under `$OFS_HOME`, never into the factory's `benchmarks/`. A handful
  of paired tasks is still thin, but it is evidence of the right kind, and it stays useful when
  volume comes, because it answers "did this change do it" where a trend cannot.
- **Say the `n`.** Every proposal carries `evidenceStrength` (failures, distinct tasks,
  validated or not). Every number of §7 is shown per factory digest (`factoryDigest` on
  `task.created` splits before from after exactly, for what the digest covers) with its `n` and
  an interval. A task accepted onto a new digest mid-flight belongs to neither side. These
  rules cost nothing and apply at every volume; at low volume they are most of what a reader
  gets.

**Q10. Decided by the owner (relayed 2026-12-19): the defaults are the spec's.** Sampling 10,
threshold 25, age 7 days; no lower defaults for one machine. Left open under this number: what
an age-triggered run with fewer than 10 cases does. *Recommended: it runs and its proposal is
marked thin evidence*, as above; the stricter choice is that the schedule holds such a group
until a person runs it (`x-ofs.selfImprovement.minCasesForSchedule`), at the price of departing
from acceptance 3.

**Q13.** The paired replay as the alternate way, on a person's command. The owner agreed that
there is to be an alternate way; this is the form proposed. *Recommended: yes*; without it
acceptance 11 ("the loop closes") rests on a trend with no control.

### 2. The loop's only input is a judge nobody has checked, on the owner's own sign-in

**Why.** The spec feeds the agent nothing but scorer verdicts. Here every scorer is unvalidated
(D5; decision 35 says such a score "is an opinion"), and decision 151 kept opinions out of the
loop for that reason. Take the spec as written and the factory rewrites itself on unchecked
opinions; keep decision 151 as written and the pool is empty for ever, because validating one
scorer means a person labelling 20 tasks in a YAML file, and nobody has. Two more local facts
sharpen it. The judge runs on the same sign-in and rate limit as the work it judges, so scoring
every task competes with tasks, and a strong judge model roughly adds a turn of the task's size
per scorer. And the loop optimises against its judge: a run rewards prompts that make the judge
pass, which is not the same as better work. The mechanical check already forbids touching
scorers; it cannot forbid writing to please them.

**Ways through.**

- **Scheduled runs count validated scorers only; a person may run on the rest, marked.** That
  is decision 151 kept, with `includeUnvalidated` as today's `--include-unvalidated`. An
  unvalidated proposal says so in its first line and in the inbox.
- **Make validation cheap enough to happen, and strict enough to mean something.** What exists
  (read: [`measure.md`](../measure.md)): a person writes labels for at least `minSamples` (20)
  scored tasks into a YAML file and runs `ofs score agreement`; the scorer is validated at 0.8
  agreement, and the record is bound to the rubric's digest. Nobody has done it for any scorer.
  Six changes, the owner's question "how would we validate the judge?" answered in full:
  - *A labelling walk.* `ofs score label <scorer>` in the terminal, and the same in the Measure
    view once the page can write (0.2.9). It shows what the judge was shown
    (`src/measure/evidence.ts`) and **hides the judge's verdict until the person has answered**;
    a person who sees the verdict first agrees with it more often than they would alone. Each
    label is stored with who gave it and how (`by`, `channel`, `interactive`), as an answer is.
  - *Agreement where the loop reads it.* The loop consumes failures only. In a factory where
    nine tasks in ten pass, a judge that always says "pass" agrees with a person 0.9 of the
    time and is useless. So the walk draws its sample about half from tasks the judge failed
    and half from tasks it passed, and the record states agreement on each half. A scorer feeds
    the schedule only when its agreement on the failed half meets the threshold. Cohen's kappa
    is computed today and used for nothing; it is shown beside both.
  - *Labels a person already gives.* A review that requests changes, a `rework` at a gate and a
    kickback are a person's judgement of a task, already in the log. A scorer can name one as
    its label source (`x-ofs.validation.labelsFrom`, with a map from the answer to a label)
    when its question is the same question. Only an answer a person typed counts
    (`interactive: true`), the rule the autonomy policy of 0.2.12 sets for its own labels; an
    answer an agent entered is not a label.
  - *The judge against itself, first.* `ofs score consistency <scorer>` scores the same ten
    tasks twice in new conversations and reports how often the two labels agree. A judge that
    disagrees with itself cannot agree with a person; fixing the rubric is cheaper than twenty
    labels wasted on it.
  - *A record that goes stale when the judge changes.* The rubric digest covers the rubric's
    text and its labels (read: `rubricDigest` in `src/measure/scorers.ts`), not the model. A
    scorer moved to another model keeps its validation today. The record should be bound to the
    model and adapter as well, and a role mapping that changes the judge should void it.
  - *A judge from another model family than the worker it judges*, where the machine has one,
    so that it does not grade its own habits (roadmap O9 asks the same for the autonomy judge).
  `minSamples` stays a setting; the view shows `n` beside the state, so a scorer validated on 8
  samples is seen as that.
- **Score when idle, under a cap.** Due scores are worked off only when no task waits for a run
  slot, with `maxScoresPerDay`; the judge model is the scorer's own choice and the documents
  recommend a small one. Background spend is shown as its own number from the first patch, so
  the cost is seen before the loop depends on it.
- **Keep facts beside the opinion.** The run's evidence holds the hard signals of each failing
  task, and the paired benchmark has code checks as its outcome (decision 35: pass or fail comes
  from checks, the judge is a second column). A proposal that pleases the judge and fails the
  checks shows as that.

**Q11.** Unvalidated scorers and the schedule. *Recommended: validated only for the schedule,
any scorer for `ofs improve run --include-unvalidated`.* The other answer (follow the spec, no
validation) is a real option for an owner who reads every proposal anyway; the cost is that the
loop's premise is unmeasured.

### 3. The factory changes under the tasks that run under it

**Why.** Three separate things, all from E7 (decisions 256 to 260).

- *Adoption stops work.* Applying a proposal changes the factory's files, so every unfinished
  task stops with `factory.changed` until a person runs `ofs accept`. That is E7 working. But
  the loop makes factory changes routine, and with triggers (0.2.7) starting tasks unattended,
  a merge on GitHub followed by a pull stalls the whole factory until someone notices.
- *The digest does not cover what proposals change most.* Skills (`SKILL.md`) and any script a
  check runs are outside the digest (read: [`execution.md`](../execution.md), "What it does not
  cover"), and "prefer creating a reusable skill" is the spec's own example of guidance (§8.2).
  A skill-only proposal changes behaviour with no `factory.changed`, no `ofs accept`, and no
  split between before and after in any number.
- *Approved is not applied.* Described under [review](#6-review-and-adoption): the factory is
  the folder on disk, and a merged pull request is not that.

**Ways through.**

- **Adoption and acceptance in one gesture.** `ofs improve adopt` (Q4) lists the tasks the
  change will hold and takes `--accept-all`, which is `ofs accept --all` by the same person in
  the same command. In `pullRequest` mode the runtime sees "merged, not applied here" and shows
  it with the pull command; when the files move, the holds appear as they do today.
- **Extend the digest to the skill files** a worker loads and to `self-improvement/**`. It
  changes decision 256 and makes a skill edit a held change like a prompt edit, which is what a
  reader of E7 would already expect. Until then, a proposal that changes only undigested files
  is marked "not tracked by the digest" and its before-and-after split falls back to the time of
  `improve.applied`.
- **Later, if adoption becomes frequent: tasks finish under the factory they started with.**
  The digest is taken over a canonical form of the resolved factory; storing that form as a
  blob at `task.created` would let a task run to its end under its own version and make
  `ofs accept` a choice, not a stop. That is a change to E7 itself and is not proposed here.

**Q14.** Skills in the factory digest. *Recommended: yes*, in the patch that adds applying.

### 4. A person's review is a convention here, not a boundary

**Why.** The spec's guarantee is "nothing is adopted without human review", held by a hosted
service with accounts. Here the agents run as the owner's OS user. The human-only guard "is not
a security boundary" (read: [`cli.md`](../cli.md), "Who can answer a gate"): a process can drop
the marker variables, fake a terminal, or append a `gate.answered` to the log, and `ofs verify`
cannot tell. Every gate has this limit. The stake is different for this one: an ordinary gate
passes one change to the product; this gate passes a change to the instructions, permissions
and checks of every later task. The dogfood record adds that every gate of this repository's
factory in the dogfood record was entered by the foreman agent, not typed by a person (read:
[`dogfood.md`](../dogfood.md); roadmap U1, V1), so "a person reviewed it"
is, in practice, often "the log says who did".

**Ways through.**

- **The mechanical check is the part that does not rest on the reviewer.** A change that
  loosens a gate, a check, a limit, a permission, review, proof or a scorer never reaches the
  gate at all (Q2). What an approval can let through is then prose and additions.
- **Put the decision outside the machine when there is an outside.** In `pullRequest` mode the
  approval is the forge's merge, under branch protection and CODEOWNERS, which an agent on this
  machine cannot fake with the access the runtime gives it (agents may not push; the runtime
  pushes only the task's own branch, decision 234). This is the strongest form available and the
  reason to offer the mode, not convenience.
- **Never let the schedule reach the apply path** (acceptance 7, as an import-graph test), deny
  agents `ofs improve run` and `adopt` in the default permission policy as decision 240 does
  for today's commands, and show `interactive` and `channel` on every approval in the inbox, so
  an approval that no terminal typed reads as that.
- **Say what is left.** The documents state that in `gate` mode a process running as the owner
  can approve, as they state it for every gate.

### 5. The run must read everything and may write to a public place

**Why.** To diagnose, the agent needs transcripts, and transcripts hold whatever the tasks saw:
requests, file contents, command output, a path of this machine. Its output goes into a factory
folder that may be in a public repository (this one is) and into a pull request. Decision 159
keeps log text out of commits by letting the runtime write the message from ids; the spec's
"Regressions addressed" wants links to runs and scorer results in the pull request (§5.2), and
its Problem statement is written from the evidence.

**Ways through.** The evidence folder is built by the runtime from what a judge already gets,
bounded and cut as `src/measure/evidence.ts` cuts it, and is outside the worktree, so it cannot
be committed. The commit message and the pull request's body are the runtime's and hold ids and
counts; Problem and Solution are outputs of the task, shown on this machine. The changed files
are the agent's words, as today, and the reviewer is told to read them as text that may
paraphrase a log.

**Q8.** Whether Problem and Solution go into the pull request's body. *Recommended: no by
default*, with `x-ofs.selfImprovement.publishRationale: true` for a private repository.

### Looked hard, is ordinary

- **A schedule with no always-on service.** A level-triggered condition over the log, tested at
  the poll `ofs start` already has (decision 275). Nothing is missed while the machine is off.
- **Where the keys live.** `x-ofs`, by the rule every extension follows; the files sit at the
  spec's paths.
- **Identity with no accounts.** A synthetic worker and a machine role. The reviewer pool is the
  only part that does not apply.
- **What the read-only control room must become.** One new view and new numbers on the existing
  base, with every action shown as a command to copy, which is what the Improve view does today.
  The buttons (Run now, approve, reject, a label) are the write path 0.2.9 already plans; this
  feature adds routes to it, not a second design. The page needs no new base part beyond a
  generic "action, or its command when the page is locked".
- **The data model.** No new table and one new column: failures and proposal states are
  functions of the logs.

## Build order

Each patch can be built, tested and tagged by itself. They are named SI-1 to SI-8, with SI-3b
beside SI-3; where they
sit among 0.2.5 to 0.2.13 is the owner's call. The manual path (SI-1 to SI-4) depends on nothing
that is not already tagged.

| Patch | What | Depends on | Size |
| --- | --- | --- | --- |
| **SI-1** Config and validation | `x-ofs.selfImprovement` with the spec's defaults (threshold 25, age 7 days; `samplingRate` untouched), the scorer key, `self-improvement/agent.md` and its skills in the loader, every rule of the configuration tables (acceptance 9, 12), `x-improve` and `x-ofs.improve` as errors that name the new keys. No behaviour | Q9 (Q10 decided) | Small |
| **SI-2** Scores arrive by themselves | "Due" as a pure function; `ofs score --due`; `ofs start` works due scores off when idle, under `maxScoresPerDay`; `selfImprovement` and `trigger` on `score.recorded`; background spend as numbers (judge turns apart) | Nothing. C1 recommended: unattended paid turns | Medium |
| **SI-3** The pool | Failures and their states as pure functions in `src/numbers/`; `ofs improve status`, which also says when the count will not be reached at the current rate; windowed pass rates with `n` and "too few tasks to say"; the thin-evidence mark; `GET /api/self-improvement` and the Measure routes, read-only. Eval: acceptance 1, the counting rules, a re-score that flips | SI-2 | Medium |
| **SI-3b** A judge that can be validated | `ofs score label` (blind, stratified by the judge's verdict), agreement per half and the failed-half threshold, `ofs score consistency`, `labelsFrom` for gate and review answers a person typed, the record bound to the judge's model. The label button in the page comes with SI-8 | SI-2. Q11, Q15 | Medium |
| **SI-4** The run as a task, by hand | The built-in blueprint; `origin` on `task.created` and `tasks.kind`, with `listTasks` leaving runs out by default; the synthetic worker; the evidence folder; the mechanical check as the stage's check; the `adopt` gate; `ofs improve run`, `list`; factory-definition proposals on a local branch; the old session, records and pattern trigger removed; `improve.md` rewritten. Eval with the scripted agent: acceptance 4, 5, 6, 7, 10; a refused loosening; a crash after each step | SI-3; Q1, Q2, Q7. 0.2.3 (tagged) | Large |
| **SI-5** Applying, and the forge | `ofs improve adopt`; the check again at approval; `improve.applied` and the states; skills in the digest; `pullRequest` mode with a draft pull request and a wait on its state; "merged, not applied here"; the product-code route (a task started on approval) and the machine note | SI-4; Q3, Q4, Q8, Q14. 0.2.4 (tagged). 0.2.5 recommended: it builds the wait on a pull request's state and the identity that opens it (O15) | Medium to large |
| **SI-6** The schedule | The trigger at each poll, the caps, `schedule: true`. Eval with a fake clock: acceptance 2, 3; no second run for an agent in flight; the schedule cannot reach the apply path | SI-4; Q6. **0.2.7**: one scheduler and one way to record a start nobody typed (O2). 0.2.6 recommended: a proposal's pull request and a task now meet on `factory/` | Medium |
| **SI-7** The alternate way: measuring a proposal on command | `ofs score --due --ignore-sampling`; `ofs bench` runs the factory's scorers on trials; `ofs improve bench <proposal>` writes and runs the paired suite from the failures; numbers per factory digest with intervals. One real run on this repository's factory, recorded in `status.md` | SI-5; Q13. Costs model credit | Large |
| **SI-8** The page acts | The Self-improvement view's buttons (Run now, approve, revise, reject), labelling a verdict in the Measure view, the pending badge, behind the PIN | SI-4; **0.2.9** and the rebuilt page. The thread to a run: 0.2.10 and 0.2.11 | Medium |

Read-only views (the Self-improvement inbox, the scorer page) come with SI-3 and SI-4 as thin
views on the kit; the owner has said the views will be redesigned, so they get the data and the
tests, not polish.

Of the roadmap's open items this closes D4 (weak judgement, no suite, squash merges unseen) and
gives D5 (no validated scorer) and V5 (a proposal benchmarked, merged and measured) a path.
SI-1 to SI-6 are the spec's path and need volume to show anything; SI-7 is what makes the loop
worth using before the volume is there, so a factory with few tasks may want it before SI-6. It
pulls nothing forward that 0.2.x does not already plan, except that C1 (a cut turn is in no cost
sum) matters more once judge turns and runs start by themselves.

## Questions for the owner

| # | Question | Recommendation | Needed before |
| --- | --- | --- | --- |
| Q1 | A run is a task of the factory's store with a kind; the JSON records go | Yes | SI-4 |
| Q2 | Keep the mechanical check as a refusal, beyond the spec | Keep | SI-4 |
| Q3 | Product-code proposals become tasks of the factory | Yes | SI-5 |
| Q4 | `ofs improve adopt` merges into the person's checkout when it is clean | Yes | SI-5 |
| Q5 | A rejected proposal's failures are retired, its reason kept for the next run | Retire | SI-3 |
| Q6 | Reverse decision 150: a schedule with caps, off by default | Yes | SI-6 |
| Q7 | Keep `--agent` and `--task` on the manual run, against §4.2 | Keep | SI-4 |
| Q8 | Problem and Solution stay out of a pull request's body by default | Stay out | SI-5 |
| Q9 | Rename `x-improve` to `x-ofs.selfImprovement` on a scorer | Yes | SI-1 |
| Q10 | Decided: the spec's defaults (sampling 10, threshold 25, age 7 days). Open: an age-triggered run with under 10 cases | It runs, marked thin evidence | SI-3 |
| Q11 | The schedule counts validated scorers only | Validated only | SI-3 |
| Q12 | Keep the hard-signal report, moved to Numbers and `status --signals` | Keep | SI-4 |
| Q13 | The alternate way for low volume: a generated, paired replay of the failed tasks, on a person's command | Yes | SI-7 |
| Q14 | Skill files enter the factory digest | Yes | SI-5 |
| Q15 | A scorer is validated on its agreement over the tasks it failed, not overall; a model change voids the record | Yes | SI-3b |

## Sources, and what was not verified

- **Read:** the spec, whole; the UI specification and the mock-up beside it, for the
  Self-improvement, Scores, Benchmarks and Settings pages; in this repository `improve.md`,
  `measure.md`, `benchmarks.md`, `events.md`, `cli.md`, `ui.md`, `execution.md` (the factory a
  task runs under; workspaces), `delivery.md`, `dogfood.md`, `roadmap.md`, `status.md`,
  decisions 35, 36, 82, 150 to 165, 256 to 260, 275; `src/runtime/start.ts`, `src/exec/store.ts`
  (areas), `src/load/loader.ts`, `src/numbers/measure.ts`, the vendored schemas, and this
  repository's `factory/factory.yaml`.
- **Ran:** a search for callers of `scoreTask` (one, the CLI command); a search for users of a store area
  (one, `src/measure/paths.ts`); a search of `factory/` and `examples/` for the improve keys
  (none); a count of the tasks in the dogfood table (19); a listing of the
  properties of the vendored factory, scorer, automation and worker schemas; a fetch of the
  factory, scorer and settings schemas of the open spec at commit `131a6e0` and a search of them
  for `selfImprovement` (absent). No runtime command was run against any home and no model was
  called.
- **Not verified:** that the rest of the open spec's repository (its prose, its other schema
  files) does not mention the keys; that `gh pr view` reports a squash merge as merged (general
  knowledge of the tool, not run); whether the loader really passes over a `self-improvement/` folder without a diagnostic; whether
  Warp publishes a schema for `agent.md` and under what licence; how the three adapters behave with an evidence folder outside
  the worktree under the permission policy; any cost figure for automatic scoring. The modules
  under `src/improve/` and `src/measure/` were read through their documents and file lists, not
  line by line.

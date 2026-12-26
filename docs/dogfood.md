# Dogfood record

This repository is changed through its own factory ([`factory/`](../factory/factory.yaml)). This page
holds what is in force: how many tasks run at once, what each failed task was fixed with, and what
was learned that still decides something. What happened to the tasks, day by day, with their times and
costs, is in [the record of December 2026](history/dogfood-2026-12.md), newest first.

## How many tasks at once

The number the foreman's procedure (`CLAUDE.md`) points to. `limits.parallelRuns` in the home's
`config.yaml` is the ceiling the runtime enforces; this table is what was shown to work.

| Tasks at once | Shown | Where |
| --- | --- | --- |
| 1 to 3 | held | [The tasks of 2026-12-19](history/dogfood-2026-12.md#later-tasks-2026-12-19) |
| 4 | held once, on 2026-12-21 | [Batch 1](history/dogfood-2026-12.md#batch-1-four-tasks-2026-12-21) |
| 5 and 6 | held on 2026-12-24 | Batch 9 below; [the day](history/dogfood-2026-12.md#six-tasks-at-once-2026-12-24) |
| 6 to 8 | broke on 2026-12-20, when agents ran the whole suite themselves and a run took 70 to 150 s | [0.2.5 and the tasks beside it](history/dogfood-2026-12.md#025-and-the-tasks-beside-it-twelve-tasks-and-four-hours-lost-to-a-loop) |
| 8 | did not hold on 2026-12-23: the machine carried it, the landing did not | Batch 8 below; [the day](history/dogfood-2026-12.md#eight-tasks-at-once-and-a-merge-queue-that-stood-for-hours-2026-12-23) |
| 7 to 12 | held on 2026-12-24 from 14:00 to 22:20 UTC; then a change to how tests run broke the check, with five tasks open | Batch 10 below; [the day](history/dogfood-2026-12.md#up-to-twelve-at-once-and-a-change-to-the-tests-that-broke-the-check-2026-12-24) |

Since then the suite takes about 30 s, the implementer may not run the whole gate, and the
runtime runs it after each implementation turn and again at the landing. One task alone on
2026-12-21 (`t-k999kv`): the install and the gate after implementing took about 60 s together.

**A batch holds when** no check fails on a test the change did not touch, no check step is
killed, the checks stay near their time with one task running, and no turn passes the limits of
the procedure. When a batch held, the owner raises the number by one. When it did not, no more
tasks are started, one affected turn is read from start to end, and that cause is fixed before
the next batch. Heavy checks take turns through the machine's work pool
([`work-pool.md`](work-pool.md)).

| Batch | Date | At once | Highest load (1 min) | Checks: time and result | Held |
| --- | --- | --- | --- | --- | --- |
| 1 | 2026-12-21 | 4 | 48 | After implementing: 26 runs, 5 to 72 s, mean 52 s; 23 passed, and the 3 that failed were the change's own. At delivery: 8 runs, 51 to 98 s, all passed. No step was killed. | yes |
| 2 | 2026-12-21 | 3 (two, then a third 50 minutes later) | 41, with the foreman's own test runs and a subagent's beside the tasks | After implementing: 21 runs, 2 to 69 s, mean 46 s; 18 passed, and the 3 that failed were the change's own. At delivery: 2 runs, 54 and 109 s, both passed. No step was killed. | yes |
| 3 | 2026-12-21 | 2 | 12 | After implementing: 6 runs, 45 to 55 s, mean 52 s; 5 passed, and the one that failed was the change's own. At delivery: 2 runs, 61 and 62 s, both passed. | yes |
| 4 | 2026-12-21 | 2 | 14 | After implementing: 5 runs, 47 to 56 s, mean 52 s; 4 passed, and the one that failed was the change's own. At delivery: 2 runs, 61 and 62 s, both passed. | yes |
| 5 | 2026-12-21 | 1, then 1 | 9 | After implementing: 5 runs, 4 to 56 s; 4 passed, and the one that failed was the change's own. At delivery: 3 runs, 62 s each, all passed. | yes |
| 6 | 2026-12-22 | 2 (`X-controls`, `X-data-parts`) | not recorded | The times of the check steps were not collected. No step was killed, and no check failed on tests the change did not touch. | yes |
| 7 | 2026-12-22 | 1, then 1 (`X-renderer`, `X-shell`) | 9.8 | The checkpoint after implementing took 67 to 69 s on `X-shell`. No step was killed. | yes |
| 8 | 2026-12-23 | 8 (`X-zone-tests`, `X-say`, `X-ci-seen`, `X-delivery-revision`, `X-doctor-read`, `X-autonomy-shadow`, `X-notifier-plugin`, `X-checkpoints`) | not recorded for the batch; about 10 hand-built branches were checked and landed beside it | The check steps were not the fault: no step was killed and no task failed in a check. All eight were delivered and shipped. Four landed by the factory; four failed in `land` at its two-hour limit. | no |
| 9 | 2026-12-24 | 6, refilled as tasks ended (13 tasks from 05:55 to 08:45 UTC) | not recorded | After implementing: 29 runs, 93 to 175 s, mean 134 s; 25 passed. Three of the 4 that failed were the change's own (one to two modules over a command's ceiling); the fourth failed on a test its change had not touched, two worktrees made at the same moment (`X-worktree-race`). At delivery: 27 runs, 122 to 236 s, mean 168 s, all passed. No step was killed. | yes, with that one race |
| 10 | 2026-12-24 | up to 12, refilled as tasks ended (14:00 to 24:00 UTC) | 78 | The whole check after implementing: 88 runs, 3 to 454 s, mean 293 s; 73 passed. To 22:20 UTC the 5 that failed were the change's own (a type error, a lint error, three times a module ceiling). From 22:23 to 23:18 nine failed on 60 s timeouts in tests the change had not touched, after pull request 336 let 40 test files run their tests beside each other. Since pull request 349 (23:24): 9 runs, all passed. No step was killed. | yes to 22:20; no from 22:23 to 23:24, and the number was not the cause |

## Failed tasks: cause and fix

Every task that ended as failed gets a row here, with the cause found by reading the task and
not its stage times, the fix, and where the fix acts. The aim is that the share of failed tasks
goes down, and that no cause appears twice after its fix.

| Day (UTC) | Tasks started | Failed | Share |
| --- | --- | --- | --- |
| 2026-12-17 | 12 | 1 | 8% |
| 2026-12-19 | 17 | 4 | 24% |
| 2026-12-20 | 12 | 2 | 17% |
| 2026-12-21 | 15 | 2 | 13% |
| 2026-12-22 | 17 | 0 | 0% |
| 2026-12-23 | 16 | 5 | 31% |
| 2026-12-24 | 84 | 15 | 18% |

The count is of `task.failed` events (one task failed again after a gate and is counted on both
days). On 2026-12-24 ten of the 15 are one task, `t-qtke6c`, which was retried ten times
while main moved under it (a row below); by tasks it is 6 of 84, 7%. A task that was cancelled by a person is not in it: of the 8 cancelled, 7 were cancelled on
2026-12-20 while their agents ran the whole suite against each other, which is the second cause
below.

| Cause | Tasks | Fix | Where it acts | Seen again after the fix |
| --- | --- | --- | --- | --- |
| The review had no end: with no criteria to judge against, each review found something new, and the implementer ran out of visits. | `t-ecsu23`, `t-62a9e7`, `t-7pbue5`, `t-mvqf26`, `t-xhk6kn`, `t-63586t` | A review against the task's acceptance criteria and a short list of blocking kinds (decisions 418 to 423), on for this factory since 2026-12-21. | The runtime's review brief; every task is started with `--criteria`. | No, in 11 tasks: all 11 were approved, 5 on the first review, 4 on the second and 2 on the third. |
| The check was the whole suite, and several tasks ran it at once on one machine until it failed on tests the change did not touch. | `t-zvqg4g` (read from the record of that day, not from its turns) | Checks that take turns, a faster suite, the stage's prompt telling the agent to run the tests of what it changed, and the foreman's limits in `CLAUDE.md`. | The runtime's check queue, the implementer's prompt, the foreman. | No. |
| This factory's first setup step ran in the workspace folder, not the worktree. | `t-z3g62a` | The step names the worktree (`cwd`). | `factory/factory.yaml`. | No, in 4 tasks. |
| The landing read a real conflict as one it had already taken in: it compared the branch with the base the forge remembered for the pull request, not with the base as it was, so it waited until the stage's two-hour limit. | `t-mjgpyn`, `t-8uaw3j` | The landing asks the forge for the target branch's tip each time and ends as `behind` when the branch does not hold it (pull request 182). The work was merged by hand as pull requests 178 and 179. | `factory/land/queue.mjs`. | Not yet run again. |
| A healthy pull request waited in a merge queue that other changes kept resetting, and the land stage's two-hour limit ended the task while it still waited. | `t-bnhu43`, `t-drkepp` | The landing ends a wait when nothing has moved for a time (`retry.unchangedSeconds`, pull request 199), and this factory no longer lands through the queue. The causes of the resets are fixed: see [Eight tasks at once](history/dogfood-2026-12.md#eight-tasks-at-once-and-a-merge-queue-that-stood-for-hours-2026-12-23). The work merged from the queue as pull request 169 and inside pull request 181. | `factory/land/queue.mjs`, `factory/factory.yaml`. | The cause can still appear. |
| The review of a page against a design board had no end the implementer could reach in six visits. | `t-rpnryw` | The page was finished by hand outside the factory; pages built to a board are done by hand until 0.3 (the owner, 2026-12-22). Criteria written from the board before the task starts are the fix inside the factory. | The request. | Not run again. |
| A criterion could not be proved inside the stage: it asked for a number over the whole suite, and the implementer's prompt forbade that run with no exception. The attempt to make it was denied by the permission policy, because the command wrote its output under `/tmp`. The review asked for the number until the visits ran out; the work was correct. | `t-69abk9` | The prompt allows a run of the whole suite, through the machine's work pool, when the work needs a result from it, names `test-output/` for a command's output, and says what to do when a criterion cannot be proved in the stage. The work was merged by hand as pull request 203. | `factory/stages/implement.md`. | Not yet run again. |
| The request put a folder out of bounds that a test new on main then asked a change in: every new event type needs its words on the task page, under `app/`. The implementer said it was blocked, in a result only the review read, and the checks were red until the attempts ran out. | `t-8p6j2n` | The foreman lifted the ban with `ofs say` and retried; it landed as pull request 245. Requests no longer forbid a folder without naming that exception. An implementer that is truly blocked asks a person at the gate `blocked` (`X-ask-from-stage`, pull request 282). | The request; the stage `implement`. | Not run again. |
| Main moved while a finished change waited to land, and each time it moved the change passed every stage once more. The visits of the stages count those rounds as they count a change that does not converge, so an approved change ran out of visits, stage by stage: ten failures, each with its own retry, and one of `t-tccfh2` an hour later. | `t-qtke6c`, `t-tccfh2` | The foreman retried both; the first landed as pull request 241. A round that only takes in main does not count, and the limit asks a person (`X-limit-asks`, pull request 317). When main moves, a landing checks only what moved, which takes most such rounds away (`X-land-moved`, pull request 281). | `src/exec/executor.ts`, `factory/land/direct.mjs`. | The cause can still appear. |
| The work was on main already. The foreman started a request from a list that was out of date: the same ticket had landed the day before. The implementer found that in seven minutes and changed nothing; the stage that opens the draft pull request then asked the forge four times, was told each time that the branch held no commit, and the task ended as failed with the forge's sentence as its reason. | `t-wj6q46` | Two, at the two earliest points. The foreman looks for an ended task or a commit on main with the same ticket before starting one (a start script that refuses without `--again`). In the runtime (`X-nothing-to-deliver`, pull request 334): `ofs run` says when a ticket was completed before, a delivery with nothing to deliver is recorded as that and never retried, and this factory routes it through the review to an end as completed. | The foreman's procedure; the delivery (core, a fact) and this factory's definition (the route). | |
| The whole check failed on tests the change had not touched: 60 s timeouts in `test/factory/direct-*` and `mend-check`. Pull request 336, which the foreman had shipped an hour before, let 40 test files run their tests beside each other; under three whole checks at once on this machine those tests no longer fit their limit. Three of the task's four checks failed on that, the fourth on two lint errors of its own, and the attempts ran out. | `t-cc9pep` | Tests marked to run beside each other do so only on the forge (pull request 349). The foreman retried the task with its work kept. A change to how tests run is tried under the factory's own load before `ship`. | `test/helpers/beside.ts`; the foreman's procedure. | Nine whole checks since, none failed. |

**What the runtime records, and what it does not.** A failure is a `task.failed` event with the
step and the reason, and `ofs improve --report` counts failures with the other signals. Nothing
records the cause a person or an agent found, or the fix: that is this table, kept by hand.

## A second factory on another machine

This repository's factory also runs on a second machine beside the first. That machine reads the
factory from a local branch that is never pushed
([config.md](config.md#where-a-factory-is-read-from)) and differs from `main` in two things:

- **The automations `self-healing`, `after-landing` and `issues` stay on the first machine.** Each
  has `enabled: false` on the branch. None of them claims an item before it starts a task, and a
  runtime knows only from its own event log what was started, so two machines would each start the
  same task ([execution.md](execution.md#work-sources-and-the-claim)).
- **Landing stays on the first machine.** One landing checks at a time, but the slot that keeps
  this is a file on one machine and does not reach another ([delivery.md](delivery.md#landing-on-the-factorys-own-check)).
  On the branch the two `land` edges of the stage `ship` say `end`: a task ends there with its
  pull request open, to be landed from the first machine. Nothing hands it over: the stage `land`
  there starts only for that machine's own tasks.

Each machine has its own sign-ins for the agents and for the forge; the runtime signs nobody in.

A coding agent that reaches the second machine over SSH runs `ofs` with `CLAUDECODE=1` set. SSH
does not by default carry the variables by which the runtime knows that an agent runs a command
([cli.md](cli.md#who-can-answer-a-gate)), and without one a command in a terminal counts as a person's.

## Work that arrives by itself: issues labelled `factory`

This factory has one poll trigger (`factory/automations/issues`, decisions 428 to 436). Every ten
minutes `ofs start` lists the open issues of this repository that carry the label `factory` and
were written by an owner, a member or a collaborator, and starts one task for each new one, once.

- **Why both conditions.** The repository is public, and an issue's text becomes the request of
  an agent on the maintainer's machine. Only someone with write access can set the label, and
  the author check keeps a labelled issue of a stranger, or one a stranger edits after it was
  labelled, from starting anything.
- **What an issue needs.** A numbered list under a heading "Acceptance criteria". The request is
  the title and the text before that heading. An issue without the list is refused by the
  factory, and `ofs triggers issues` shows the refusal.
- **Run for real** first on 2026-12-21 ([the first real poll](history/dogfood-2026-12.md#after-the-027-tag-setup-steps-a-first-real-poll-and-two-new-models-2026-12-21)).
- **Limits.** At most one task per poll. The task's ticket key is `I-` and the issue's number.
  The command needs `gh` signed in on the machine. To stop it, set `enabled: false` in the
  automation's frontmatter.

## Landing on its own check

Since 2026-12-24 a task's change lands with `LAND_BY: direct`
([delivery.md](delivery.md#landing-on-the-factorys-own-check)): main's newest commit plus the
change is checked on the factory's machine and pushed to main as one commit. Before that a landing
took the forge's checks twice, once on the pull request and once in the merge queue, and with
several tasks open each waited for the ones before it.

- **What it gives up:** Windows sees a change after it is on main, in the run on the push.
- **What acts on that:** the automation `self-healing` and the stage `mend`
  ([delivery.md](delivery.md#when-the-target-branch-is-red)). Every minute the watch reads the
  required checks of main's newest commits. A failed one starts one task for
  the red stretch, as soon as that check has ended, which runs the check again, finds the commit, and reverts it when the check passes without it, or has it fixed. Other landings wait
  for that task. Its change goes through the `ship` gate like any other, except a revert whose files
  are those of an earlier commit with every required check passed, when its commit was the only
  suspect, the check failed again as it was run again, and `MEND_PROVEN_REVERT` is `land`.
- **Tried for real** twice on 2026-12-24: a red main was mended in 50 minutes and then in 12 min 42 s
  ([the trials](history/dogfood-2026-12.md#landing-on-its-own-check-the-trials-and-the-cost)).
- **What it cannot do:** when several commits could be the cause and the failure shows on Windows
  only, a check on this machine cannot tell them apart, and the gate `mend` asks.
- **What a red browser suite does:** it is not a required check, so it stops no landing. It opens an
  issue with the label `factory`, which starts a task
  ([quality.md](quality.md#a-red-browser-suite-starts-a-task)).
- **What the delivery checks:** a quick check
  ([delivery.md](delivery.md#this-factorys-delivery-check)). The whole one runs before the review, on
  the forge and at the landing.
- **To go back to the merge queue:** the comment at `LAND_BY` in `factory/factory.yaml` lists the
  lines. The queue still takes pull requests made by hand.

## The forge's checks beside the review

An agent on this machine tests on macOS only, and a fault of another system found at the landing costs
a whole round. So this factory opens a draft pull request after `implement`, and the task waits for the
review and for the forge's checks
([delivery.md](delivery.md#the-forges-checks-beside-the-review)): such a fault comes back with
the review's findings. It costs one more run of the checks for each implement round, which is free
here. To turn it off, write `review` for `early_checks` in the `to:` of `implement` in
`factory/factory.yaml`.

## The gate `blocked`: a decision given there reaches the review

On 2026-12-24 a review of task t-t65xtr (ticket I-326) found one criterion without independent proof
and wrote that a person should run the timing or accept the author's record. The implementer asked at
the gate `blocked`, and the answer was `go-on` with the text "accept the recorded timings as meeting
AC2". The next review asked for the same thing again, because nothing it reads told it of the
decision. That cost another round of implement and review and a message by hand. The request for the
fix was wrong about what the reviewer reads: it wanted the decision in the implementer's summary,
which a reviewer never sees. So the runtime now puts the question and the answer into the prompt of
every later review, from the event log ([review.md](review.md#the-review-stage)), and
`factory/stages/review.md` says that such an answer settles the question it answers and that one
which contradicts the request is reported as a high finding. The implementer's summary names the
decision too, for the people who read it.

## Budgets are not measured on a task

On 2026-12-24 a check of the stage `implement` that measures the four budgets of `guarantees.yaml` on
every task was built, tried by hand on this machine, and taken out before it landed. No task ran it.

- **Beside other work the reading is no verdict.** With nothing changed under `src/`, `task-time` was
  5,974 ms of 5,000 in one run and 1,624 ms a moment later. In seven rounds of all four budgets, at
  load averages of 30 to 73, each was kept; a round took 43 to 66 seconds with the build.
- **Alone it costs too much.** With the whole work pool (`ofs exec --weight all`) `task-time` was
  523 ms, in one round. That round waited 301 seconds for the pool to empty, and a stage of another
  task had waited 190 seconds when it ended. Every round of every task would have paid that, for a
  reading that decides nothing.
- **Where the budgets are measured:** in the daily run on the forge, which opens an issue for a
  broken one; the factory polls it and starts a task ([stress.md](stress.md#on-a-schedule)).
- **A measure that needs the machine to itself** takes the whole work pool with
  `ofs exec --weight all`; [guarantees.md](guarantees.md#from-a-factory) says what that does not cover.
- **What came of it:** `scripts/startup-time.mjs` gave the time of a command that failed as if it had
  run. It fails now.

## Budgets are measured after a landing

The automation `after-landing` ([guarantees.md](guarantees.md#this-repositorys-own-factory)) measures
the four budgets on each commit that landed and starts a task for a broken one, beside the daily run on
the forge. It is switched off since 2026-12-25 (D-suite-time-6).

## What landed without an answer

A change that its review approved with only low notes and that touches no guard lands without a person's
answer ([delivery.md](delivery.md#what-lands-without-an-answer)). The foreman reads the list each day, and
the owner can at any time:

```sh
node factory/ship/facts.mjs --list --days 1
```

A change on it that a person should have seen is a finding about the rule: say which fact let it through.

## What the landing sent back

The automation `send-backs` ([improve.md](improve.md#what-the-landing-sent-back)) records for each change the landing
sent back, and each repair of main, what would have caught it earlier.

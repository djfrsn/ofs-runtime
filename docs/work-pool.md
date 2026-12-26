# The work pool

Heavy commands of every task on one machine share a number of **work units**: the checks the
runtime runs for a stage, the command of a command stage, and whatever an agent or a person
runs with `ofs exec`. A command waits until its units are free, so any number of tasks can be
open and only as many test runs go at once as the machine carries. The design and what was
rejected are in [`design/work-pool.md`](design/work-pool.md); the commands are `ofs exec` and
`ofs pool` ([`cli.md`](cli.md#the-work-pool)), the settings are `limits.work`
([`config.md`](config.md)), and a factory's side is `weight` and `OFS_UNITS`
([`execution.md`](execution.md#checks-and-commands-under-the-work-pool-weight)).

## What agents are told

An agent's own test runs and builds go through the pool only when the agent starts them with
`ofs exec`. Whether a factory's agents are told to do that is a setting of the factory, off by
default:

```yaml
x-ofs:
  agentTests:
    queue: false        # default
    prompt: "..."       # optional, replaces the default text
```

- **`queue: false`:** every stage's turn is told "You share this machine with other agents working
  at the same time. Run the fewest tests that verify your work."
- **`queue: true`:** it is told that, and then to run tests, builds and other heavy commands as
  `ofs exec -- <command>`.
- **`prompt`** replaces the whole default text, with the queue on or off. An empty one says
  nothing. The runtime adds nothing to it, so with the queue on your text has to name `ofs exec`:
  without it no command of an agent waits in the queue.

The setting is about agents' own commands only. The checks and command stages of a factory go
through the pool as before, by their `weight`, and `ofs exec` works with the queue off too. The size
of the pool belongs to the machine (`limits.work.units`).

**Before you upgrade:** earlier versions told the agents of every factory to use `ofs exec`. Now
they are told so only where `factory.yaml` says `queue: true`. Add it to keep what you had.

## What this page measures

This page holds what was measured, and what the defaults rest on. Every figure was taken on one
30-core macOS machine on 2026-12-23 while other tasks ran on it; the load average beside each
figure is the machine's, not the bench's. Take them as that machine on that day:
`npm run work-pool-bench` gives yours.

## The size: one unit a core

`scripts/work-pool-bench.mjs` starts 60 jobs at once, each `ofs exec -- node -e <a loop>` that
keeps one core busy for 1.9 s alone, on a scratch home whose pool has a fixed size, and reports
the time until the last job ends.

| Pool size | All 60 done after | Jobs a second | Mean time of a job, wait included | Load before > after |
| ---: | ---: | ---: | ---: | --- |
| 1 | 117.4 s | 0.51 | 60.1 s | 15.9 > 5.3 |
| 2 | 60.3 s | 1.00 | 30.9 s | 5.3 > 11.9 |
| 4 | 32.3 s | 1.85 | 16.5 s | 11.9 > 18.2 |
| 8 | 16.2 s | 3.70 | 8.6 s | 18.2 > 18.8 |
| 16 | 8.5 s | 7.09 | 5.1 s | 18.8 > 21.0 |
| **30** | **4.8 s** | **12.58** | 3.5 s | 21.0 > 26.3 |
| 45 | 7.0 s | 8.51 | 5.4 s | 26.3 > 28.5 |
| 60 | 6.4 s | 9.36 | 6.1 s | 28.5 > 38.5 |

Up to the number of cores the time halves as the size doubles; past it there is no gain. Each
row is one batch, so the rows past 30 say no more than that: twenty further batches at a size
of 44 took 5.0 to 5.6 s, about a tenth longer than the one at 30. So
the default of `limits.work.units` is the number of cores the machine reports. The bench's jobs are pure processor work. A command that also waits on a disk or a
child would carry a larger pool, and one that is wider than its weight says a smaller one; the
weights are where that is said, not the size.

## What the pool itself costs

| | Time | Load |
| --- | ---: | ---: |
| `node -e 0` | 20 to 28 ms | 15 to 29 |
| `ofs exec -- node -e 0` on the built modules | 85 to 134 ms | 15 to 29 |

A command that does not wait pays 65 to 108 ms: starting `ofs`, opening `runtime.db`, two
transactions, and the shell that reports the processor time. A command that waits looks again
every 250 ms, so it starts at most that long after its units are free. `ofs exec` reads no
machine config for this reason: the schema library alone is about 170 modules.

The turns of the tasks (next section) add less than 0.1 ms to that: asking and being granted in
one process took 0.14 to 0.23 ms before them and 0.17 to 0.31 ms with them, and one look among 50
waiters 0.22 to 0.28 ms before and 0.24 to 0.31 ms with them (medians of 1,000, two runs, 200
tasks remembered, load 15). On `ofs exec -- node -e 0` it cannot be seen: medians of 30 were 0.7
and 1.6 ms apart, and one build measured against itself 1.2 ms. There is no process, no
transaction and no wait more: a look reads one more row, and a grant to a task writes it.

Letting commands through before a heavy one
([below](#while-a-heavy-command-cannot-start-anyway)) adds nothing while no waiter is past the
60 s limit. While one is, a look also reads how long earlier runs of the commands in the pool
took: among 50 waiters of 20 kept runs each it took 0.60 to 0.68 ms instead of 0.16 to 0.17 ms
(medians of 1,000, two runs, on 2026-12-24, load 56). A waiter looks no more often than before.

## Whose turn it is

Among the waiters that fit, the pool grants first to **the task whose last grant is longest
ago**; a task that was never granted goes before all that were. Within one task the order is by
arrival. The measure is the order of the grants and nothing else: not how many units a task holds
now, nor how long its commands ran or when they ended. So a task that asks again the moment each
of its commands ends goes behind every waiting task that was granted nothing since its own last
grant; a task that was granted a command while that one ran goes after it. A task alone on the
machine is served by arrival, as if there were no turns.

- **The pass limit is stronger.** A waiter that has waited 60 s is served by arrival, whoever
  asks, and nothing passes it but a command of
  [a task that goes first](#a-task-that-goes-first) and one that is expected to have ended
  [before it could start](#while-a-heavy-command-cannot-start-anyway). So a task that puts many commands in the
  pool *at once* keeps its places by arrival once they are 60 s old; the turns decide among the younger ones.
- **A command that belongs to no task** (a person's `ofs exec`) is an asker of its own, never
  granted before, so it goes before the waiting commands of tasks that were, until those have
  waited 60 s. A loop of such commands in a shell is a new asker each time.
- The pool keeps the ids of the last 200 tasks it granted units to, in the order of their last
  grants (`work_state` in `runtime.db`, written in the transaction of the grant). One that falls
  out of the list counts as never granted, which puts it where it was: before all that are
  remembered.

`ofs pool` says `turn after <task>` in the row of a waiter that a later command of that task goes
before, or went before, for this reason and not for lack of room
([`cli.md`](cli.md#the-work-pool)). There is no setting for the old order (1206).

## While a heavy command cannot start anyway

A command that has waited 60 s and is short of units cannot start before commands that hold units
have ended. Until then a later waiter that fits is let through when both hold
(`src/runtime/work-backfill.ts`, 524, 525):

1. It is **expected to have ended before the heavy one could start**.
2. It takes only units the heavy one **can do without**, should it not have ended. Whichever of the
   commands ahead of the heavy one end, and in whatever order, the moment at which the heavy one
   fits is the same with it and without it.

Job schedulers call this backfilling. The first is an estimate, and everything in it comes from what
the pool has already: the commands that hold units, when each was granted, and the wall times of the
kept runs of the same command (the same key, at most 20).

| | Figure of the kept runs | Why this one |
| --- | --- | --- |
| The command that asks to go first | the **longest** | If it takes longer than expected it still holds units when the heavy one starts, so it is taken at its slowest. |
| A command that holds units | the **lower quarter** of the runs that took longer than it has run already: three of four of those took at least this long | If it ends sooner than expected the heavy one could have started sooner, so it is taken to end early. Not the shortest: once a command is under way one of its 20 runs has nearly always ended a moment later, and hardly anything was let through. |

- The heavy one could start when the holders expected to end first have given back enough units.
  A command that goes before several such waiters must have ended before each of them could start.
- **Not known** is fewer than three kept runs, and for a holder also having outlasted them all. A
  command whose own time is not known passes nobody. Nobody is let through while the heavy one
  cannot start without the units of a holder whose time is not known; where it could do without
  them, that holder is taken to end now.
- The units a heavy command can do without need no estimate. Take the units it leaves to others (the
  size less its own), and every set of the commands ahead of it: those that hold units, those let
  through before, and those that waited longer. Of the sets the heavy one fits beside, the one with
  the most units leaves the least over, and that is what may be lent. For a command of 15 units in a
  pool of 36 that waits for one of two others of 15 it is 6. When the heavy one and the commands it
  can run beside fill the pool it is none, so **a command that takes the whole pool is never passed
  this way**. A later waiter past the 60 s that would fit, and waits only for the heavy one, keeps
  its units in the same way.
- **The limit is 10 minutes from when the heavy command asked.** After that nothing passes it but
  a task that goes first, and what is let through is expected to have ended by then. It is not a
  setting. Nothing that runs is stopped, so a command let through may run for hours whatever its
  earlier runs took. Yet the heavy one starts no later for it, as it holds only units that one can
  do without: the time lost is not merely under the limit, it is none.
- **That holds while the pool keeps its size and no task that goes first steps in.** If the size
  changes, or a command of such a task takes units, while one that was let through overruns, the
  heavy one may need the lent units after all. It then waits for them: until the commands of that
  task have ended or, after a change of size, until the overrunning one has. The size changes only
  when `limits.work` does.
- A command that has not yet waited 60 s may be passed as ever, by any that fits.
- **A command of a task that goes first is never passed this way** (526). The units that
  come free still add up for it.
- Every process that waits computes the same answer from the same rows at the same time. There is
  no new process, and nobody looks more often.

`ofs pool` says of a command that was let through which one it went before and by what figures
([`cli.md`](cli.md#the-work-pool)).

### Measured

`scripts/work-pool-mix-bench.mjs` runs a mix of 15-unit and 1-unit commands on a pool of 36, each an
`ofs exec` that sleeps for its time, on a scratch home that knows 20 earlier runs of each kind. The
light ones take 5 to 25 s. Each seed is one run on the build before the rule and one with it, of
the same mix, on 2026-12-24. As the commands sleep, the figures say what the order gives and not
what busier processors cost.

| Mix | Seed | All done after | Idle while a command waited | Longest wait, 15 units | Longest wait, 1 unit | Mean wait, 1 unit |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 6 of 15 units, 120 to 240 s; 150 of 1 unit within 300 s | 1 | 539 > **513 s** | 1,849 > **435** unit-seconds | 353 > 352 s | 348 > 148 s | 243 > 62 s |
| | 2 | 558 > **514 s** | 1,878 > **672** | 361 > 361 s | 356 > 203 s | 260 > 113 s |
| | 3 | 581 > 580 s | 1,738 > **330** | 335 > 335 s | 319 > 137 s | 228 > 59 s |
| 8 of 15 units, 40 to 80 s; 60 of 1 unit within 180 s | 1 | 237 > 237 s | 610 > 532 | 136 > 136 s | 112 > 80 s | 43 > 35 s |
| | 2 | 267 > 264 s | 667 > 569 | 142 > 142 s | 108 > 83 s | 58 > 44 s |
| | 3 | 259 > 256 s | 850 > 684 | 163 > 162 s | 117 > 80 s | 53 > 32 s |

- With checks of minutes the whole is shorter in two runs of three, by 5% and 8%, and the light
  commands wait a quarter to under a half as long on average. In the third the 15-unit commands alone take the 580 s,
  and no order of the light ones can shorten that.
- With checks of a minute there is little to win: a light command of up to 25 s seldom ends
  before one of two such checks does. The whole is 0 to 3 s shorter, which is no more than a hint.
- The 15-unit commands waited no longer in any run, as the second condition promises. In this mix
  all 6 units beside two of them can be lent, so it keeps no light command back; with weights that
  fill the pool less evenly it lets fewer through, which was not measured. That a wrong estimate
  costs a heavy command nothing is shown by the tests and the model check, not by this bench.

## A task that goes first

A task whose automation says `x-ofs.poll.urgent: true`
([`execution.md`](execution.md#poll-triggers)) is one that others wait for. While it holds a run
slot, every command it asks units for (its checks, its command stages, its agents' `ofs exec`)
goes before the waiting commands of all other tasks and of no task, also before those past the
60 s limit. The pool knows such a task by its run slot (`urgent_slots` in `runtime.db`); no
command says it of itself.

What one such task **can** do to the others:

- It keeps a waiting command of theirs waiting for up to **30 minutes** from when that command
  asked, however often it asks itself. After that the command goes before the urgent task's next
  ones too, by arrival among those that have waited as long, so no wait goes on for ever.
- While a command of it is short of units, no other task's command that has waited less than 30
  minutes starts. The units that come free add up for it and may stand idle until it has enough;
  for one of weight `all` that is until everything that runs has ended.
- It takes one run slot, the next that is free, before every ordinary task of every factory that
  shares its slots. For a slot there is no 30-minute bound. A factory can keep slots free for such tasks
  ([`queue.md`](queue.md#pauses-and-slots)), and then one starts at once.

What it **cannot** do:

- Stop or slow down by rule anything that runs. It waits until units, or a slot, are given back.
- Go beyond the size of the pool, the machine's `limits.parallelRuns` or its factory's share or
  [own number](queue.md#pauses-and-slots). One whose factory has used its share keeps no slot free.
- Keep its place when it asks for nothing. While none of its commands waits, the order is the one
  above, as if there were no such task; when its process ends, or has not asked for its slot for
  60 s, the slot is free for the others.
- Go before another such task. Between them the turns, the arrival and the 60 s limit decide, as
  between ordinary tasks; a run slot goes to the one that began to wait for it first.

That is about one task. An automation that starts such tasks without end takes every slot that
comes free, and ordinary tasks then wait for a slot as long as that lasts. The setting is for a
few tasks: `maxItems` is how many one poll may start.

### Work that was accepted

A task also goes first for a run slot, whatever its automation says, when it asks for the step that
an answered gate released, or for the next run of a command stage that asked to be run again
(`x-ofs.run.retry`). It stands in one line with the tasks above, in the order in which they began to
wait; nothing that runs is stopped, and the factory's share holds. This is for the slot alone: in
the work pool the commands of such a task take their turn as before. It ends with the step: once a
stage had its turn or its command after the answer, the task asks for its next slot as an ordinary
one, unless its command asked to be run again (D-accepted-first-1, D-accepted-first-2,
D-accepted-first-3).

## Weights

A command's weight should be the number of processes it keeps busy at its widest. For this
repository:

- The whole suite at the landing runs ten test files at a time (`VITEST_MAX_WORKERS`; any other run four, `vitest.config.ts`), and many
  of those files start processes of their own: the built CLI, git, a scripted agent. On
  2026-12-23, three tasks of a batch of eight reached their delivery check at the same moment
  (`npm ci` three times, then `npm run check`). The load went to 80 to 100 on 30 cores, about
  30 busy processes for each check, and `test/exec/crash.test.ts` and
  `test/quality/clock.test.ts` timed out in tasks that had not touched them; each of those
  tasks paid a whole further round of implement, review and deliver. The tasks had implemented
  side by side without trouble: it is the checks that have to take turns.
- So `factory/factory.yaml` declares a weight of 15 for the whole check of the landing (1203): two side by
  side on a 30-core machine, where three was what broke. The declaration is only a floor, so it is the smallest honest figure; once a check has run three
  times the pool charges what it measured when that is more. On a machine of 15 cores or fewer
  it is the whole pool.
- A suite that should be as wide as its grant can read it: `vitest run
  --maxWorkers=$OFS_UNITS`. This repository does not do that yet, because its worker count is
  also what its time limits were measured with.
- A focused `ofs exec -- npx vitest run <files>` is declared 1 and learned: after three runs of
  at least two seconds the pool charges the 90th percentile of processor time over wall time,
  and never less than was declared.

Two things were measured about the measuring. Node reports no processor time for a child's
process tree: `process.resourceUsage()` of the parent moved by 1 ms for a child that burned
1.5 s, so on macOS and Linux the command runs under a shell that prints `times` to a pipe when
it ends, and on Windows nothing is measured and weights stay as declared. And a starved command
measures narrow: at load 79 a 1.5 s busy loop got 0.33 s of processor, a fifth of a core. That
is why the percentile is high, why the declaration is a floor, and why a width learned on an
overloaded machine should not be trusted downward.

## What is recorded

Every run through the pool leaves a row in `runtime.db` in the home: the command's key (the
factory and the check's or stage's name; for `ofs exec` its words with paths left out), wall
time, processor time of its process tree, the units it held and the units in use beside it,
how long it waited, and its exit code. At most 200 commands, the last 20 runs of each, nothing
older than 14 days. `ofs pool --history` reads it. A wait of a task's check or command is also
an event of that task, `work.waited` ([`events.md`](events.md)). The wait of an `ofs exec` in a task is
kept in `runtime.db` as well (`work_waits`, 14 days), until the task's runner writes the same event
when the step is over: the row is working data, and the task's log is what keeps the wait.

## Checked

The pool's decisions are functions with no database, process or clock in them
(`src/runtime/work-rule.ts`, `work-backfill.ts`, `work-core.ts`, `work-history.ts`);
`work-pool.ts` reads the rows, calls them and writes what they say. A model check in the suite
drives those same functions: a few commands that ask, look, hold, release, cancel, age past the
pass limit, outlast their earlier runs, die and go silent, in every order, each reachable state visited once and held to the properties below.

This is exhaustive for the bounds in the table and randomised beyond them. It is not a proof
for every size, and it does not cover the database: that each look is one transaction is taken
as given.

The suite runs the smaller bounds (the "gate" column: 754,723 states in about ten seconds). The
larger ones, 3,332,361 states in 40 seconds on a fast machine under load, run when asked. The turns of the
tasks are part of a state, so the same commands have more states where they ask again than where
each asks once. Run the larger bounds before a change to the rule or to these functions:

```sh
OFS_MODEL_FULL=1 npx vitest run test/runtime/work-model.test.ts test/runtime/work-model-turns.test.ts test/runtime/work-model-first.test.ts test/runtime/work-model-backfill.test.ts test/runtime/work-model-times.test.ts
```

| Case (`test/runtime/work-model.test.ts`, `work-model-turns.test.ts`, `work-model-first.test.ts`, `work-model-backfill.test.ts`, `work-model-times.test.ts`) | Bounds, full | States, full | In the gate | States, gate |
| --- | --- | --- | --- | --- |
| three commands | sizes 1 to 4; every choice of weights from 0, 1, 2 and the size; one ask each; one may die | 49,600 | sizes 1 to 3 | 30,398 |
| death and silence | sizes 1 to 4; three commands of weight 1 or more than the size; one may die, one may go silent | 108,240 | sizes 1 and 2 | 49,368 |
| four commands | sizes 1 to 4; every choice of weights from 0, 1, 2 and the size; one ask each | 228,834 | not run | |
| four commands, a death | weights 0, 1, 2 and the size at sizes 1 to 4, and 1, 1, 2, 3 at size 3; one may die | 39,950 | not run | |
| size changes | three commands and one change of size among 1 to 4; two commands, two changes and a death | 119,270 | sizes 1 to 3 | 58,282 |
| one task twice | three commands, two of one task, asking again for ever | 15,458 | sizes 1 to 3 | 9,216 |
| for ever | three commands of every weight asking again for ever, one may die; with a silence for weights 1, 2 and the size; four of weights 1, 1, 2 and the size | 534,292 | sizes 1 to 3; the silence at size 2 only; no four commands | 143,323 |
| a greedy task | four commands asking again for ever: two of one task and one of another, each of weight 1 or the size, and one of no task, of weight 1 | 219,517 | size 2 | 64,206 |
| a task that goes first | three commands asking again for ever, of three tasks, one or two of them urgent, each of weight 1 or the size; one may die | 440,954 | size 2; no death | 34,019 |
| known times | three commands asking again for ever; every choice of short, long and unknown times; weights 2, 2, 1 in a pool of 3, and 3, 2, 1 in a pool of 4 | 390,586 | the pool of 3 | 195,293 |
| known times, four commands | weights 3, 3, 1, 1 in a pool of 5, and 2, 2, 1, 1 in a pool of 3; asking again for ever | 1,119,046 | one ask each | 104,004 |
| known times, a death and an urgent task | weights 2, 2, 1 in a pool of 3; one may die, or one of the three is urgent | 66,614 | the same | 66,614 |

So the gate exhausts three commands in pools of up to 3 units, with a death, a silence (pools
of up to 2), changes of size and the starvation check, and the greedy and the urgent task in a
pool of 2; only
the full run exhausts the other cases of four commands and pools of 4 units. In the cases of
known times a holder may end at any moment, before the shortest of its earlier runs or after it
outlasted them all, so each estimate is wrong in both directions in some order of events. In the
pool of 3 two of the commands have the same weight, so two cases that only swap their times are
explored once and counted twice. Every fault the
check found shows in the gate's bounds. The random walk and the learned-weight check below run
in the gate in full.

In a pool whose size does not change, the size, a weight above it and `all` are the same units;
one case shows the three give the same states, and the others use one of them. A random walk
(12 commands of 5 tasks, sizes 1 to 32, weights to 33 and `all`, 3 deaths, 4 silences, 6 changes
of size, two commands of three with earlier runs, 4,200 steps from 6 fixed seeds) holds the same properties past the bounds.

The properties, each with the test that holds it:

- **Safety.** The units granted never exceed the size at a grant, a command that takes the
  whole pool is granted beside nothing, and one that asked for `all` runs beside nothing also
  after the pool grew under it (`work-model.test.ts`, every case; `work-rule.test.ts`).
- **Weight 0.** It runs at once, holds nothing and is never a row another command waits behind
  (every case; on the real path `work-checks.test.ts` and `command-factory.test.ts`).
- **No deadlock.** When a waiter fits and may go before every one that comes first because it is past
  the pass limit or of an urgent task, a grant is enabled; with nothing held, some waiter may always go (every case).
- **No passing.** A grant never goes to a later command while a waiter past the limit could not
  go, and never takes the units such a waiter could have had (every case; on the database
  `work-model-pool.test.ts`). There are two exceptions: a command of an urgent task, until the
  waiter is past the 30 minutes; and one that is expected to have ended before the waiter could
  start and takes units the waiter can do without, until the waiter is past the 10 minutes. The
  check states the second in its own words and not with the rule's functions. With the 10 minutes
  taken out of the rule the same check finds the command that passes after them.
- **Costs nothing.** After a grant to a command that passed a waiter in the second way, take any set
  of the other holders as ended, while the one let through still runs. A waiter past the limit that
  the pass limit alone would serve then, if that command were not there, is served with it there too
  (the cases of known times and the random walk; over minutes on a clock, with commands that take
  up to 360 times their earlier runs, `work-backfill.test.ts`). It says nothing of a later change of
  size or a later command of an urgent task.
- **Urgent first.** A command of an ordinary task that has waited less than 30 minutes is granted
  units only when every waiting command of an urgent task could go, before that grant and after
  it ("a task that goes first"; on the database `urgent.test.ts`). With the rule told of no
  urgent task the same check finds the narrow command that goes before an urgent wide one.
- **Ordinary again.** In every state in which no command of an urgent task waits, the grants are
  exactly those the rule gives when no task is urgent ("a task that goes first").
- **Fair turns.** Take a grant to a command that has not waited past the limit, and the waiters
  that have not either and whose task was granted less recently than its own, or never. The grant
  keeps none of them from units it could have had; and when one of them fits in the units that
  are free and not taken by a waiter past the limit, and may go before those past the limit that
  cannot go, one of them could go. So of two tasks that
  both keep asking, neither is granted twice in a row while the other waits and fits, unless
  there is room for both at once, the one granted waited past the limit, or only the one granted
  is expected to end before a heavy command could start (every case; it says
  something where tasks ask more than once: "one task twice", "for ever", "a greedy task" and
  the random walk; on the database `work-model-pool.test.ts`). With the turns taken out of the
  model the same check finds the greedy task that is granted twice in a row. It holds among
  urgent tasks and among ordinary ones, not across the two.
- **No starvation.** No round of events in which every holder releases or dies and every
  waiter keeps looking leaves a waiter waiting for ever ("for ever", "one task twice", "a
  greedy task", "a task that goes first" and the three cases of known times). With the pass limit taken out of the model the
  same check finds the heavy waiter that light ones pass for ever, which is why the limit
  exists; with the 30 minutes taken out it finds the ordinary waiter that urgent ones pass for
  ever, which is why that bound does.
- **Recovery.** After any look, no row of a dead or silent process is left, and its units
  count as free (every case with a death or a silence).
- **Conservation.** A row holds exactly the units its command was told, and no event but a
  grant adds units (every case).
- **Idempotence.** A second look of a holder gives the same units, and a second release, or
  one after another command took the units, changes nothing (every case; on the database
  `work-model-pool.test.ts`).
- **A change of size.** With more held than the new size nothing is granted until enough is
  given back, and the waiters are judged by the new size at their next look ("size changes").
- **Learning** (`work-model-learn.test.ts`, every sequence of up to five runs from a set that
  includes zero, huge, missing and not-a-number times). A learned weight is a whole number of at
  least 1 and exists only after three runs that count; the units charged are never under the
  declared weight's and never over the size, so no measurement makes a command wait for ever;
  more processor time never lowers it; runs without processor time, and `weights: declared`,
  change nothing; weight 0 and `all` stay as declared; only the last ten runs count.

Two cases where more than the size runs at once, both by design: a holder that is alive but
silent for 60 s loses its row while its command still runs, and a command started under one
that holds units (`ofs exec` inside a check) runs without asking.

What the check found, each now a test. A holder of `all` in a pool that then grew had other
commands granted beside it (all of a pool of 1, the size becomes 2, a second command is
granted): the rule now grants nothing beside a holder of `all`. A weight that is not a number
made its command wait for ever: it now takes the whole pool, as the database reads it. A run
with a time that is not a number could move the learned weight to anything: it now teaches
nothing. The rule that charges a command would have raised a declared 0: it now leaves it. No
path to the last three was found: a declared weight is a whole number or `all` (`readWeight`),
weight 0 never asks the pool, and a time that is not a number is stored as none.

Not checked: the transactions of SQLite, the glue of `WorkPool` around the functions (the model
states asking, releasing and cancelling again in its own words), a weight that changes between
two asks of one command, earlier runs that change while a command waits, more than one silence in a run of events (a waiter that goes silent
loses its age when its row is written again), starvation while the size changes, more tasks than
the 200 whose turns are remembered, a task that becomes urgent or stops being it while a command
of it waits (its run slot is given or taken away), and the run slots.

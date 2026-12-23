# The work pool

Heavy commands of every task on one machine share a number of **work units**: the checks the
runtime runs for a stage, the command of a command stage, and whatever an agent or a person
runs with `ofs exec`. A command waits until its units are free, so any number of tasks can be
open and only as many test runs go at once as the machine carries. The design and what was
rejected are in [`design/work-pool.md`](design/work-pool.md); the commands are `ofs exec` and
`ofs pool` ([`cli.md`](cli.md#the-work-pool)), the settings are `limits.work`
([`config.md`](config.md)), and a factory's side is `weight` and `OFS_UNITS`
([`execution.md`](execution.md#checks-and-commands-under-the-work-pool-weight)).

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
of 44 (the learner's run below) took 5.0 to 5.6 s, about a tenth longer than the one at 30. So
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

## Weights

A command's weight should be the number of processes it keeps busy at its widest. For this
repository:

- The whole suite runs ten test files at a time (`maxWorkers` in `vitest.config.ts`), and many
  of those files start processes of their own: the built CLI, git, a scripted agent. On
  2026-12-23, three tasks of a batch of eight reached their delivery check at the same moment
  (`npm ci` three times, then `npm run check`). The load went to 80 to 100 on 30 cores, about
  30 busy processes for each check, and `test/exec/crash.test.ts` and
  `test/quality/clock.test.ts` timed out in tasks that had not touched them; each of those
  tasks paid a whole further round of implement, review and deliver. The tasks had implemented
  side by side without trouble: it is the checks that have to take turns.
- So `factory/factory.yaml` declares `weight: 15` on the checkpoint and on the delivery check
  (D-work-pool-14): two side by side on a 30-core machine, where three was what broke. The
  declaration is only a floor, so it is the smallest honest figure; once a check has run three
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

## The learned size is not the default

`limits.work.size: learn` moves the size a step at a time by what full-pool runs measure
(`src/runtime/work-size.ts`). The bench is its test: `--learn <size>` runs the same batch again
and again and prints the size after each round.

| Start | Rounds of 60 jobs | Sizes it held | Load during | What it shows |
| ---: | ---: | --- | --- | --- |
| 16 | 40 | 20, 24, 26 by round 5; then between 23 and 47; 35 at the end | 17 rising to 93 | It leaves a size that is plainly too small within five rounds. It does not settle: its batches took 4.9 to 9.8 s where a fixed 30 took 4.8 s. |
| 20 | 20 | 22 and 18 tried in round 1, then 20 | 22 to 40 | This run met a defect, fixed since: the rest after a climb was counted in kept runs, of which one command has at most 20, so it never ended. |
| 44 | 20 | 48 and 40 tried, then 44 | 28 to 50 | The same defect; and the trial at 40 read 41% slower than 44 while its batch took 5.6 s against 5.3 s. |

The learner has not been shown to find the bench's best size, so the default stays `fixed`, and
the measuring and the learned weights (which need no exploring) are what is on. Why it does not
settle is not established. Three things were seen and none was isolated: the machine's load from
other work went from 17 to 93 during the runs; a trial of 12 runs starts while commands granted
under the size before it still hold their units, so its first runs are more crowded than its
size says; and with 60 jobs of two seconds a base and two trials all fall inside one burst. What
it would take to turn it on: the bench finding 30 from both sides on a quiet machine, and again
on a busy one.

## What is recorded

Every run through the pool leaves a row in `runtime.db` in the home: the command's key (the
factory and the check's or stage's name; for `ofs exec` its words with paths left out), wall
time, processor time of its process tree, the units it held and the units in use beside it,
how long it waited, and its exit code. At most 200 commands, the last 20 runs of each, nothing
older than 14 days. `ofs pool --history` reads it. A wait of a task's check or command is also
an event of that task, `work.waited` ([`events.md`](events.md)).

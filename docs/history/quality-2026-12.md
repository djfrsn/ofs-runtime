# Measurements of the quality gate, December 2026

> **History.** What was measured on a day, moved here from [`quality.md`](../quality.md) on
> 2026-12-25 as it was written then, newest first. The rules and the pins in force are in that
> document and in [`quality/pins/`](../../quality/pins); a number below says what one machine or one
> set of runners took on its day.

## The time pins, 2026-12-24

### Why ten runs ask for a fix, and not one

**Ten runs ask for a fix, not one.** An issue starts a paid task, and one run says as much of its
runners as of the tests. On 2026-12-24, over 23 runs of main with nearly the same tests, `gate-linux` took 1,003 to 1,377 s
against its pin of 1,206 and was over it in 7 of them, while the median of all 23 was 1,117 s.
`gate-windows` took 2,338 to 3,582 s against 3,262 over 22 runs, was over in 6, and its median was
2,876 s. Two commits that differ in two test files measured 1,114 and 1,294 s. Several issues and
paid tasks came from a slow set of machines. So `ask` decides like this, for a suite's total and
for each file alike (`quality/time-median.ts`, 1158):

### The gate in parts, and the browser suite on four runners

The gate as it is since 2026-12-24, in parts ([What CI runs](../quality.md#what-ci-runs)), from five
complete runs of the pull request that made the change (all green). From the first job created
to the later of the two required checks: 283, 296, 300, 303 and 328 s, against a median of 802 s (602 to
910) over the 25 runs before it.

| Job | Highest of five | Ceiling | Its test step, highest | Step ceiling |
| --- | ---: | ---: | ---: | ---: |
| `linux-checks` | 203 s | 5 min | | |
| `linux-tests` (each runner) | 182 s | 5 min | 149 s | 4 min |
| `linux-report` | 27 s | 2 min | | |
| `test` | 4 s | 11 min, as it was | | |
| `windows-checks` | 272 s | 7 min | | |
| `windows-tests` (each runner) | 278 s | 18 min, as it was | 200 s | 15 min, as it was |
| `windows-report` | 27 s | 2 min | | |
| `test-windows` | 3 s | 1 min, as it was | | |

The new ceilings are the highest of the five plus the margin, rounded up to a minute, and one
minute more for the `linux-tests` job; the
two report jobs have the 2 minutes of `test-browser`, which does the same work. No pin rose. The
old ones are now loose and fall by the file's rule once five runs on main exist: `test` to 1
minute (it runs one step), `windows-tests` to about 7 minutes with 5 for its test step.

| Suite | Longest file, the runs | `fileSeconds` | Files added up, the runs | `totalSeconds` |
| --- | ---: | ---: | ---: | ---: |
| `gate-linux` | 25.5 to 26.8 s | 32, as it was | 923, 1,024, 1,056, 1,113 and 1,157 s | 1,206, as it was |
| `gate-windows` | 73.8 to 99.4 s | 179, as it was | 2,464, 2,554, 2,565, 2,604 and 2,858 s | 3,262, as it was |

**The Windows total means more than it did.** 3,262 s was held against each of two runners' halves, which
added up to between 2,828 and 3,548 s in the six runs measured before the change. It is now held
against the whole suite. The suite fits because the temp folder made its files faster: four
runs had a fifth to spare and one an eighth, where the pin's margin was a half. A slow set of
runners can put one run over, which is a warning and no issue. After five runs on main `fileSeconds` for Windows can
fall from 179 to about 150. **The Linux total has no room.** It was 1,157 s in one of these runs, 96% of its pin, and
between 674 and 1,106 s in the six runs measured before the change. Between the lowest and
the highest of these runs the same files took a fifth longer across the board, which is the
runner and not a file; five runs do not say whether running on three runners adds to it. When the
median of ten runs is over the pin, the answer is a faster file, not the pin:
`test/quality/clock.test.ts` and `test/runtime/cli-binary-agent.test.ts` are the two longest.

The browser suite as it is since 2026-12-24, on four runners, from five runs of the whole suite
started together on the branch that made the change (20 runners, none failed):

| Job | Highest of five | Ceiling | Its test step, highest | Step ceiling |
| --- | ---: | ---: | ---: | ---: |
| `browser-tests` (each runner) | 618 s | 29 min, as it was | 490 s | 28 min, as it was |
| `test-browser` | 19 s | 2 min | | |

| Suite | Longest file, highest of five | `fileSeconds` | Files added up, lowest and highest of five | `totalSeconds` |
| --- | ---: | ---: | ---: | ---: |
| `browser` | 156.6 s | 196 | 1,363 s and 1,582 s | 1,602 (not lowered) |

The ceilings of a runner were left: they are set from ten runs on main, which this job does not
have yet. By the rule above they would be 13 minutes for the job and 11 for its test step. The
total was not lowered either: the five runs differ by 16% for the same files (one runner's step
took 306 to 490 seconds), and the highest plus a quarter is over the pin, which does not rise.
After those five, 230 visits were taken out of the suite (what two files read of every section
at rest is read on the visit a third already made): two runs after that added up to 1,334 and
1,497 s. Lower the total from five reports of main.

It went over the pin the same day (1,717 s over 66 files). 316 visits that opened a page's state a
second time, in dark, were then taken out: the state is loaded once and read in both schemes. The
three files that read every section load them in one page (566, 567). Each of
the 20 files run alone on one Mac, before and after: 782 s and 587 s added up. That is not a
measurement of CI's runners, so no pin was lowered from it.

### The spread the margins come from

A ceiling is the highest of the ten plus a quarter, rounded up to a minute, and on Windows plus a
half. The margin is what the runners' spread asks for, not a round number. Over 40 successful runs of
that day, each run was held against the highest of the ten before it: on Linux no run was more
than 1.09 times that for the files added up and 1.14 for the longest file, in the browser suite
1.16 and 1.18, and on Windows 1.27 and 1.28. A quarter covers the first two; Windows gets a half.
The same file can take four seconds in one Windows run and 45 in the next, which is why a suite
has one cap for any file and not a pin per file. So the budget does not catch a suite that grows
by a tenth. It catches one that grows by half, names the files, and the ceiling stops the rest.

## The time pins as they were set, 2026-12-23

The pins as they were set on 2026-12-23, from the last ten successful runs on main (13:14 to
20:26 UTC) and a margin over the highest of the ten:

| Job | Highest of ten | Ceiling | Its test step, highest | Step ceiling |
| --- | ---: | ---: | ---: | ---: |
| `test` | 489 s | 11 min | 456 s | 10 min |
| `browser-tests` | 1,369 s | 29 min | 1,320 s | 28 min |
| `windows-tests` (each shard) | 703 s | 18 min | 573 s | 15 min |
| `test-windows` | 5 s | 1 min | | |

| Suite | Longest file, highest of ten | `fileSeconds` | Files added up, highest of ten | `totalSeconds` | Margin |
| --- | ---: | ---: | ---: | ---: | ---: |
| `gate-linux` | 25.2 s | 32 | 965 s | 1,206 | 25% |
| `gate-windows` | 118.7 s | 179 | 2,174 s | 3,262 | 50% |
| `browser` | 287.5 s | 360 | 1,281 s | 1,602 | 25% |


## Launches of programs, 2026-12-24

What the runtime itself starts is most of it. Before this pin one run of the root suite started
26,692 programs: 23,626 were `git`, and 24,316 of the 26,692 came from `src/`. A launch costs about
72 ms on Windows and 12 ms elsewhere. Since then the runtime reads where a repository is, `HEAD`,
`MERGE_HEAD` and a branch from git's files (`src/registry/git-files.ts`, 732).

Counted over the whole root suite on one Mac, the commit before the change and the change itself:

| One run of the root suite | Before | After |
| --- | --- | --- |
| Programs started | 26,730 | 16,705 |
| `git` started from `src/` | 21,551 | 11,189 |

That is 48% fewer launches of `git` by the runtime. The sites that start the most afterwards:
adding a task's worktree (`registry/worktrees.ts`, 1,228, with 472 each for three reads beside
it), the turn guard's two reads (`registry/turn-guard-git.ts`, 594 and 499), reading a
workspace's record (492) and the start point of a branch (`registry/start-point.ts`, 483). The
largest single site before, a workspace asking `git rev-parse HEAD` through the command runner
(2,505), is 13.

What is pinned is one small task: `test/quality/launches.test.ts` runs a task through a blueprint
of two stages and a gate on a fixture repository, answers the gate, shows the task, and counts
what `src/` started. It was 34 programs, 33 of them `git`; it is 10, of them 9 `git`:

| Launches of `git` for the task | Before | After |
| --- | --- | --- |
| The repository of a folder (`workTreeRoot`, `registry/git.ts`) | 2 | 0 |
| The factory's working tree (`registry/worktree-state.ts`) | 5 | 1 |
| Whether the task's branch exists (`registry/worktrees.ts`) | 1 | 0 |
| `MERGE_HEAD` before a commit (`registry/worktrees.ts`) | 2 | 0 |
| `HEAD` after a commit (`registry/worktrees.ts`) | 1 | 0 |
| `HEAD` at a stage's start and end (`exec/workspace.ts`) | 4 | 0 |
| The task's worktrees, for a reader (`registry/task-worktrees.ts`) | 9 | 0 |
| Which factory the checkout belongs to (`registry/registry.ts`, 638) | 1 | 0 |
| The start commit, `worktree add`, and the commit itself | 8 | 8 |

## How long a command takes to start

Before and after the change of decisions 371 to 374 (`v0.2.5`).

Measured with that script on macOS (Node 24.18.1), 9 runs each, the two builds one after the
other so that both saw the same machine. It was **not a quiet machine**: the load average was
about 54 (it is shared with other work), and a bare `node -e 0` took 25 ms (min) / 28 ms (median)
in the "before" run and 31 / 34 ms in the "after" run — that is the floor any `ofs` run starts
from. The same measurement before and after the change:

| Command | Modules before | Modules after | Before, min / median | After, min / median |
| --- | --- | --- | --- | --- |
| `ofs --version` | 708 | 1 | 285 / 336 ms | 38 / 42 ms |
| `ofs --help` | 708 | 1 | 282 / 311 ms | 38 / 44 ms |
| `ofs tasks` (a home with 3 tasks) | 708 | 273 | 335 / 684 ms | 225 / 243 ms |

The target for `ofs --version` is under 100 ms and it is met, at 42 ms, 8 ms over a bare
`node -e 0`. **The target for `ofs tasks` is under 150 ms and it is missed by about 93 ms**
(243 ms median, 225 ms min; the shortfall is the same under either statistic). What it still
loads: 273 modules, of which 169 are zod and yaml, which `registry/config.ts` reads
`$OFS_HOME/config.yaml` with — every command does that. The rest is the read path of the runtime
(the state stores, the task records, the registry) and the runtime assembly without the executor
and without the validator, neither of which a command that only reads loads any more
(373). Bringing it under the target means reading the machine config without a schema
library, which is a change of its own and not one this change made.

## What the runtime costs per task, before the gate moved

Historical measurement before moving the gate, with one stand-in check on macOS (Node 24.18.1), 3 runs, load average about 1.4:

```text
  step                           times  median of the time before its commit
  edge                               4      37 ms
  stage.started                      4      57 ms
  turn                               1       1 ms
  stage.ended                        4     264 ms
  gate.evaluated                     1      32 ms
  task.completed                     1       1 ms
  (after the last step)              1       0 ms
  the task, first to last event  min    387 ms  median    388 ms  max    399 ms
  the stand-in check             min     21 ms  median     22 ms  max     23 ms
  the task without the check     min    364 ms  median    367 ms  max    377 ms
```

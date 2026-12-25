# The quality gate

One command is the bar for every change:

```sh
npm run check
```

A person runs it locally. This factory runs it after each implementation turn, and again
after clean installs on what a landing is about to push. Its delivery runs a quick check in between,
`npm run check:delivery` ([delivery.md](delivery.md#this-factorys-delivery-check)).
CI runs its parts side by side on pull requests and merge groups ([What CI runs](#what-ci-runs)). During implementation, use focused tests
and leave `npm run checkpoint` to the factory. See [Verification](verification.md) for the policy,
measurements and adoption guide. Once dependencies are installed, the gate needs no model,
network or sign-in.

### What CI runs

CI runs the gate (`.github/workflows/ci.yml`) on pull requests, in the merge queue and on every push to main, on Linux and on Windows, in parts that
run side by side. It is the same work as `npm run check`, cut so that no runner waits for
another (decisions 570 to 575).

| Job | Runs | Where |
| --- | --- | --- |
| `linux-checks` | Every part of `npm run check` but the root tests: types, format, pins, the floor, `check:app` | One Linux runner |
| `linux-tests` | The root tests with coverage | Three Linux runners |
| `linux-report` | The three runners' reports as one against the time pins, and their coverage as one against the floor | One Linux runner |
| **`test`** | Nothing itself: it fails unless the three above succeeded | Required check |
| `windows-checks` | Types, format, pins, the floor, the build, `check:app` | One Windows runner |
| `windows-tests` | The root tests | Six Windows runners |
| `windows-report` | The six runners' reports as one against the time pins | One Linux runner |
| **`test-windows`** | Nothing itself: it fails unless the three above succeeded | Required check |

**The required checks only gather.** `test` and `test-windows` are the names the repository's
rules require, and each has one step: every job it needs must have ended as a success. A part that
failed, was cancelled, was ended at its ceiling or did not run fails the check; a check that was
itself skipped would count as passed, so both run whatever became of their parts.
`test/quality/time-ci.test.ts` holds the workflow to this, and to running every part that
`npm run check` chains: a part added to the script and not to `linux-checks` fails there.

**The files are dealt by time.** With `--shard`, Vitest deals files by a hash of their paths and
counts files, not time. `test/helpers/shards-by-time.ts` deals them by what each took on CI, the
longest first, each to the runner with the least so far, as the browser suite's are. The times
are per system, in `test/weights/linux.json` and `test/weights/windows.json`: a file that starts
many processes costs six times more on Windows and not on Linux. A file that is in neither
counts as a middling one. A file that two projects run (the server tests of `test/ui`) goes to
one runner with both runs. Write the weights again from a report of the whole suite when the
runners have drifted apart; the command reads from the report which suite it is:

```sh
gh run download <run> -n vitest-report-gate-windows -D reports/<run>
node quality/time.ts weights reports/<run>/vitest-report.json
```

To run one runner's share: `npx vitest run --shard=2/6` (on Windows, the share of a Windows
runner; elsewhere the weights are the Linux ones, so use `--shard=2/3` for a Linux runner's).

**Coverage is held once.** A runner alone covers part of `src`, so each of the three runs with
the floor at zero and keeps Vitest's blob report. `linux-report` merges the three
(`vitest run --merge-reports --coverage`) with the floor of `vitest.config.ts` in force: the same
numbers as one run of the whole suite, and a failure when they are under it.

**The Windows tests' temp folder is on the workspace drive.** The tests make their repositories
and homes in the temp folder, and the runner's own is on the system drive under the user's
profile. With a folder on the workspace drive the same files took 13% to 17% less on the same
CPU. The profile's folder has an 8.3 short name in its path (`RUNNER~1`), and the suite has
always run under it: a path the runtime compares must come out in the long form git prints
(`realPath` in `src/registry/git.ts`). The workspace drive gives no short names by itself, so the
job switches them on for that drive and fails when the folder did not get one.

#### What runs on main

The whole gate, on Linux and on Windows, and the browser suite
([below](#the-browser-suite-runs-after-the-merge)). This repository's factory lands a change on
its own check, on one machine, and pushes it past the queue with the ruleset's bypass
([dogfood.md](dogfood.md#landing-on-its-own-check)): the run on main is where another system sees
the change first, and what the factory's watch on main reads. A change that came through the merge
queue is checked twice that way; the queue is what a pull request by hand still takes. On a pull
request the first job, `landed`, asks the forge whether the base already holds the commit, and the
other jobs skip when it does: a landing has just put it there
([delivery.md](delivery.md#landing-on-the-factorys-own-check)).

### The browser suite runs after the merge

The Chromium suite (`test/browser/`, `npm run test:browser`) is not part of the required `test`
check and does not run on a pull request or in the merge queue. It runs on every push to main,
every two hours and on request (the `browser-tests` job of `.github/workflows/browser.yml`), and a red run on main opens one issue
that starts a task ([below](#a-red-browser-suite-starts-a-task)). The owner decided this on 2026-12-23: the suite took 20 to 24
minutes against 8 to 11 for everything else, and tests that raced dropped seven changes from the
queue in a day, each time with every change behind them. What it gives up: a change that breaks a
page in the browser can reach main and is found after, so whoever changes a page runs that page's
browser files before the pull request.
This repository's factory also starts the suite on the branch of a task that changes the page, beside
its review ([delivery.md](delivery.md#the-browser-suite-beside-the-review)); the suite stays no
required check, and the landing does not wait for it. One part of it is held before the merge: the suite's lists
of what the workbench must draw (`test/browser/next/sections-*.ts`) name the same sections and
states as the workbench, in order, or `app/src/workbench/browser-lists.test.ts` in the page's gate
fails and names the section, the state and the file. It compares names and draws nothing. Each runner of the job installs both packages, builds
the page and launches Playwright's default headless shell, cached with FFmpeg by platform,
Playwright version and browser manifest; every run installs system dependencies and any missing
binaries.

**It is a workflow of its own.** The forge runs a workflow run's failed jobs again only when the
whole run has ended, and the task that mends main waits for that. In one workflow with the gate, this
suite, which is not required, kept a red required check waiting (877).

**Four runners share the files.** On 2026-12-24 the suite no longer fitted its ceiling of 28
minutes: 1,485 tests, each a visit of a page of about 0.9 seconds on a runner, spread over
loading, drawing, a picture and axe with no part that stood out, so only doing visits side by
side made it shorter. The `browser-tests` job is a matrix of four runners (`--shard=1/4` to
`4/4`). Each runs its files one at a time, as the one runner did, so the tests of the clipboard,
of focus and of measured latency meet nothing new. The files are not dealt by Vitest's hash of
their paths, which gave one runner a third of the suite's time: `test/browser/shards.ts` deals
them by what each took on CI, the longest first, each to the runner with the least so far. The
times are in `test/browser/weights.json`; a file that is not in it counts as a middling one, so a
new file adds no line there. Write it again from a report of the whole suite when the runners
have drifted apart:

```sh
gh run download <run> -n vitest-report-browser -D reports/<run>
node quality/time.ts weights reports/<run>/vitest-report.json
```

`test-browser` runs after the four, whatever became of them: it makes one report of theirs
(`node quality/time.ts merge`), holds it against the time pins as one suite, keeps it as
`vitest-report-browser`, fails when a runner failed or was ended at its ceiling, and opens,
comments on or closes the issue. To run one runner's share: `npx vitest run --config vitest.browser.config.ts
--shard=3/4`. Because a file is what a runner gets, a file that grows long is split by what it
checks (`sections.test.ts`, `sections-dark.test.ts` and `sections-moves.test.ts` were one file
of 300 seconds), and one that makes the same check of every section is split by the sections: the
check in light is in `sections.test.ts` and `sections-second.test.ts`, the one in dark in
`sections-dark.test.ts` and `sections-dark-second.test.ts`, half of the list each
(851, 610).

#### A red browser suite starts a task

The suite stops no landing, so a break has to ask for its own mending. At the end of a run on main
`test-browser` calls `node quality/browser-red.ts`, which reads the last 100 runs of the workflow and
does one of these (`quality/browser-issue.ts`):

- **Red, and no issue open:** it opens one with the label `factory`, so the poll starts a task
  ([dogfood.md](dogfood.md)). The title names the first failed test, or the file that failed itself,
  and how many more there are, in at most 80 characters: "Browser suite red: every state is drawn
  and 2 more". When no report names one it is "The browser suite is red on main". The issue names the commit it was first red
  at, the last green run before that, the failed tests by file and name with the first lines of each
  failure (ten at most, then a count), and the run.
- **Red, and the issue is open:** a comment, and no second issue or task. An open issue without the
  label gets it, with the text above.
- **Green, and the issue is open:** it closes the issue with a comment that names the commit.
- **Contradicted by a newer finished run:** nothing. Runs overlap, so an old one may end last, and
  it must not ask for a fix of what is green again or close the issue of a later break.

One red run may be chance. The issue tells the task to look first whether main's newest finished
browser run is green, and to change nothing if so; it says so when the suite was red at two commits
or more in a row. The issue stays open when the fix lands and closes with the green run that proves
it, because runs of older commits still end red in between and would open another. The cost: when
the task's change does not help, the issue stays open with a comment for each red run, and a person
has to start the next task (558). CI finds the issue, among the ones it wrote
itself, by a line in its text that the forge does not show, so a run that fails at another test
comments on the same issue; or by the title "The browser suite is red on main", which every such
issue had before. `test/quality/browser-red.test.ts` holds all of this but the workflow's own run.

## What it checks

| Part | Command | What fails it |
| --- | --- | --- |
| Types | `npm run typecheck` | Any compiler error under `strict` and `noUncheckedIndexedAccess` |
| Format | `npm run format:check` | A file the formatter (Biome) would change. `npm run format` fixes it |
| Pins | `npm run pins` | A new finding of the linter, the stricter compiler flags or the unused-code check; a new comment that switches a check off; a new type assertion; a pin that is higher than the code |
| Tests and coverage | `npm run test:coverage` | A failing test, or coverage of `src` under the floor: 90% of lines, statements and functions, 80% of branches |
| The floor | `npm run test:floor` | A gate that accepts a fixture it exists to reject, or rejects it for another reason |
| The page's package | `npm run check:app` | Any finding at all in [`app/`](../app): it has its own gate and nothing pinned |

The startup check is part of the tests: see [How long a command takes to start](#how-long-a-command-takes-to-start).

The linter is oxlint with its correctness and suspicious rules as errors, limits on size and
complexity (a function of at most 150 lines and complexity 15, a file of at most 500 lines, at
most 5 parameters, nesting of at most 4), no dependency cycle, no `any`, no non-null assertion
outside tests, and the rules of the anti-slop plugin, which is vendored under
[`tools/oxlint/anti-slop`](../tools/oxlint/anti-slop) with its license and its source. A second,
type-aware pass rejects a promise nobody awaits. The configuration is in `.oxlintrc.json` and
`.oxlintrc.type-aware.json`.

The stricter compiler flags are in `tsconfig.strict.json`: `exactOptionalPropertyTypes`,
`noPropertyAccessFromIndexSignature`, `noImplicitReturns`, `noUnusedLocals`,
`noUnusedParameters`, `noUncheckedSideEffectImports`, `erasableSyntaxOnly` and
`isolatedModules`. The unused-code check is Knip (`knip.json`).

## How long a command takes to start

`ofs --version` once loaded 708 modules — every command's imports, because registering a command
imported its implementation. It is now one file: each command's work loads when that command runs
(decision 371), and the entry `bin` points at is a single bundle (372).

What the gate checks is the **modules** a command loads, not a time: `test/cli/startup.test.ts` runs
a command under a loader hook (`scripts/count-modules.mjs`). The modules are the same on an idle
machine and on a loaded CI runner, which a wall-clock limit is not (374).

- Before any command runs, a ceiling holds the **count**: one module for each file that declares a
  command, and 20 besides.
- For ten commands that do their work, a list says which **areas** each may load: the folders of
  `src/`, the packages, and by name some files that only some commands need, such as the executor
  and the client that talks to an agent. An area that is not on a command's line fails the test,
  which names the command and the area (`ofs tasks loads harness/acp-client, which it did not
  before`). A new file of an area the command loads already changes nothing, so two changes that
  each add a file do not meet in this test (1088).
- The total of each is held loosely besides, as a share of the number of files `src/` has: half as
  many for a command that reads the machine's state, three quarters for `validate` and `resolve`,
  as many for `doctor`.

It runs inside `npm run test:coverage`, so inside `npm run check`, on
Windows as everywhere else. Both builds of the same source are counted, because each hides what
the other shows: the built modules (`tsc`, what the ceiling on registration is about) and the
bundle (what a person runs). To see what a count is made of:

```sh
COUNT_MODULES_LIST=1 node --import ./scripts/count-modules.mjs dist/cli/main.js --version
```

What a person installs is checked beside it: `test/cli/packed.test.ts` runs `npm pack`, unpacks
the tarball into a folder of its own under `node_modules/.cache/` and runs the `ofs` in it —
`--version`, `--help`, `tasks`, and `validate` on the example factory the package ships. Nothing
is installed, so the test needs neither the network nor the npm cache: the unpacked package finds
its dependencies in the checkout's `node_modules`, and everything else it reads is what the
tarball holds, so a file the CLI needs that `files` leaves out fails it, and so does a bundle that
does not load. Because that `node_modules` holds the dev dependencies too, the same file reads
the imports of every shipped module and fails on a package that `dependencies` does not declare.
It does not exercise npm's own resolution of the dependency tree or the `node_modules/.bin` shim.
The binary tests share a fresh build under `node_modules/.cache/` for each run. They compile
the modules once and bundle the CLI entry in a separate copy of the package. The packed-package
test reads the checkout's existing `dist/`, which the tests leave untouched.

`npm run startup` (`scripts/startup-time.mjs`) reports wall-clock times for `node -e 0`,
`ofs --version`, `ofs --help` and `ofs tasks` over several runs, on a scratch home it builds
itself with three queued tasks. **No time fails it**, only a command that does not run, and no check
of a pull request may rest on it. `guarantees.yaml` holds its medians to a wide limit
once a day ([`stress.md`](stress.md)).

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

## What the runtime costs per task

`npm run task-overhead` (`scripts/task-overhead.mjs`, after `npm run build`) runs one task of
this repository's own factory with the scripted agent, whose turns take no time, and prints the
time between the task's events grouped by the step that committed them, and the total with and
without the stand-in checks. The setup is the one of `test/runtime/own-factory.test.ts`, made
from `dist/`: a copy of `factory/` whose checkpoint and delivery check each only
start `node`, a local bare repository as the remote, a fake `gh`, a scratch home. The task
changes one document, so the `ship` gate stays shut and the task ends by itself. **It fails
nothing**, and no test asserts a time (385). It does not run on Windows (its fake `gh` is a
shell script).

For a real verification [measurement](verification.md#cost-of-seven-changes), build a trusted
committed checkout and run `npm run task-overhead -- --verify`. It clones HEAD, uses the real
factory checks and two scripted review kickbacks, and can contact the npm registry. The forge
and agent stay local. A failed check or an unexpected sequence fails the benchmark.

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

## Pins: a count that may only fall

The code that existed before the gate does not meet it. Turning the rules off for that code
would leave no bar at all, and fixing all of it in one change would be a rewrite. So every rule
is an error, and each existing finding is **pinned**: `quality/pins/` records, for each check,
file and rule, how many findings that file may keep.

- **More findings than the pin** fails the gate. A file with no pin has a pin of zero, so new
  code meets every rule.
- **Fewer findings than the pin** fails the gate too, until the pin is lowered:
  `npm run pins:lower` rewrites the pins to what the code holds. It never raises a pin and never
  adds one.
- **A pin never rises.** There is no command that raises one. A change that needs a higher pin
  is a change that adds a finding: fix the code.
- A fall in one file does not pay for a rise in another: pins are per file and per rule.

There is one pin file for each part of the repository, so that work on one part does not touch
the pins of another:

| File | Covers |
| --- | --- |
| `quality/pins/runtime.json` | `src/` except `src/ui/`, `scripts/` and `stress/` |
| `quality/pins/tests.json` | `test/` except `test/ui/` and `test/browser/` |
| `quality/pins/ui.json` | `src/ui/`, `test/ui/`, `test/browser/` |

Two more files there pin other numbers: `time.json` ([Time is pinned](#time-is-pinned)) and
`launches.json` ([Launches are pinned](#launches-are-pinned)).

The checks behind the pins, each of which can be run alone (`node quality/ratchet.ts check lint`):

| Check | Counts |
| --- | --- |
| `lint` | Errors of the linter, by rule |
| `lint-types` | Errors of the type-aware pass, by rule |
| `types` | Errors of the compiler under the stricter flags, by error code |
| `unused` | Unused files, exports, exported types and dependencies |
| `escapes` | Comments that switch a check off (`oxlint-disable`, `@ts-expect-error` and the like). None existed when the gate was made, so none is pinned |
| `assertions` | Every type assertion, with or without a `SAFETY:` comment. The linter accepts an assertion that has the comment; this count does not fall when a comment is written, only when the assertion is removed |

## Time is pinned

How long the checks take is pinned like the findings are, and for the same reason: nobody decided
that the browser suite should take 22 minutes, it got there in two days, one page at a time. The
numbers are in one file, [`quality/pins/time.json`](../quality/pins/time.json). **A time pin rises
only by the owner's decision.** No command raises one, and the file is under `quality/`, which
this repository's factory rates as high risk and puts to a person.

Two things are pinned, because one run's wall time on a shared runner says too little to fail a
change on:

- **A ceiling for each CI job** (`timeout-minutes` in `.github/workflows/ci.yml` and `browser.yml`), and one for the
  step that runs its tests. A job at its ceiling ends and is not a success. The step's ceiling is
  lower and ends the step as a failure, so the steps after it still run: the time report, and in
  `test-browser` job the issue. `test/quality/time-ci.test.ts` fails when the workflows and the
  pin file differ, so a ceiling is not raised by editing a workflow alone.
- **A budget for each suite's test files**, read from Vitest's JSON report. The spans of all files
  added up (a file's first test's start to its last test's end) have a budget, `totalSeconds`, and
  each file has a cap, `fileSeconds`. **Neither stops a change.** What is over is a warning on the
  run, and on main `node quality/time.ts ask` opens an issue with the label `factory` when the
  median of ten runs is over (below), and the factory starts a task that makes it faster. One
  issue a run for the slowest file and one for the suite, and none while one is open for the same.
  A file has one issue however many suites it is slow in: while it is open, another suite that
  finds the file over writes one comment there, with its numbers. A suite over its budget gets no
  issue when it would be inside it with the files that have an open issue at their cap; when it
  would not, its issue names those files as worked on elsewhere. CI finds a file's issue by a line
  it writes into the text, which the forge does not show
  (`<!-- over its time limit: <file> (<suite>) -->`), or by the exact title it gave. So the title
  may be changed as long as that line stays; when both are gone, CI opens another issue. A suite's
  issue is found by its title only.
  A file is named by its path in the repository, also when the report was written on another
  system or in another checkout; one that cannot be placed there is shown by its whole path.
  The three suites are `gate-linux` (the root suite
  on Linux, with coverage), `gate-windows` (the root suite on Windows) and `browser`. Each is
  spread over runners and held against its pins once, as the reports of all its runners made one,
  so its total is the whole suite's whichever runner a file went to. The tests of `app/`
  are inside the job ceilings only.

The job that gathers a suite's runners (`linux-report`, `windows-report`, `test-browser`) runs
`node quality/time.ts check <suite> vitest-report.json` whether the tests passed or not,
prints the ten slowest files to the log and the job summary on every run, and
keeps the report as an artifact (`vitest-report-<suite>`) for 14 days. A report that is missing,
malformed or another suite's fails the step, so that dropping the reporter does not switch the
budget off.

**Ten runs ask for a fix, not one.** An issue starts a paid task, and one run says as much of its
runners as of the tests. On 2026-12-24, over 23 runs of main with nearly the same tests, `gate-linux` took 1,003 to 1,377 s
against its pin of 1,206 and was over it in 7 of them, while the median of all 23 was 1,117 s.
`gate-windows` took 2,338 to 3,582 s against 3,262 over 22 runs, was over in 6, and its median was
2,876 s. Two commits that differ in two test files measured 1,114 and 1,294 s. Several issues and
paid tasks came from a slow set of machines. So `ask` decides like this, for a suite's total and
for each file alike (`quality/time-median.ts`, 1158):

- **The median of ten runs of main** is held against the pin: the present run and the nine newest
  finished ones whose report can be read, among the last 30 runs. Asked after each run of the two
  series above, this opens no issue; with every figure half as high again it opens one at the
  tenth run.
- **Only runs younger than the last closed issue of the same subject count**, so that a fix is not
  judged by the runs before it. The subject is this suite's total, or this file in any suite, and a
  run is as old as its creation on the forge. With fewer than ten that count no issue is opened,
  and the step says how many there are: for the suite always, for a file when it is over its cap
  in the present run. A closed issue of a file does not take runs from the suite's total. But a
  suite gets no issue when it would be inside its budget with that file at its cap in the runs
  from before the issue was closed.
- **The issue** says the median, the lowest and the highest beside the pin, lists the ten runs with
  their addresses, and for a suite its slowest files by their median.
- **What cannot be read is left out and named**, in the log and the job summary, and an older run
  takes its place: an artifact that is gone, a report that is malformed. When the runs or the
  issues cannot be listed, nothing is opened and the next run on main asks again. The step
  succeeds either way.

The earlier reports are the artifacts of those runs, fetched at the same time. That took 2.4 to 3.1 s
for each suite from one Mac on 2026-12-24, and the summary of each run on main says what it took there.
Reading them is given up after 45 seconds, because the job has a ceiling of two minutes.

The price: a suite that really grows gets its issue about five runs later than before, and
after its issue is closed the same suite, or the same file, is not asked for again until ten more
runs are in. The warning on each run is there from the first.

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

The gate as it is since 2026-12-24, in parts ([What CI runs](#what-ci-runs)), from five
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

A ceiling is the highest of the ten plus a quarter, rounded up to a minute, and on Windows plus a
half. The margin is what the runners' spread asks for, not a round number. Over 40 successful runs of
that day, each run was held against the highest of the ten before it: on Linux no run was more
than 1.09 times that for the files added up and 1.14 for the longest file, in the browser suite
1.16 and 1.18, and on Windows 1.27 and 1.28. A quarter covers the first two; Windows gets a half.
The same file can take four seconds in one Windows run and 45 in the next, which is why a suite
has one cap for any file and not a pin per file. So the budget does not catch a suite that grows
by a tenth. It catches one that grows by half, names the files, and the ceiling stops the rest.

**Reading a warning.** The step prints each file over `fileSeconds`, slowest first, and the total
when it is over `totalSeconds`. A file over its cap is that file's work. A total that is over with
no file over is the suite: look at the ten slowest and at what the change added. A job that ended
at its ceiling without a report was stopped while the tests ran: read the last file the log names.
A runner slower than the ones measured can put a suite over with no fault in any change, which is
why one run opens no issue: on main, the step after it prints the median.

**A new test should fit.** A change that puts a suite over still lands. The task that follows, once
the median of ten runs is over, makes something faster or moves what it covers down a level; it does
not raise the pin.

- A permutation of formatting or of a view's state belongs in a component test of `app/`,
  not in a browser test: see the performance study in
  [Verification](verification.md#performance-study). The browser keeps focus, layout, the
  clipboard, streaming and accessibility.
- A test that only needs what a command prints calls the CLI in process, and one that needs a
  repository copies the template: see [When a test starts a process](#when-a-test-starts-a-process).
- A browser file that loads the page for each case can load it once for several, and a file that
  starts its own server can share one with its neighbours. A state that is only read is read in
  light and in dark on one visit (`inEachScheme`, `test/browser/next/support.ts`).

**Lowering.** After work that made a suite faster, download the reports of at least five CI runs
of that suite and lower its pins to the highest of them plus the suite's margin:

```sh
gh run download <run> -n vitest-report-browser -D reports/<run>     # five times, or more
node quality/time.ts lower browser reports/*/vitest-report.json
```

It never raises a pin, it refuses fewer than five reports, and it refuses a report of another
suite or of the other operating system. It cannot tell a CI runner from another machine, so use
reports from CI only: the pins are measurements of CI's runners, and a report from a
faster machine would lower them to what CI cannot meet. A pin that is higher than what a run
measured is not a failure, unlike a pin on a count of findings: time is not the same twice.
A ceiling is lowered by hand, in the pin file and the workflow together.

**Locally nothing is gated on time**, because machines differ. To see where a run's time went:

```sh
OFS_TEST_REPORT=vitest-report.json npm test
node quality/time.ts report vitest-report.json
```

For the browser suite, add `--reporter=default --reporter=json --outputFile.json=vitest-report.json`
to the Vitest command. `report` prints the totals and the ten slowest files and fails nothing.

## When a test starts a process

On a machine with many cores several copies of the suite run at once, and every process a test
starts is assessed by the operating system's code-signing services before it runs. The suite
used to start about 13,600 (87% of them `git`); the number of launches, not the work in them,
set the speed. So:

- A test that only needs what a command prints and its exit code calls the CLI in process:
  `cli()` in `test/runtime/helpers.ts`, which passes the home, current directory, environment
  and drivers in. It starts nothing.
- A test starts a real process only where the process boundary is what it tests: signals and
  kills, crash and resume, a detached `ofs start`, the human channel's terminal checks, the
  environment of commands the runtime runs, agent adapters, the packed package, `test/browser/`.
- A test that needs a repository holding some files does not run `git init`, `add` and `commit`
  itself: `copyRepo` and `copyRemote` in `test/helpers/repo-template.ts` build it with git once
  per test process and copy it. A test builds its own only when the history is what it tests
  (several commits, branches, a merge). For repeated setup with the same history, use
  `copyGitFixture` with a unique scenario name that includes every option affecting setup.
  The commits and refs are real. Each test may change its own copy.
- A worktree or a commit that test after test makes on such a copy is made with git the first
  time and put into the next copy as files after that: `worktreeAgain`, `commitAgain` and `putOn` in
  `test/helpers/repo-again.ts`, and `pushAgain` there for a push by a clone that has to know of it.
  `refOf` and `headRef` there read which commit a ref names and which branch `HEAD` is on, without
  `git rev-parse` or `git symbolic-ref`. A step that another test already checks (a landing that
  only moves the base, say) is setup too, and its result is put in place instead of running it.
- Tests of one file whose first steps are the same task (run to a gate, or delivered) take it up
  from `keptStart` (`test/runtime/kept-start.ts`): the runtime runs these steps once, and each test
  gets the folders as they were then, at the same path. Tests that only read what a run left share
  the run itself.
- A repository that is copied must be still. `git commit` and `git push` start a detached
  `git maintenance`, which writes in `.git/objects` after the command has returned, so the tests'
  `.gitconfig` (`test/helpers/no-default-home.ts`) turns it off. A helper that gives git another
  global config passes `-c maintenance.auto=false` itself.
- The same `.gitconfig` has git neither wait for the disk (`core.fsync`) nor write its sample hooks:
  a repository of a test is gone when the test ends.
- A file whose tests mostly wait for programs (`git`, `gh`, the CLI) runs them beside each other:
  `describe.concurrent`, and `useTemp("file")`, which removes the folders when all have ended. Each
  test then has a home, a repository and an agent of its own, and none touches the process
  (`process.env`, a stubbed global, a spy on a class, a signal); one that does stays outside.
  An `ofs start` inside the test's process is ended by `interrupt` (`test/runtime/serve-helpers.ts`),
  which reaches that command's own signal listener and no other.
  One that uses `expect.poll` takes `expect` from its context (`async ({ expect }) => …`): the
  imported one fails when a test beside it has just ended.
  With `describe(name, BESIDE, …)` (`test/helpers/beside.ts`) they run beside each other only on
  the forge, where a runner has one run of the suite to itself. On a machine that runs the suites
  of several tasks at once they run one after another: beside each other they ran out of their
  time there, and the check of a task failed on tests its change had not touched. They also run
  one after another on Windows, where starting the programs is what takes the time. There such a file gets faster with fewer
  programs, or split in two, so that another worker or runner can take a part.
- A test that starts the built CLI takes it from `useBuiltCli` (`test/helpers/built-cli.ts`). At
  least one test of each behaviour runs `modules`, the entry as it ships. The others may run
  `quick`: the same sources in one file, which starts sooner, and a look every 20 ms in place of
  500. What a test only needs to be there first (a factory registered, a task queued) `prepare`
  does with the same file inside the test's process. The scripted agent (`test/harness/fixtures/mock-agent.ts`) is made one file per run too.
- A file with hundreds of cases on one factory takes its copies from a `FixturePool`
  (`test/helpers/fixture.ts`): what a case changed is put back, and the pool fails a case that
  changed a file it did not ask the fixture for.
- Benchmark suites share one history built by `examples/bench/make-repo.mjs` per run.
  Each suite copies the whole repository before checking out a commit or creating worktrees.
  A watch rerun uses a new build folder. Outside global setup the fixture script runs directly.
- The control room's tests get a fixture home from `makeFixture()` (`test/ui/helpers.ts`), which
  copies one built per run (`test/ui/fixture-template.ts`, made ready by
  `test/helpers/global-setup.ts`). The template records which files contain its
  paths or factory ids after the databases are checkpointed. Each copy rewrites those files
  before renaming the factory folders.
  For the large case, the fixture builder adds the bulk factory and 5,000-event task only
  to the private copy. The standard histories are built once across sizes.

A test does not start a program it has just written when the same program can be written once
for the whole run: a macOS machine assesses a program the first time it starts at a path it has
not seen, and a copy of `node` made per test (the old fake `gh`) cost the machine's
`syspolicyd` 10 to 20 CPU seconds per test file and slowed every file beside it five times over.
`test/helpers/fake-gh.ts` copies `node` as `gh` once per version of `node`, into
`node_modules/.cache/ofs-fake-gh`, and later runs start the same file (639; a copy, never a
hard link: a link is the machine's own `node`, and decision 386 says what that cost). `shellGh` in
`test/helpers/fake-gh-shell.ts` is the same fake as a shell script, which starts several times faster:
use it in a test that calls `gh` often (681; on Windows it is the copy). The counter's last
column says how many seconds ago the started program was written when that is under a minute.

CI spreads the root suite over fresh runners, six on Windows and three on Linux
([What CI runs](#what-ci-runs)). Each installs both packages, and every runner finishes
even if one fails. This trades installs for less elapsed time: an install is 15 s on Linux and
40 s on Windows, and the tests were 5 to 9 minutes. Local `npm run check` runs the whole suite.

Each shard lists its ten slowest files in the job summary, including on passing runs, and
every job that runs tests does the same from its time step ([Time is pinned](#time-is-pinned)).
The Vitest JSON report measures from the first test start through the last test finish.
File spans overlap and omit setup before the first test. Use the job step duration for
the total. To inspect a local report, run `node .github/windows-summary.mjs vitest-report.json`.

To count the launches of a run: `OFS_SPAWN_LOG=/tmp/spawns.tsv npx vitest run [path]`, then
`node scripts/spawn-report.mjs /tmp/spawns.tsv` (launches per program and per test file; the log
says whether `src/` or the test asked). `test/helpers/count-spawns.ts` sees the launches of the
test process only, not what a launched program starts in turn.

### What a run leaves behind

Nothing in the machine's temporary folder, whether its tests pass or fail. Each run of the root suite
and of the browser suite makes one folder there, `ofs-test-run-…`, and gives it to its workers as
`TMPDIR`, `TMP` and `TEMP`. All that a test or a program it starts makes in the temporary folder is
therefore in it, and the global teardown (`test/helpers/global-setup.ts`) removes it. Do not clean up
in a listener for `exit`: a worker of Vitest never calls it. `test/helpers/leftovers.test.ts` runs a
file that cleans up nothing, once passing and once failing, and looks. Two things are not covered: a
run that is killed leaves its one folder, and `npx` keeps a `node-compile-cache` of its own there.

Runs before 2026-12-25 left a folder for every test process, `ofs-repo-template-…` or
`ofs-landings-…`, and a machine can hold a hundred thousand of them. No run removes those. Remove them
yourself, which can take minutes:

```sh
find "${TMPDIR:-/tmp}" -maxdepth 1 -type d -mmin +120 \
  \( -name 'ofs-repo-template-*' -o -name 'ofs-landings-*' -o -name 'ofs-test-run-*' \) \
  -exec rm -rf {} +
```

It leaves the folders of the last two hours, which a run at work may still use. On Windows, in
PowerShell, while no suite runs:
`Get-ChildItem $env:TEMP -Directory | Where-Object Name -Match '^ofs-(repo-template|landings|test-run)-' | Remove-Item -Recurse -Force`.

### Launches are pinned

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

The pin is `quality/pins/launches.json`. **It may fall and not rise**: over it, the test fails and
prints every launch with its call sites, innermost first. To lower it, take a launch away (read it
with `readRef` or `repositoryAt`, ask git several things in one command, or pass on a value already
read in the same step), then write a lower number in the file by hand: a number that is too low
fails and prints the count found. `npm run pins:lower` does not touch this file.

## The clock and the time zone

A test reads neither the machine's zone nor its present day. Every Vitest configuration of the
deterministic and browser tests sets the zone to UTC, and a test in each project fails when it is
not; a test that needs another zone on purpose sets it itself and says why (in `app/` by
naming the zone in the call, because `TZ` set inside a worker thread has no effect). A test whose
result depends on the present gives the code a fixed `now` that fits its fixture's dates
(`FIXTURE_NOW` for the fixture home), or sets the time of Vitest's fake clock first;
`test/quality/clock.test.ts` fails when a file under `test/numbers/` reads the machine's present
instead. The same file runs the date-range tests at 23:58 and at 00:01. To run any file of the root
suite at a chosen time: `OFS_TEST_NOW=2026-12-23T23:58:00 npx vitest run test/ui/numbers.test.ts`.
It moves `Date` in the test process only, not in a program the test starts.

## The page's package

[`app/`](../app) is the page of `ofs ui` ([`ui.md`](ui.md#the-page)): React, with its own
`package.json` and lock file, and its own gate (`npm run check` in that folder, or
`npm run check:app` here). It
started empty, so it has no pins: every rule above applies in full, with the React rules added
(the rules of hooks, no array index as a key, and no markup written from a string, because
every text the page shows comes from an event log and is untrusted). It has a coverage floor of its
own. `app/quality/source-rules.ts` states its rules over the source text;
`app/src/page-source.test.ts` adds that the page's HTML has no inline style, handler or script
and that no source loads anything from another origin.

It is built into `dist/app/page`, and its browser tests are in `test/browser/next/`. Its server,
`src/app/server/`, is part of the root's gate, and the tests of the reading API it serves
(`test/ui`) run against it.

The API's types, `src/ui/server/api-types.ts`, are the contract between the server and the page.
Most of them are read only by `app/`, which the root's Knip does not scan, so the file is a Knip
entry: an exported type is not reported as unused because only the page imports it.

## Changing the gate

The gate's own files are code: `quality/*.ts` is type-checked, linted with no pin, and tested
(`test/quality`). A change to a configuration file of the gate, to `quality/` or to a pin file
is a change to a control. The repository's factory rates those paths as high risk, and a reviewer
reads such a diff as they would read a change to the permission policy.

`npm run test:floor` is what keeps a wide configuration honest: for each gate there is a small
wrong file under `quality/fixtures`, and the script fails unless the gate rejects it with the
expected reason.

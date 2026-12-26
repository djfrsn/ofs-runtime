# The quality gate

One command is the bar for every change:

```sh
npm run check
```

A person runs it locally. This repository's factory runs it once for a change: at the landing, after
clean installs, on what it is about to push
([delivery.md](delivery.md#how-this-factory-lands-a-change)). Before that it runs none: the implementer
tests the change as it likes.
CI runs its parts side by side on pull requests and merge groups ([What CI runs](#what-ci-runs)). During implementation, use focused tests;
`npm run checkpoint` runs the types, the format, the pins and the tests near the change. See [Verification](verification.md) for the policy
and the adoption guide. Once dependencies are installed, the gate needs no model,
network or sign-in.

### What CI runs

CI runs the gate (`.github/workflows/ci.yml`) on pull requests, in the merge queue and on every push to main, on Linux and on Windows, in parts that
run side by side. It is the work of `npm run check` without the coverage, cut so that no runner waits for
another (decisions 570 to 575).

| Job                 | Runs                                                                                              | Where               |
| ------------------- | ------------------------------------------------------------------------------------------------- | ------------------- |
| `linux-checks`      | Types, format, pins and the floor                                                                 | One Linux runner    |
| `linux-app-tests`   | The page's tests                                                                                  | Two Linux runners   |
| `linux-app`         | The rest of the app package's check, `check:app`                                                  | One Linux runner    |
| `linux-tests`       | The root tests                                                                                    | Five Linux runners  |
| `linux-report`      | The time of the five runners' tests as one                                                        | One Linux runner    |
| **`test`**          | Nothing itself: it fails unless the five above succeeded                                          | Required check      |
| `windows-checks`    | Types, format, pins, the floor and the build                                                      | One Windows runner  |
| `windows-app-tests` | The page's tests                                                                                  | Two Windows runners |
| `windows-app`       | The rest of the app package's check, `check:app`                                                  | One Windows runner  |
| `windows-tests`     | The root tests                                                                                    | Six Windows runners |
| `windows-report`    | The time of the six runners' tests as one                                                         | One Linux runner    |
| **`test-windows`**  | Nothing itself: it fails unless the five above succeeded                                          | Required check      |
| `job-times`         | On main only, after the rest: warns of the jobs close to their ceiling ([below](#time-is-pinned)) | One Linux runner    |

**The required checks only gather.** `test` and `test-windows` are the names the repository's
rules require, and each has one step: every job it needs must have ended as a success. A part that
failed, was cancelled, was ended at its ceiling or did not run fails the check; a check that was
itself skipped would count as passed, so both run whatever became of their parts.
`test/quality/time-ci.test.ts` holds the workflow to this, and to running every part that
`npm run check` chains: a part added to the script and not to `linux-checks` fails there, and so does
one added to the page's own `check` and not to both `linux-app` and `windows-app`.

**The setup is written once.** Node, npm's cache and the two installs are the action
`.github/actions/setup`, which every job that checks the repository out uses next, in every
workflow: another version of Node is a change of that file alone. A job that installs in another
way passes `install: false` and has a step of its own. `test/quality/setup-action.test.ts` holds
this (decision `D-ci-setup-1`; `D-ci-setup-2` says why the two report jobs are not one workflow).

**The files are dealt by time.** With `--shard`, Vitest deals files by a hash of their paths and
counts files, not time. `test/helpers/shards-by-time.ts` deals them by what each took on CI, the
longest first, each to the runner with the least so far, as the browser suite's are. The times
are per system, in `test/weights/linux.json` and `test/weights/windows.json`: a file that starts
many processes costs six times more on Windows and not on Linux. A file that is in neither
counts as a middling one. A file that two projects run (the server tests of `test/ui`) goes to
one runner with both runs.

The automation [`test-times`](../factory/automations/test-times/automation.md) keeps the times of
all five suites fresh, the browser suite's too. Once a day it reads the reports of main's newest green
run; when files without a recorded time hold 5% or more of a suite's time, a task writes the times again
and lands them. A command does the work: the only agent turns are those that write the pull request and
its note. By hand it is one suite at a time, from a report of the whole suite; the command reads
from the report which suite it is:

```sh
gh run download <run> -n vitest-report-gate-windows -D reports/<run>
node quality/time.ts weights reports/<run>/vitest-report.json
```

The page's tests are dealt the same way by `app/vitest.config.ts`, with
`test/weights/app-linux.json` and `test/weights/app-windows.json`. No job makes one report of
theirs, so that is a step of its own when their weights are written again:

```sh
gh run download <run> -p 'vitest-report-app-linux-*' -D reports/<run>
node quality/time.ts merge vitest-report.json reports/<run>/*/vitest-report.json
node quality/time.ts weights vitest-report.json
```

To run one runner's share: `npx vitest run --shard=2/6` (on Windows, the share of a Windows
runner; elsewhere the weights are the Linux ones, so use `--shard=2/5` for a Linux runner's).

**Coverage is held at the landing.** `npm run check` measures it, for `src` and for the page, against
the floors of `vitest.config.ts` and `app/vitest.config.ts`; the landing runs that once, on what it is
about to push. CI runs the same tests without it. Measuring took a fifth to a quarter of a Linux
runner's time, and in 74 failed runs up to 2026-12-26 it was never what was wrong: 23 times it failed
beside a failed test, and once because a runner's report was missing. A change merged through the
forge's queue or by hand, and not by the landing, is held to no floor: run `npm run check` on it first.

**Runners differ.** The forge gives a job one of several processors. The same share of the same tests
took 154 s on a fast one and 217 s on a slow one (2026-12-26). So a share is held well under its
ceiling on the slowest one; a memory file system and eight workers instead of four made no difference.

**The Windows tests' temp folder is on the workspace drive.** The tests make their repositories
and homes in the temp folder, and the runner's own is on the system drive under the user's
profile. With a folder on the workspace drive the same files took 13% to 17% less on the same
CPU. The profile's folder has an 8.3 short name in its path (`RUNNER~1`), and the suite has
always run under it: a path the runtime compares must come out in the long form git prints
(`realPath` in `src/registry/git.ts`). The workspace drive gives no short names by itself, so the
job switches them on for that drive and fails when the folder did not get one.

#### What runs on main

The whole gate on Linux and on Windows, and the browser suite, in one run on main's newest commit. This
repository's factory lands a change on its own check, on one machine, and pushes it past the queue with
the ruleset's bypass ([dogfood.md](dogfood.md#landing-on-its-own-check)): the run on main is where
another system and the browser see the change first. Which commit is tested, and what a red run starts,
is in [delivery.md](delivery.md#after-the-merge). The pull request of a task of the factory runs nothing.

### The browser suite runs after the merge

The Chromium suite (`test/browser/`, `npm run test:browser`) runs on main only, in the job
`browser-tests` of `ci.yml`. The owner decided on 2026-12-23 that no landing waits for it: it took 20 to
24 minutes against 8 to 11 for everything else, and tests that raced dropped seven changes from the
queue in a day. Before its review a change runs, on the
factory's machine, only the browser tests it adds or edits and one short test of each page it touches
(`test/browser/next/opens.test.ts`: the page opens, answers its first action, fits a wide window and a
phone, and axe finds nothing in light or dark). It took about two seconds a page on 2026-12-26; all the
tests of the task's page took 17 minutes one after another. A change of what the pages share runs the
short test of all of them. `test/quality/checkpoint.test.ts` fails for a page without a row there.
A change that can break a test that walks everything runs that one too ([below](#the-tests-that-walk-everything)).

One part of it is held before the merge for every change: the suite's lists of what the workbench
must draw (`test/browser/next/sections-*.ts`) name the same sections and states as the workbench, in
order, each section once, and say which state is drawn on one surface only (`once`). Else
`app/src/workbench/browser-lists.test.ts` in the page's gate fails and names the section, the state
and the file. It draws nothing.

Each runner of the job installs both packages, builds the page and launches Playwright's default
headless shell, cached with FFmpeg by platform, Playwright version and browser manifest; every run
installs system dependencies and any missing binaries.

**Four runners share the files.** On 2026-12-24 the suite no longer fitted its ceiling of 28
minutes: 1,485 tests, each a visit of a page of about 0.9 seconds on a runner, spread over
loading, drawing, a picture and axe with no part that stood out, so only doing visits side by
side made it shorter. The `browser-tests` job is a matrix of four runners (`--shard=1/4` to
`4/4`). Each runs its files side by side,
one for every two processors and four at most, as a developer's machine does (the implementer's
checkpoint asks for eight at most, `OFS_BROWSER_WORKERS`), the longest first by the times below; the few that use the
clipboard, hold measured time against a limit or record in real time run after them, one at a time
(`ALONE` in `vitest.browser.config.ts`). The files are not dealt by Vitest's hash of
their paths, which gave one runner a third of the suite's time: `test/browser/shards.ts` deals
them by what each took on CI, the longest first, each to the runner with the least so far. The
times are in `test/browser/weights.json`; a file that is not in it counts as a middling one, so a
new file adds no line there. `test-times` writes it again ([above](#what-ci-runs)); by hand:

```sh
gh run download <run> -n vitest-report-browser -D reports/<run>
node quality/time.ts weights reports/<run>/vitest-report.json
```

`test-browser` runs after the four, whatever became of them: it makes one report of theirs
(`node quality/time.ts merge`), prints its time as one suite, keeps it as
`vitest-report-browser`, and fails when a runner failed or was ended at its ceiling. To run one runner's share: `npx vitest run --config vitest.browser.config.ts
--shard=3/4`. Because a file is what a runner gets, a file that grows long is split by what it
checks (`sections.test.ts` and `sections-moves.test.ts`), and one that makes the same check of
every section by the sections (`sections.test.ts` and the three beside it, `sections-second.test.ts`
to `sections-fourth.test.ts`, a quarter of the list each).

#### The tests that walk everything

Some browser tests go over every state, every section of the workbench or every page, or hold a sentence
that several pages say. A change far from them breaks them, and neither their names nor their imports
lead there. In the night of 2026-12-26 five of them broke on main, and each cost a repair and about an
hour in which nothing was released. So the implementer's checkpoint runs them when the change can break
them. Such a test says what it walks in a line at its top, and that line is the only list:

```ts
// @walks sections states
```

| Kind       | The tests                                                                                                                     | The checkpoint runs them when, under `app/src`,                                                                                                                                             |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `sections` | `sections.test.ts` and its three parts, `sections-moves.test.ts` and its second half, `tab-stops.test.ts`, `now-card.test.ts` | a `*.bench.tsx`, a file of samples of the kit or a file of `workbench/` changed; a `.tsx` of the kit came or went, or exports another set of components; a page's `*.bench.ts` came or went |
| `states`   | `sections.test.ts` and its three parts, `phone-width.test.ts`, `shell-states.test.ts`                                         | a file changed that holds the states of a page or of the frame, or the made-up answers they are drawn from (`*.bench.ts`, and `seed` or `made-up` in the name)                              |
| `pages`    | `no-ring.test.ts`                                                                                                             | `shell/address.ts` or `shell/navigation.ts` changed, or a page's `*.bench.ts` came or went                                                                                                  |
| `words`    | `risk-words.test.ts`, `task-head.test.ts`, `titles.test.ts`, `shell-states.test.ts`                                           | the change edits a sentence the test holds                                                                                                                                                  |

- **In doubt they run.** The first three rules look at which files changed, not at whether a state in one
  really came or went.
- **A sentence** is a string in double or single quotes, a template, or the text between two tags. A string
  or a template inside a value of a template is one of its own. One that a changed file said and no changed
  file says any more was edited; a template is compared whole, but for the code of its values. A walking
  test of any kind holds it when it has, outside its comments, three of its words in a row, or all of it
  when it is shorter, also a single word. The parts of a template between its values are each looked for
  alone. A comment after code in a test is still read when it has a quote in it.
- **A change of comments alone runs none**, also in a file that holds states or sections.
- **A change without page code runs none.** Page code is `app/src` without its tests. A walking test
  that the change itself edits runs all the same, as every edited browser test does.
- **What they cost**, measured on the factory's machine (30 processors, with other tasks at work, load
  20 to 40, 2026-12-26): 69 to 71 s for `sections`, 64 to 67 s for `states`, 64 to 70 s for both, and 73 to 84 s for all
  fourteen files, with up to eight side by side. The build of the page before them takes some five
  seconds and is needed for the short test of a page too. A machine with fewer processors runs fewer
  side by side and takes longer. Of the last 70 commits of `app/src` that day 50 (71%) run one, and it adds
  57 s to a commit on average, 79 s where one runs and 85 s at most: worked out from the times of the
  fourteen files in one run, eight side by side. Above 85% the rule would pick nearly everything, and
  should be thought over instead of widened.
- **What is left to main**: a page's own test that repeats a shared sentence and has no such line. The
  tests of the pages took 17 minutes for one page, which is why the checkpoint does not run them.

`test/quality/walking-tests.test.ts` fails, with the name of the file, for a browser test that walks the whole
workbench without the line. It knows one by the lists it takes (the suite's, the workbench's own links, the
app's) or by a list of its own that names half of the sections or of the pages. It cannot know a test
of shared words: give such a test its line by hand. The rules are in `quality/walking-tests.ts`.

#### A red browser suite starts a task

As any other failure on main does: the watch reads the browser's results in the same run, and starts one
repair that names the landing and the test
([delivery.md](delivery.md#when-the-target-branch-is-red)). It opens no issue.

## What it checks

| Part               | Command                 | What fails it                                                                                                                                                                        |
| ------------------ | ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Types              | `npm run typecheck`     | Any compiler error under `strict` and `noUncheckedIndexedAccess`                                                                                                                     |
| Format             | `npm run format:check`  | A file the formatter (Biome) would change. `npm run format` fixes it                                                                                                                 |
| Pins               | `npm run pins`          | A new finding of the linter, the stricter compiler flags or the unused-code check; a new comment that switches a check off; a new type assertion; a pin that is higher than the code |
| Tests and coverage | `npm run test:coverage` | A failing test, or coverage of `src` under the floor: 90% of lines, statements and functions, 80% of branches                                                                        |
| The floor          | `npm run test:floor`    | A gate that accepts a fixture it exists to reject, or rejects it for another reason                                                                                                  |
| The page's package | `npm run check:app`     | Any finding at all in [`app/`](../app): it has its own gate and nothing pinned                                                                                                       |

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

## A test file names its group

The group says what a failure of the test means. It is one line at the top of the file, Vitest's tag
for a whole file:

```ts
// @module-tag data
```

| Group        | What the test guards                                              |
| ------------ | ----------------------------------------------------------------- |
| `data`       | A store, a log or a saved file of a user could be lost or misread |
| `protection` | What an agent may do, who decides, what may land, secrets         |
| `ordinary`   | Everything else                                                   |

- **A new test file without a group is refused** by `npm run checkpoint`. It looks at the test files
  the branch adds, since `OFS_TASK_BASE` or, when that is not set, since the branch left
  `origin/main`. A file that came with a merge of `origin/main` is not the branch's. A file that was moved with `git mv` is not a new one, unless most of
  it was rewritten too.
- **An older file without the line is ordinary.** Give it the line when it turns out to be one of the
  other two.
- **`npm run test:group data`** runs the tests of a group, in both packages, without those of the
  browser suite and of `npm run test:real`.
- **`groupOf`** in `factory/land/groups.mjs` gives a script the group of a test file by its path.

**The store of an earlier release** (`test/exec/older-store.test.ts`) is opened with today's code, and
every task, event and text in it must still be there. `test/fixtures/older-stores/make.mjs` wrote it with
the code of the release it is named after. Add the next one in the change that raises
`SCHEMA_VERSION`, when the newest release has a schema that no file there has.

## A generated test

Most tests are plain examples: one case, written out, with what must come of it. **A plain example is
right** when what must come of it is particular to the case, and for every fault that was found.
**A generated test is right** for a rule that must always hold, whatever happened before, where the
cases that break it are orders of events nobody thinks of. It says the rule and what can happen, and
fast-check makes the cases up. It must not work out the expected result a second time in its own way.

There is one: a task's stored state always matches its log (`test/exec/task-history.test.ts`; what a
history holds and what is checked is in
[the design page](design/runtime-verification.md#3-generate-implementation-tests-and-compare-every-durable-prefix)).
The gate plays 200 histories from one fixed seed, the same ones every time, in about six seconds.
A failure prints the smallest history that still fails, and the command that plays exactly that one
again:

```sh
OFS_HISTORY_SEED=<seed> OFS_HISTORY_PATH=<path> npx vitest run test/exec/task-history.test.ts -t "holds for every history"
```

The seed and the path belong to a version of the test: another generator makes other histories from
them. So a history that found a fault is written out as a plain test in the same file, from the line
"As data" of the failure.

**New ones every night.** `.github/workflows/histories.yml` plays new histories on main for ten
minutes (`OFS_HISTORY_MINUTES`), each round of 500 from a new seed. It is not a required check, no
pull request, push or landing waits for it, and it calls no model. When the test fails,
`node quality/history-red.ts` opens an issue with the label `factory`, so the poll starts a task
([dogfood.md](dogfood.md)), with the smallest history, its seed and its path. While that issue is
open, another night's failure is a comment on it. A green night does not close it: other histories
passed, which says nothing of the one that failed. A run that ends without a failed test in its
report opens nothing and is only red.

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

The target is under 100 ms for `ofs --version` and under 150 ms for `ofs tasks`. When it was measured,
[before and after the CLI became one file](history/quality-2026-12.md#how-long-a-command-takes-to-start),
the first was met and the second was not.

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

For a real verification [measurement](history/verification-2026-12-20.md#cost-of-seven-changes), build a trusted
committed checkout and run `npm run task-overhead -- --verify`. It clones HEAD, uses the real
factory checks and two scripted review kickbacks, and can contact the npm registry. The forge
and agent stay local. A failed check or an unexpected sequence fails the benchmark.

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

| File                        | Covers                                            |
| --------------------------- | ------------------------------------------------- |
| `quality/pins/runtime.json` | `src/` except `src/ui/`, `scripts/` and `stress/` |
| `quality/pins/tests.json`   | `test/` except `test/ui/` and `test/browser/`     |
| `quality/pins/ui.json`      | `src/ui/`, `test/ui/`, `test/browser/`            |

Two more files there pin other numbers: `time.json`, the ceilings of CI's jobs ([Time is pinned](#time-is-pinned)), and
`launches.json` ([Launches are pinned](#launches-are-pinned)).

The checks behind the pins, each of which can be run alone (`node quality/ratchet.ts check lint`):

| Check        | Counts                                                                                                                                                                                                  |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `lint`       | Errors of the linter, by rule                                                                                                                                                                           |
| `lint-types` | Errors of the type-aware pass, by rule                                                                                                                                                                  |
| `types`      | Errors of the compiler under the stricter flags, by error code                                                                                                                                          |
| `unused`     | Unused files, exports, exported types and dependencies                                                                                                                                                  |
| `escapes`    | Comments that switch a check off (`oxlint-disable`, `@ts-expect-error` and the like). None existed when the gate was made, so none is pinned                                                            |
| `assertions` | Every type assertion, with or without a `SAFETY:` comment. The linter accepts an assertion that has the comment; this count does not fall when a comment is written, only when the assertion is removed |

## Time is pinned

**Each CI job has a ceiling** (`timeout-minutes` in `.github/workflows/ci.yml`), and
so has the step that runs its tests. The numbers are in
[`quality/pins/time.json`](../quality/pins/time.json), and `test/quality/time-ci.test.ts` fails when the
workflows and that file differ. **A ceiling rises only by the owner's decision**; it is lowered by
hand, in both places. A job at its ceiling ends and is not a success. The step's ceiling is lower and
ends the step as a failure, so the steps after it still run, the time report among them.

**A run on main warns before that.** `node quality/time.ts jobs` asks the forge what each job of the run
took, and a job that used more than 80% of its ceiling is a warning of the run with its name, its time
and its ceiling. The same lines are in the summary of the job that asks, `job-times`, after
every other job. It fails nothing, and says so when the forge does
not answer. It still runs when it asks, so it is not measured.

**The time of the tests has no limit and raises no alarm.** Tests grow with the project, so their time
rises, and that is no fault. Each run prints what its tests took: the job that gathers a suite's runners
(`linux-report`, `windows-report`, `test-browser`) runs
`node quality/time.ts check <suite> vitest-report.json` whether the tests passed or not, which writes the
sum of all files and the ten slowest to the log and the job summary. A file's time is from its first
test's start to its last test's end. The report is kept as an artifact (`vitest-report-<suite>`) for 14
days. One that is missing, malformed or another suite's fails the step. No run opens an issue about time
and no task starts from one. What checking costs is looked at once a week instead
([below](#what-checking-costs)).

**How a ceiling is set.** From the last ten successful runs on main (five, where a job is new): the
highest of them plus a quarter, rounded up to a minute, and on Windows plus a half. The runs behind the
numbers are in [the history](history/quality-2026-12.md#the-time-pins-2026-12-24). Some are loose and can
fall once enough runs are read: those of `test`, `windows-tests` and `browser-tests` are from before the
suites were spread over runners, and `linux-app-tests`, `linux-app`, `windows-app-tests` and
`windows-app` have the ceilings of the jobs they were cut out of (D-page-shards-1).

**Where a new test belongs:**

- A permutation of formatting or of a view's state belongs in a component test of `app/`,
  not in a browser test: see the
  [performance study](history/verification-2026-12-20.md#performance-study). The browser keeps focus, layout, the
  clipboard, streaming and accessibility.
- A browser test holds what a person would notice (it fits, nothing overlaps, the keyboard reaches
  it, the page says what the record holds) and no copy of the design: no size in pixels, colour,
  count of samples, duration or sentence that a person may change on purpose. Where it needs such a
  value, it reads it from the source (a token, a constant, the made-up data).
- That a component does not move under reduced motion needs no test of its own where a stylesheet
  moves it: `app/src/styles/motion-rules.test.ts` holds that every transition and animation is timed
  by a duration token, which reduced motion makes 0, and the browser reads that once
  (`workbench.test.ts`) and on every section of the workbench (`sections-moves*.test.ts`). Motion
  that a script drives has its own test, as has what waits for a move to end.
- A test that only needs what a command prints calls the CLI in process, and one that needs a
  repository copies the template: see [When a test starts a process](#when-a-test-starts-a-process).
- A browser file that loads the page for each case can load it once for several, and a file that
  starts its own server can share one with its neighbours. A state that is only read is read in
  light and in dark on one visit (`inEachScheme`, `test/browser/next/support.ts`), and where the
  narrow window matters, in that too (`inEachLook`).
- The browser reads the look of a page's fullest, longest and empty states, and of a state that is
  drawn in a way of its own. Every other state is opened by the page's own test in `app/`, which says
  what it says. A new state gets a row in the browser's list only when its layout is new, and a new
  behaviour gets a browser test only when it needs a real browser.

To see where a local run's time went:

```sh
OFS_TEST_REPORT=vitest-report.json npm test
node quality/time.ts report vitest-report.json
```

For the browser suite, add `--reporter=default --reporter=json --outputFile.json=vitest-report.json`
to the Vitest command.

## What checking costs

```sh
node factory/checking/cost.mjs
```

It reads the runs of the workflow `ci` from the forge, by the signed-in `gh`, and prints the last seven days
beside the seven before and beside the week of the last improvement: machine minutes of a run (the median,
by system and by job), runs for each landed change, machine minutes for each landed change (by system),
how long a person waits for a result, and how many source and test files there were. It starts nothing.

- **Machine minutes for each landed change** are those of all runs that ended, failed ones, cancelled ones and
  attempts too, divided by the pull requests merged into main. The medians are of the runs that tested
  something and passed at the first attempt.
- **The wait** is from the creation of such a run to the end of its last job, without `job-times`.
- **The browser suite is in it** since it is a part of `ci`, on main only. A week from before that is not
  like one after it.
- **A job that only runs from forks have** is in the row `other`: its name is text of a stranger, and the
  table goes into a task's request.
- **With too few runs** in a week, under 20 that passed at the first attempt or under 10 landed changes, it says
  so and compares that week with nothing.

**The loop** [`checking-cost`](../factory/automations/checking-cost/automation.md) makes the same
measurement on Mondays and starts at most one task, with the whole measurement in its request. It is
on since 2026-12-26. A task starts when machine minutes for each landed change, or the
wait, are 25% or more over the week of the last improvement (`--over` in the loop's file). That week is
the seven days from the landing of the last task with the ticket `X-cheaper-checks`, or from the day
`--since` in the file while no task created after that day has landed. Nothing starts while

- a task with that ticket is open;
- the last improvement is less than a week old, or one of the weeks it needs has too few runs;
- **the last task saved under 10%**, or its record names no commit on main: none it was resolved
  with (`ofs resolve`, or the runtime that found its work there), none of a stage that merged it and none
  of a merge the runtime noticed. A commit the forge does not have is none. Each measurement says what the
  last task cost, and what it saved: the week before it landed against the week after, in the numbers
  it was started for. Whether another one is worth its price is then for a person to say: start one with
  `ofs run --ticket X-cheaper-checks`, which the loop measures like its own, or write a later day after
  `--since`.

When nothing starts, the poll's record keeps the measurement and the reason: on the loop's page of the
control room, in the history of its polls, and in `ofs triggers checking-cost --json`.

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
  per run and copy it. A test builds its own only when the history is what it tests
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
  `quick`: the same sources in one file, which starts sooner, and a look every 20 ms in place of 500. What a test only needs to be there first (a factory registered, a task queued) `prepare`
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
  `test/helpers/home-copy.ts` does the copying. The tests of older proposals use it as well:
  `setupIn` (`test/improve/propose-helpers.ts`) runs its three tasks once per test file and kind of
  factory, and gives each test a copy.

A test does not start a program it has just written when the same program can be written once
for the whole run: a macOS machine assesses a program the first time it starts at a path it has
not seen, and a copy of `node` made per test (the old fake `gh`) cost the machine's
`syspolicyd` 10 to 20 CPU seconds per test file and slowed every file beside it five times over.
`fakeGh` (`test/helpers/fake-gh.ts`) is a shell script, one file for the whole run
(`test/helpers/fake-gh-shell.ts`): a start of it takes some 10 ms and one of `node` 40 (681,
D-suite-time-1). Windows cannot start a script as a program, so there `fakeGh` copies `node` as
`gh` once per version of `node`, into `node_modules/.cache/ofs-fake-gh`, and later runs start the
same file (639; a copy, never a hard link: a link is the machine's own `node`, and decision 386
says what that cost). The counter's last column says how many seconds ago the started program was written when that is under a minute.

CI spreads the root suite over fresh runners, six on Windows and four on Linux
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

What the runtime itself starts is most of what a run of the suite starts, and nearly all of it is `git`.
A launch costs about
72 ms on Windows and 12 ms elsewhere. So the runtime reads where a repository is, `HEAD`,
`MERGE_HEAD` and a branch from git's files (`src/registry/git-files.ts`, 732), and the commit a new
task starts from when it has a file of its own there (D-start-point-1); what that took away is in
[the history](history/quality-2026-12.md#launches-of-programs-2026-12-24).

What is pinned is one small task: `test/quality/launches.test.ts` runs a task through a blueprint
of two stages and a gate on a fixture repository, answers the gate, shows the task, and counts
what `src/` started: 9 programs, 8 of them `git`.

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

## What goes to the history

A plan goes to [`history/`](history/README.md) when it is built or dropped, and a dated measurement, study or record when it no longer decides anything: with its text, in the change that makes it so.

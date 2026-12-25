# Benchmarks

A page of the control room ([`ui.md`](../ui.md#the-page)), in
[`app/src/pages/benchmarks/`](../../app/src/pages/benchmarks).

The page of one factory at `/<factory>/benchmarks/<suite>` (without a suite, the first), built to
the boards `Benchmarks` and `BenchResult`. The head has the suite, chosen from a menu over the
title, its description, **Edit suite** (off) and **Run**, which leads to
[the form that plans a run](#planning-a-run) (for a suite the factory's files do not declare it
shows the command, `ofs bench <suite>`). Three tabs, each with its count: **Runs** lists the runs of the suite:
name, status, start, tasks, configurations, time and cost; the row is the link. A run is listed
from the moment it is queued ([`measure.md`](../measure.md#a-queued-run)): **Queued**, **Running**,
**Cancelling** or **Cancelled**; **Succeeded** when its report is written; **Failed** when a
configuration measured nothing, or when the report cannot be read (one of an earlier version is then
listed with every suite, since it names none, and its tasks and configurations are a dash). The
address of a run that goes on says how it stands, and `ofs bench show` how far it is. **Tasks** has each task of the suite, the commit it starts from and how many checks
prove it; **Config** has each configuration with the harness, model and worker it overrides. Each
tab begins with a line that says where what it lists comes from.

`/<factory>/benchmarks/<suite>/<run>` is what a run found (`-` stands for a suite that is not
known), and the path in the top bar ends with the suite and the run. From top to bottom:

- The head: the way back to the suite, the run with the ways to the run of the suite before it and the
  one after, its status and its counts; **Export CSV** and **Re-run**, which shows the command.
- A card with the [verdict](../measure.md#the-verdict) of the run. **Highest quality** names the best
  configuration with its Overall and the range of its lead. When the run cannot tell, it says **No
  clear winner** over a line from one configuration better through **Same** to the other better, with
  the likely range on it. When the run compares nothing, it says **No recommendation** and why. Under
  it six facts: counted trials and what became of the others, total cost, run time, time limit,
  factory commit and who started the run. Beside it **Additional recommendations**: the most
  efficient configuration, what each cheaper one gives up, the lowest cost option, a cost that is
  not known, and the summary.
- **Configurations**: each with the [mark](workers.md#marks) of the agent it ran, or of the model
  where it names no agent, and what it overrides; its scores with their ranges, the best Overall
  first, and what a trial cost and took. The line beside the title says what Overall is made of.
  There is a column **Quality** only when a validated scorer graded the trials.
- **Correctness and cost**: a point for each configuration, with a line for the likely range. At most
  six are drawn, and all are in a table that is not drawn. One whose cost is not known for all its
  trials is named under it.
- **By task**: a table of task by configuration with the trials passed ("3 of 3"). A task that failed
  in every configuration has a sign, and a line over the table asks to check it. With a validated
  scorer its grades stand beside it, with the judge's name and how close the judge is to each
  configuration: same model, same company or other company. The grades of a judge that is not
  validated are not sent ([`measure.md`](../measure.md#hidden-until-validated)).

The page works out none of this: the numbers of the verdict and its sentences are the report's.

A report of a version before the verdict opens with the facts of the run, a dash where the
recommendation, the Overall score and the summary would be, **Task correctness vs average cost**,
the configurations (a row opens to its trials, how many timed out and what it overrides) and **By
scorer**, where a cell with `*` had a trial whose check ran into its time limit.

**Export CSV** hands out the trials of the run as a file made in the browser (`<run>.csv`), with a
column `timed_out`; a cell of text that starts with `=`, `+`, `-` or `@` and is no number is written
with a `'` before it.

## Planning a run

`/<factory>/benchmarks/<suite>/new` is built to the board `BenchNew`. It reads the suite from the
page's own read and `GET /api/bench-estimate?factory=<id>&suite=<slug>`, and sends nothing.

- **Tasks**: each task of the suite with a box, how many checks prove it and the commits it starts
  from; all are taken at first, and **Clear** or **Select all** takes none or all.
- **Configurations**: each configuration the suite declares, with what it overrides.
- **Scorers**: what decides a trial (its task's checks) and what reads it (the built-in judge).
- **Trials per task**: 1 to 20, a step at a time.
- **Estimate**: the trials the plan comes to, the formula, and what earlier trials say of it. The
  read gives, for each task under each configuration that ran in an earlier run of the suite, the
  mean time of a trial and the mean of the costs its trials reported. The page multiplies those by
  the trials and sums them: a cost is the sum over the pairs that reported one, written as a lower
  bound with how many pairs it leaves out; a time is given only when every pair ran before. Where
  there is nothing to go by it says **No estimate**. The runtime's price list says what a token
  costs, and nothing says how many a trial will use, so no figure is worked out from it.
- **Queue benchmark run** is off, and under the card is the command that queues the plan as it
  stands (`ofs bench <suite> --factory <id>`, with `--configuration` and `--task` for what narrows
  it, and `--trials` unless it is 3), to copy. The form lets a plan be smaller than a run may be; the
  command then refuses it with the reason. **Cancel** leads back to the suite.

The page queues nothing yet. The server can (`POST /api/act/bench/start`,
[`ui.md`](../ui.md#acting-from-the-page)), and the runner has the queue; the form that uses them is
not built.

Drawn switched off, with "Not built yet": **Run name** and **Factory commit** (`ofs bench` takes both, as `--name` and `--branch`), **Add
configuration** and the board's harness, model and worker of a configuration (a configuration is
declared in the suite's file), **Add a scorer**, and **Queue benchmark run**.

Where the page differs from its boards:

- A run's report has what a configuration overrides as one line of words. Its mark comes from the
  suite's file, and only while the file says the same as the report: a configuration that was
  changed since, that overrides nothing, or that names several agents has no mark.
- **Open trials**, **Open its trials** and **Label tasks** are not there: they would open nothing yet.
- The suite's place in the path has its folder until the answer has come, and its name from then on.
- A scorer that is not validated has no strip at the foot of the page; the line beside
  **Configurations** says that its grades are not shown.
- The list of runs has every run, with no pager, and a line under it that says what Succeeded,
  Failed and Cancelled mean.
- The description under a suite's name is 13.5 px, where the board has 14, and "View all" 12 px for 13.
- The colours of the heatmap's steps run the other way in the dark theme.
- In a report without a verdict a trial "timed out" when one of its checks ran into its time limit.

Both pages write a share as `81%`, money as `$2.40` (a lower bound as `≥ $41.20`), a time as
`Dec 18, 09:12` and a length of time as `2h 14m`, as their boards do
(`app/src/kit/board-words.ts`). The Tasks page and the Dashboard write them with the kit's own
(`kit/format.ts`) and were not changed.

The events of a benchmark run are in a store of their own, which the page's live stream does not
follow, so the page is read again when a task of the factory changes, and on return to the window.

`GET /api/measure` has, all optional: per scorer `weekly` (each week with `tasks`) and, with
`?factory=<id>`, `config`, with the relative name of the scorer's `file` and its `rubric`, the text
of that file; per verdict `title`; `tasksScored` by week; per run row `endedAt`, `costUsd`,
`suiteSlug`, and for a queued run `state` and `reason`; for the run that is opened `verdict`,
`commit`, `branch`, `startedBy` and `limitSeconds`; per trial `judgePassed` and `timedOut`; and with `?factory=<id>` `suites`, each with
its tasks and its configurations, whose `parts` give each override apart.

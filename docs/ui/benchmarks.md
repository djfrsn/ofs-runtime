# Benchmarks

A page of the control room ([`ui.md`](../ui.md#the-page)), in
[`app/src/pages/benchmarks/`](../../app/src/pages/benchmarks).
It is [experimental](../ui.md#experimental-features): out of sight until it is switched on in Factory settings, App.

The page of one factory at `/<factory>/benchmarks/<suite>` (without a suite, the first), built to
the boards `Benchmarks`, `BenchResult`, `BenchNew`, `BenchRunning` and `BenchCancelled`. The head has the suite, chosen from a menu over the
title, its description, **Edit suite** (off) and **Run**, which leads to
[the form that plans a run](#planning-a-run) (for a suite the factory's files do not declare it
shows the command, `ofs bench <suite>`). Three tabs, each with its count: **Runs** lists the runs of the suite:
name, status, start, tasks, configurations, time and cost; the row is the link. A run is listed
from the moment it is queued ([`measure.md`](../measure.md#a-queued-run)): **Queued**, **Running**,
**Cancelling** or **Cancelled**; **Succeeded** when its report is written; **Failed** when a
configuration measured nothing, or when the report cannot be read (one of an earlier version is then
listed with every suite, since it names none, and its tasks and configurations are a dash). The
address of [a run that goes on](#a-run-that-goes-on) says how far it is. **Tasks** has each task of the suite, the commit it starts from and how many checks
prove it; **Config** has each configuration with the harness, model and worker it overrides. Each
tab begins with a line that says where what it lists comes from.

`/<factory>/benchmarks/<suite>/<run>` is what a run found (`-` stands for a suite that is not
known), and the path in the top bar ends with the suite and the run. From top to bottom:

- The head: the way back to the suite, the run with the ways to the run of the suite before it and the
  one after, its status and its counts; **Open trials**, **Export CSV** and **Re-run**, which leads to
  the form (for a suite the factory's files do not declare it shows the command).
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
  first, what a trial cost and took, and how many of its trials ran out of time. **Open its trials**
  lists them. The line beside the title says what Overall is made of.
  There is a column **Quality** only when a validated scorer graded the trials.
- **Correctness and cost**: a point for each configuration, with a line for the likely range. At most
  six are drawn, and all are in a table that is not drawn. One whose cost is not known for all its
  trials is named under it.
- **By task**: a table of task by configuration with the trials passed ("3 of 3"). A task that failed
  in every configuration has a sign, and a line over the table asks to check it. With a validated
  scorer its grades stand beside it, with the judge's name and how close the judge is to each
  configuration: same model, same company or other company. A cell leads to the first of its trials
  that did not pass, or to its first trial; that page has the ways to the others. The grades of a judge that is not
  validated are not sent ([`measure.md`](../measure.md#hidden-until-validated)).

The page works out none of this: the numbers of the verdict and its sentences are the report's.

A report of a version before the verdict opens with the facts of the run, a dash where the
recommendation, the Overall score and the summary would be, **Task correctness vs average cost**,
the configurations (a row opens to its trials, how many timed out and what it overrides) and **By
scorer**, where a cell with `*` had a trial whose check ran into its time limit.

**Export CSV** hands out the trials of the run as a file made in the browser (`<run>.csv`), with a
column `timed_out` (a check of the trial ran into its time limit) and a column `out_of_time` (its
agent did); a cell of text that starts with `=`, `+`, `-` or `@` and is no number is written
with a `'` before it.

## Planning a run

`/<factory>/benchmarks/<suite>/new` is built to the board `BenchNew`. It reads the suite from the
page's own read, `GET /api/bench-estimate?factory=<id>&suite=<slug>` and
`GET /api/bench-source?factory=<id>`.

- **Run name**: without one the run has the name of the suite.
- **Factory commit**: the commit the factory is at, or the head of another branch. The read lists the
  newest 200 branches as they were last fetched; the runtime fetches the one that is chosen when the
  run is queued. When the present commit cannot be used (the folder has changes that are in no
  commit), the field says so. The tasks and configurations of the form are those of the present files, also
  when another branch is chosen; the field says that too.
- **Tasks**: each task of the suite with a box, who wrote its original change and the commits it
  starts from. The first eight are listed, and **Show N more** lists the rest. A task that did not pass
  every [check](../measure.md#checking-a-task) for the chosen configurations cannot be chosen, and says
  why. All others are taken at first; **Clear** or **Select all** takes none or all.
- **Configurations**: each configuration the suite declares, with what it overrides.
- **Scorers**: what decides a trial (its task's checks) and what reads it (the built-in judge).
- **Trials per task**: 3 to 20, a step at a time. Fewer than 3, a try-out, is for `ofs bench`.
- **Estimate**: the cost, what each configuration adds to it, the number of trials, and the time. The
  read gives, for each task under each configuration that ran in an earlier run of the suite, the
  mean time of a trial and the mean of the costs its trials reported. The page multiplies those by
  the trials and sums them. A cost is `≈` when every pair of a task and a configuration reported one,
  and otherwise a lower bound with how many pairs it leaves out. A time is given only when every pair
  ran before: the agents' time, divided by the trials this machine has places for, which holds when no
  real task takes one. Where there is nothing to go by it says **No estimate**. The runtime's price
  list says what a token costs, and nothing says how many a trial will use, so no figure is worked
  out from it.
- **Queue** or **Run now**, and **Queue benchmark run**, which sends the plan
  (`POST /api/act/bench/start`, [`ui.md`](../ui.md#acting-from-the-page)) and opens the page of the
  run. The runtime checks the plan then. What it refuses stands at the button with its reason and the
  command, and the form keeps what was filled in. **Cancel** leads back to the suite.

Only a person starts a run. For a delegate, and on a server that acts as nobody, the button is not
there: the page says why, over the command that queues the plan as it stands, to copy.

## A run that goes on

The same address, for a run that waits, goes on or is being cancelled. It is read from the run's log
(`GET /api/bench-run?run=<run-id>`) and read again when the server says `bench` on the event stream.

- What it waits for, in the runtime's words; that no runner is on; and the tasks that were left out.
- **Finished** (how many ended, and how), **Running now**, **Estimate** (the agent time that is left)
  and **Cost so far**, a lower bound, with how many attempts' cost was lost. Under them a bar: the
  trials that ended, and after them those that run.
- **Trials**: a cell for each trial of the tasks that started, with a mark and its time. The tasks none
  of whose trials started are one line, which lists them when it is pressed.
- **Run now** puts the run ahead of the tasks that wait. **Cancel run** asks first, and says that the
  running trials finish, how many others will not run, and that the results stay. Both are a person's
  only; for others the page says why they are not there.

A cancelled run is drawn from its log too: who cancelled it, how many trials did not run, the trials
that ended, and **Re-run**. It has no scores.

## The trials

`…/<run>/trials` lists every trial of a run that ended, and `…/<run>/<configuration>/trials` those of
one configuration. A trial is at `…/<run>/<configuration>/<task>/<trial>`; a `/` in the name of a
configuration is encoded twice in the address. The page of a trial reads the files
[a trial keeps](../measure.md#what-a-trial-keeps):

- **Result**: why it ended so, its time, its cost with that of the attempts that were cut before it (a
  lower bound when one of them reported none, or lost it), its models and when it started. A trial that never started says why, and has nothing
  below this.
- **Checks**: each with its result and time; it opens to the end of what it wrote. Under them, all that
  the setup and the checks wrote.
- **Change**: the files the agent changed. One opens to its lines, as on
  [the page of a task](task.md#the-lines-of-a-changed-file).
- **Conversation**: each turn with its stage, harness, model and time, the beginning of what it said, what it was
  sent, its reply and its tool calls.

A long text comes in pieces of 20,000 characters and the calls of a turn 200 at a time, each with a
way to the rest. Nothing here says how the judge graded a trial. The routes are `GET /api/bench-trial` with `run`,
`configuration`, `task` and `trial`, and under it `/text`, `/calls` and `/file-change`
(`src/ui/server/api/bench-trial.ts`).

Not on these pages: **Add configuration** and the board's harness, model and worker of a configuration
(a configuration is declared in the suite's file), **Add a scorer**, and **Label tasks**.

Where the page differs from its boards:

- A run's report has what a configuration overrides as one line of words. Its mark comes from the
  suite's file, and only while the file says the same as the report: a configuration that was
  changed since, that overrides nothing, or that names several agents has no mark.
- The page of a run that goes on has **Run now** beside **Cancel run**, which its board has not.
- On a narrow window, and with more than nine columns, the table of trials is a block for each task.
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

The events of a benchmark run are in a store of their own. The server looks at it each time it looks
for new events, and sends `bench` with the factory's id when a run or the check of a task went on; the
page then reads again what it shows.

`GET /api/measure` has, all optional: per scorer `weekly` (each week with `tasks`) and, with
`?factory=<id>`, `config`, with the relative name of the scorer's `file` and its `rubric`, the text
of that file; per verdict `title`; `tasksScored` by week; per run row `endedAt`, `costUsd`,
`suiteSlug`, and for a queued run `state` and `reason`; for the run that is opened `verdict`,
`commit`, `branch`, `startedBy` and `limitSeconds`; per trial `judgePassed` and `timedOut`; and with `?factory=<id>` `suites`, each with
its tasks and its configurations, whose `parts` give each override apart.

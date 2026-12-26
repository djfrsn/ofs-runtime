# The control room (`ofs ui`)

The control room is a page on this machine, over the event log of every factory registered in
`$OFS_HOME`. It shows what needs a person, how each factory is doing, and what happened in each
task, step by step. It acts too, as whoever started it: it answers a gate, starts a task, cancels
or retries one ([Acting from the page](#acting-from-the-page) has the whole list). With
`--read-only` it changes nothing and shows the command to run instead.

It reads one thing outside this machine: while the page of a task with a pull request is open, the
server asks the forge how that pull request and its checks stand
([The one read of the forge](#the-one-read-of-the-forge)).

## Start it

```sh
ofs ui                 # http://127.0.0.1:7419/, opened in your browser
ofs ui --read-only     # the same, changing nothing
ofs ui --no-open       # print the address only (or set OFS_NO_OPEN=1)
ofs ui --port 0        # any free port
ofs ui --theme my.css  # your own colours
```

The second line it prints says what the page does: `answers gates as sam`, `answers gates as
foreman-bot (delegate)`, `answers no gate, may start tasks` (started inside a coding agent's
session that names no delegate) or `read-only`.

It loads nothing from another site, and needs no network but for what it shows of a pull request
and for the branches New task lists: without one that card says so, the list has what this machine
last fetched, and the rest is whole. If port 7419 is taken, it stops and says
to choose another with `--port`. Ctrl-C stops it. `ofs start --serve` serves the same page with
the runner ([One command, and a hosted one](#one-command-and-a-hosted-one)).

`npm run build` builds the page, installing the dependencies of [`app/`](../app) first when they are
missing, so a git clone or `npm install github:…` builds it on `npm install`.

The page stays live: a new event in any factory shows within about a second, with no reload.

## The page

It has the frame, a sidebar and a top bar, and the pages of [`docs/ui/`](ui): the Dashboard over every
factory, and for each factory its Inbox, Tasks, Blueprint, Workers, Automations, Scorers,
Self-improvement, Benchmarks, Metrics, definition and settings. Each has a document:
[Dashboard](ui/dashboard.md), [Inbox](ui/inbox.md), [Tasks](ui/tasks.md), [All tasks](ui/all-tasks.md),
[New task](ui/new-task.md), [a task](ui/task.md), [Blueprint](ui/blueprint.md),
[Workers](ui/workers.md), [Automations](ui/automations.md), [Scorers](ui/scorers.md),
[Self-improvement](ui/improvement.md), [Benchmarks](ui/benchmarks.md), [Metrics](ui/metrics.md),
[the factory's definition](ui/definition.md) and [Factory settings](ui/settings.md). A toast names
the task of a gate that opens, or says how many opened together. [Factory settings](ui/settings.md) says what this machine is
set up as, changes a few settings of it, and holds the page's own: its look, and whether the
browser tells of a gate that opens. What the page can change is
in [Acting from the page](#acting-from-the-page). For everything else it shows the command.

**For what drives the page from outside** (a test, a script, a person's tooling): the root element
has the attribute `data-reading` while the page is asking its server for anything, and not when it
has every answer it asked for. Nothing is styled by it and nothing reads it in the page; wait for
it to be gone before reading or measuring what the page shows. A read that failed and is tried
again counts as under way until it is given up.

**In a wide window** a page that has a greatest width stands in the middle of the room beside the
sidebar: a task (1168 pixels while it runs or waits at a gate, else 1172), one of its stages (1172),
Factory settings (952) and New task (680). It stays in the middle when the sidebar folds. The line
under the tabs of the settings and the strip over a task still run from edge to edge. The other pages
have no greatest width and fill the room, as the blueprint and the board do, and the top bar stays at
the edges. A page in the middle stands where it would without a scrollbar, so it does not move when one
comes.

**The sidebar** has the Dashboard at its top, with a button that collapses it, then one group for
every registered factory, in the registry's order. The head of a group has the factory's icon with a
mark of its state, its name, and at its end what is wrong with it: "Can't run here", how many errors
its files have, or "Can't be shown" for one whose state cannot be read. Two counts say what its tasks
do: a blue dot with the number that run, then an amber square with the number that wait for a person.
A zero is not drawn. An open factory has them on its Tasks row, a closed one at the end of its name.
The first counts what the tab Running of the Tasks page lists, without the tasks that are **Paused**; one that waits to run
a step again is not among them. On the Tasks row it is a button that
opens a short list of those tasks, newest first, each with its title, its stage and the time since it
began to run, and the task you are looking at marked. The arrow keys move in the list, Escape closes it, and "All running" at its end
opens that tab. The list follows the tasks while it is open. Under the head is the branch its files
are read from ("Viewing main"; "Viewing its folder"
outside git) and its pages: New task, Tasks, Blueprint, Workers, Automations,
while [experimental features](#experimental-features) are on Scorers, Self-improvement with the number of proposals to answer (of the factory you are in) and Benchmarks,
Metrics, the views of plugins (each with a plug at its end), Factory definition and Factory settings. One group is open
at a time: the factory you are in. A click on another head opens that group and closes the open one,
and a click on the open head closes it. On the Dashboard, which is of no one factory, the group that
was open last stays open, which the browser keeps until its tab is closed; at first it is the
factory of the address. Under the factories, **Recents** lists up to four tasks with their factory
and age. No record says which tasks a person opened, so these are the tasks that changed last, in
any factory. The mark before each is its state: an amber square for one that waits for a person, a
blue dot for one that runs, a red cross for one that failed, a green dot for
one that completed or that a person finished by hand, and a grey dot for one that is queued, waits to run a step again, is cancelled or paused.
At the foot is the first letter and the name of who is here: the actor name the runtime
would record for this machine (`OFS_ACTOR`, else the machine config, else the operating system's
user). Collapsed, the sidebar is a rail with an icon for the Dashboard and one for each factory, with
the number of its tasks that wait for a person on it; what runs is not said there.

**The top bar** says the factory and the page, or the page alone on the Dashboard and on All tasks;
then, on the Dashboard and on every page of a factory, three numbers of the last 30 days; then whether a
runner is online, which opens what that means and the command that starts one, and which reads
"Handing over, 2 steps left" while another runner [takes over](execution.md#a-runner-that-takes-over);
then the runtime's version, `0.4.2+3` for a build that is three commits ahead of the release 0.4.2
([`releasing.md`](releasing.md#the-version-a-build-says)). While the page does not hear of changes it says so there ("Paused since 10:42 · retrying").
On the page of a task the way to it begins with the list ("Tasks / Add gift messages") and does not
name the factory, which the sidebar and the window's title say. A step that has no room is cut, and is
whole while it is pointed at or has the keyboard's focus.

**The three numbers** are the cost per merged PR, the merged pull requests (Shipped) and the median
time to completion: of all factories together on the Dashboard, and on every page of a factory of
that factory alone, the figures of its card on the Dashboard and of its Metrics page set to 30 days.
[The numbers of 30 days](ui/dashboard.md#the-numbers-of-30-days) says what each counts and the words
that stand where there is no number; a factory whose records cannot be read has "not available" three times. On
a factory's page they are one line at every width, and what gives way to them is the way to the page:

| The window | A factory's three numbers |
| --- | --- |
| 1220 pixels wide or more | The label over the number, its line and "30d". No line where nothing completed in the 30 days |
| Narrower | "Cost per PR", "Shipped" and "Median time" over the numbers, with no line and no "30d"; also under 1332 while the page is paused |
| Under 900 while the page is paused | None |
| Under 860 with the sidebar opened, and under 1100 while the page is paused too | None |
| A phone (under 640) | None |

Each has its place from the start, as wide as the longest it may say, so nothing moves when they come. They
are asked for when everything the page waits for has its first answer, by one request for all
factories (`GET /api/headlines`), so going to another factory asks nothing. An open page asks again when a task of any factory ends, when
its stream connects again or a factory becomes readable, and otherwise once a minute while the tab is
seen. Over a factory of 300 merged tasks with 20 turns each the server took 123 ms for the first
answer after it started, which reads the logs, and 1 to 6 ms for each of the next 29.

Until the record of a task has arrived, it goes there and in the window's title by what the lists that
were read call it: its name if one of them has it, else the first line of its request.
One that no list has goes by its id.

**The window's title** begins with how many gates wait, in every factory together: "(3) Tasks ·
storefront · ofs control room". It is the sum of what the heads of the groups say, `99+` over 99,
and nothing when no gate waits. The [first-run pages](first-run.md), outside the frame, say it too;
they follow no stream, so they ask for the overview again every 30 seconds. Failed tasks are not
counted there: they are in the Inbox of the Dashboard.

**What is of every factory at once** is the Dashboard, whose Inbox lists every open gate, failed task
and held task of the machine ([`ui/dashboard.md`](ui/dashboard.md)), and [All tasks](ui/all-tasks.md),
the list of tasks that the Dashboard leads to. An old address of the Inbox or of the tasks that names
no factory leads to them, unless it names tasks (`ids=`): then it leads to the factory of the first of
those that exists.

**Drawn and not built yet.** These are where the design has them, greyed, with the tooltip "Not
built yet", and lead nowhere: the search beside the Dashboard.

Besides `/api/overview` and the three numbers the frame reads three routes of its own, all only after the overview has
answered, so nothing new is asked before the frame is drawn: `GET /api/frame` (the version, the
actor name and the recent tasks; about a millisecond), `GET /api/frame/proposals?factory=<id>` (how
many proposals of the factory of the address await an answer: the number beside Self-improvement, asked only while
experimental features are on)
and `GET /api/frame/factories` (for each registered factory its branch, the number of errors in its
files and whether this machine can run it). The last loads every factory's files: with six
registered copies of this repository's own factory it took 108 ms the first time and 17 to 21 ms after. The page asks for it when it opens,
when its stream connects again or a factory becomes readable, and otherwise every five minutes.

**A page that opens asks for each thing once.** Its reads wait until the live stream has begun
(`hello`), and the server tells of every event from then on, so an event before an answer is in it
and one after it is told. When the stream fails, or has not begun within a second, the page reads
without it and reads everything again once the stream is there. It does the same whenever a lost
connection comes back.

**A tab that stays open while the server changes** keeps working. The code of a page is fetched when
the page is first opened in the tab, and a server that was restarted on a newer build no longer has
the file of the old one. When that code does not come, the tab asks the server for the page a new tab
would get (`GET /`). If it answers, the tab reloads itself at the address the person asked for, and
is then on the server's build. If it does not, the page says so and the tab asks again every three
seconds while it is seen, and at once when it is seen again or the network returns; when the
server answers, the tab reloads itself and the page is there.

For one page and one build the tab reloads itself once, unless the server was away in between: it
notes the build in the browser's storage of the tab, until the page has opened. If the page still
cannot be loaded, the screen says that in a sentence, with a button **Reload**. Where the browser
keeps nothing for a tab, only a server that was away brings a reload. What was typed in a field that
[keeps its draft](ui/new-task.md#a-field-that-keeps-its-draft) is there again after a reload. A
field without a draft loses its words when the person goes to another page, with a reload or without;
the reload itself takes none, because it is made only where the page that was left is gone and the
next one has not been drawn.

The Factory settings page reads `GET /api/doctor`: what this machine is set up as, from the machine
config, the names of the environment's variables and the files of the home. Its answer holds no
value of a variable, no credential and no folder of this machine. Its Landing tab reads
`GET /api/factory/<id>/landing`: how the factory's own file says its changes land; its Machine tab
reads `GET /api/factory/<id>/source`: the commit the factory is read at and its limits on a turn
([`ui/settings.md`](ui/settings.md#what-the-server-says)).

The same read gives the checks of [`ofs doctor`](cli.md#ofs-doctor---offline---json),
in the order the command prints them (`checks`): the `name` of each, its `state` (`ok`, `warn` or
`fail`), a `message` of one line, and the `fix` where the doctor says what to do.

- **`GET /api/doctor`** makes the checks that reach nothing outside this machine, as
  `ofs doctor --offline` does. It runs `git` on this machine, and on Windows tries the watch on
  agents ([harness.md](harness.md#when-the-runner-is-killed)). It starts no agent, no `gh` and no
  program that prints a token; the line of each check it left out says what was not done and
  "(no ?probe=1)", with the state `ok`, as the command has it.
- **`GET /api/doctor?probe=1`** makes those too: it opens a session with each agent that is used,
  with no prompt, asks `gh auth status`, looks at one pull request with `gh` (a factory that delivers), and asks
  each identity a factory names for its token.
  The line `default branch checks` asks the forge (`gh api graphql`), so its answer is given only
  with the probe; without one it is "not checked (no ?probe=1)".
  `probed` says which of the two an answer is. The page of another site cannot ask for a probe
  (403, by the browser's `Sec-Fetch-Site`). No page asks for one yet.
- **Checks are kept for 30 seconds** (`checkedAt` says when they were made), each of the two apart,
  and requests that come while they are made share them. An edit of the machine config ends them.
  What the machine is set up as is read on every request. With six registered copies of this
  repository's own factory an answer without a probe took 30 to 53 ms when the checks were made
  and 2 ms when they were kept.
- **Folders and credentials are taken out** of every line: the home is `$OFS_HOME`, any other
  absolute path is `<path>` with all that is under it, and a value that a variable's name or its
  own form says is a credential is `<credential>`. A path may hold spaces, so the words between
  one and a later slash of the same clause may go with it.
- **The answer is bounded**: at most 200 entries of each list and 400 characters of each text.
  Failed checks are kept before warnings, and warnings before the rest; `leftOut` counts what was
  left out.
- **It writes nothing of the home or a factory**, so a factory is checked from its files as they are
  here: a branch is not fetched, and one whose commit is not copied yet is a warning that says so.
  On Windows, trying the watch builds its program into `%LOCALAPPDATA%\ofs-runtime` when it is not
  there, also with `--read-only`.

**Mode and theme** are the reader's own and are chosen on the Factory settings page: light, dark
or the system's, and one of the built-in themes ([`ui/settings.md`](ui/settings.md#the-look-of-the-page)
names each and whose palette it is) or the colours of a file given with `--theme`. The browser
keeps both (`localStorage`), nothing of them is sent to the server, and a small script of the
page's own origin (`/first-paint.js`, no inline script: the policy is as it was) puts them on the
root before the first frame, so a page that is opened again never shows in other colours first.

### Experimental features

A feature is experimental here when it works and is not finished: Scorers, Self-improvement and
Benchmarks. The page keeps them out of sight until a person switches them on in
[Factory settings, App](ui/settings.md#the-experimental-features). While they are off, their pages have no item in
the sidebar, no count, and no card, tab or choice on another page; an address of one says "Experimental, switched off",
leads to the switch and reads nothing of the feature. What can run, cost money or wait for a person is shown either way: a
self-improvement loop is among the [automations](ui/automations.md) with its switch, a proposal that is a task waits among the tasks,
what a scorer cost is named where it is in a sum, and a task's timeline has every event. A proposal that an older version
made is a record and no task: with the features off, the terminal has it (`ofs improve list`). Every `ofs` command
works the same. `app/src/shell/experimental.ts` has the one list of these features and is what every page asks.

### Keyboard shortcuts

| Keys | Goes to |
| --- | --- |
| ⌘D | Dashboard |
| ⌘1 to ⌘9 | the Tasks page of the first to ninth factory, in the order the sidebar lists them |
| ⌘S | Factory settings of the factory that is open |
| ⌘B | Blueprint of the factory that is open |
| ⌘I | Inbox of the factory that is open |
| ⌘[ and ⌘] | back and forward a page |
| n | New task, for the factory that is open |
| / | the search field of the page, where it has one |
| ? | the list of these shortcuts |

Ctrl does the same as ⌘, on every system; the page writes ⌘ on a Mac and Ctrl elsewhere. The
tooltip of a link of the sidebar that has a shortcut says it, and so does its `aria-keyshortcuts`.

**The factory that is open** is the one whose page is shown. On a page of no factory (the Dashboard,
All tasks) it is the one shown last in this browser, which keeps it in its `localStorage`, and else
the first in the sidebar.

**While you type in a field** n, / and ? are written, and on a Mac Ctrl with a letter or a bracket
stays with the field, where it moves and deletes. ⌘ works there, and so does Ctrl on another system.
In a menu or a list of choices the single keys are the list's.

A letter counts by the character it gives and a digit by its key in the row over the letters, so
other keyboard layouts work; the digits of a number pad do not count. Nothing happens, and the
browser does what it does with the keys, when Shift or Alt is held too (but for ?), while a dialog or
a popover is open (a toast is neither), and for a number with no factory. The shortcuts that lead to
the Dashboard or to a page of a factory do nothing until the server has said which factories there are.

A key that is held down does its work once. When a shortcut took the press, its repeats do nothing
and are kept from the browser, so holding ⌘S does not open the browser's own window to save the page.

A page that takes a key for itself keeps it. The shortcuts cannot be changed or switched off, and
the [first-run pages](first-run.md), outside the frame, have none. One table in
`app/src/shell/shortcuts.ts` holds them.

### Adding a page

Each page that is built has a document of its own ([the list](#the-page)): the page whose folder is
`app/src/pages/<page id>/` is described in `docs/ui/<page id>.md`, and a test (`test/docs.test.ts`)
holds that every such folder has one.

A page adds no line to a list: the registry, the made-up server, the workbench and the browser tests
find what its folder and its files hold, so two branches that each build a page change no file in
common. A page branch changes these, and nothing else:

| Files | What |
| --- | --- |
| `app/src/pages/<page id>/` | The page: `page.ts` (its entry), its component, `reads.ts`, its made-up answers, `<page id>.bench.ts` (its states), its tests |
| `app/src/kit/<part>.tsx`, `.css`, `.bench.tsx`, `.test.tsx` | A part the kit lacks, as new files; the `.bench.tsx` exports its sections of the workbench |
| `app/src/styles/tokens/parts/<part>.css` | That part's own sizes, paddings and shadows. A page has no stylesheet, and so no tokens, of its own |
| `test/browser/next/sections-<page id>.ts`, `<page id>*.test.ts`, `<page id>-support.ts` | What the workbench must draw of it, and its tests in a browser |
| `docs/ui/<page id>.md`, `docs/decisions/<page id>.md` | What it shows, the parts it brought to the kit, and what was decided |
| `src/ui/server/api/<name>.ts`, `test/ui/<name>.test.ts` | A route of its own, where the server has none |

An icon, a colour, a step of a scale, a change to a part the kit has or to the frame, and a field
of an answer that other pages read are shared: each goes to main first, in a small change of its
own. [Adding a page](design/language.md#adding-a-page) of the design language says what each file
holds and why these stay shared.

Its addresses are `/<factory>/<page>`, where `<factory>` is the factory's id, and deeper:
`/<factory>/tasks/<task>` and `/<factory>/tasks/<task>/events/<event>`, and for a page that has
places of its own `/<factory>/<page>/<part>` (a proposal: `/<factory>/improvement/<proposal>`). An address
from before this page (`/#/task/<id>` and every other form) leads to the one that has it here. [The
frame](design/language.md#the-frame) says how it is laid out, and [Adding a
page](design/language.md#adding-a-page) how a page is added to it.

The page is [`app/`](../app), built into `dist/app/page`, and its server is `src/app/server/`. The
server mounts the API handlers of `src/ui/server/api/` and keeps every rule of the [security model](#security-model)
below; besides, it serves the page's fonts (`.woff2`) and answers any address of the page, however
deep, with the page. For those who build it there is the workbench (`/workbench`).
What the libraries needed to run under the policy, and what the server costs in memory, is in
[Results of the proof](design/proof-results.md). `npm run ui-memory` measures the memory again, in a
small home and in one with a log of 140,000 events, and fails above the limits of
[`guarantees.yaml`](../guarantees.yaml). The server reads the log 500 events at a time
(`Store.rawEvents`) and keeps only what it worked out of them.

## The numbers

All numbers come from pure functions over events in `src/numbers/` (tested on their own): no page
computes a number of its own.

| Number | Definition |
| --- | --- |
| Tasks by status | The status in the task's latest `step.committed` (or `queued` after `task.created`, `task.retried` and `task.reopened`, `cancelled` after `task.cancelled`). |
| Time in current state | Now minus the time of the event that set the current status. An event that repeats the same status does not reset it. |
| Finished (task list) | The time of the task's terminal event: the event that set `completed`, `failed` or `cancelled`. A task that has not finished has none, and sorting by it puts those last. |
| Duration (task page) | Wall time from `task.created` to the terminal event — to now while the task has not finished — waiting at a gate included. |
| Stage visits (task page) | One row per `stage.started`, closed by the `stage.ended` of the same stage: the worker, the adapter and model of its own turns (`turn.completed` with `kind: "stage"`), the reviewer a `review.assigned` names, each check of the visit with the result of its **last** run and whether an earlier run failed, and the cost of those turns. |
| Rework | How often the task was sent back: the `visit.counted` events that name a stage the task had been in before and had first entered earlier than the stage it left, or the stage it had just left. The stage it left is the one of the latest `visit.counted` or `stage.ended`, so leaving a stage that holds stages is judged from that stage. `edge.chosen` is not read: a delivery that meets a conflict sends the work back without one, and it counts. A retry, a rejected output, a failed check and another run of a waiting command write no `visit.counted` and are not counted by themselves. |
| What waits on a person | Open gates, failed tasks and held tasks, over every factory: the Dashboard's Inbox. The window's title counts the open gates alone, and the sidebar the tasks that wait at one or for a merge a person must make: a task that waits at two is one. |
| A task running with no runtime process | A task whose status is `running` while no `ofs start` is alive and no `ofs run` holds the task (its lease has ended): its state is **Paused** wherever it is shown. |
| Cost | The sum of `usage.costUsd` over the task's agent turns (`turn.completed`), judge turns included. A turn that reported no cost is **not reported**, never zero; a sum says how many turns did not report. A task with no turn shows "—". |
| Cost today / 7 days (per factory) | The same sum over the turns whose event time falls since local midnight (today), or since local midnight six days ago (7 days), up to now. |
| Turn in flight | The task's latest `turn.started`, unless a `turn.completed` for the same session key came after it. An older unanswered announcement is a turn that died, not one still running: a task's turns are asked one at a time. It counts for nothing (not a turn, not a cost): it only says what is running now, and only on a task whose status is `running`. |
| Run slots | Slots held in `runtime.db` by live processes, out of `limits.parallelRuns` of the machine config, or of the sum of the factories' [own numbers](queue.md#pauses-and-slots) when each has one and that is less. |
| Tasks at a stage (Blueprint) | Tasks whose status is `queued`, `running`, `waiting_gate` or `waiting_retry` (a command stage waiting to be run again, [`execution.md`](execution.md#running-a-command-again-later)) and whose latest `stage.started` names that stage. A task that has started no stage is at none. |
| Entries into a stage (Blueprint) | `stage.started` events for that stage, over every task of the factory. The ten most recent are kept with their task and visit number. |
| Scorer pass rate (Scorers) | Of a validated scorer alone: the `score.recorded` events its agreement record covers (its rubric, a model the record names) with `passed` true, over all of them. A scorer that is not validated has no pass rate in the answer, and one with no such verdict none either, never 0%. |
| Scorer cost (Scorers) | The cost of every turn of that scorer's judge, whatever came of it, together and on average over the calls that have a cost. A call without one is counted apart. |
| Scorer state (Scorers) | `scorerValidation` (`src/measure/agreement.ts`), as `ofs score` applies it: the counts of the agreement record against the thresholds in the scorer's file, not the record's own `validated` flag, and only while the rubric, the passing score, what judges read and the judge's model are those of the record ([measure.md](measure.md#when-a-scorer-is-validated)). Anything else is unvalidated, with the reason. So is every scorer of a factory whose files cannot be read, and one they do not have. |
| Judge verdicts and cost (Benchmarks) | Verdicts are how many of the run's trials the judge graded, not how; the cost is summed over the judge turns whose adapter reported one, which need not be the same trials. A verdict whose turn reported no cost is still a verdict, and a judge turn that gave no label still counts what it spent. |
| Cost against pass rate (Benchmarks) | One point per configuration of the shown run: the cost summed over the trials that reported one, against `pass / (pass + fail)`. A configuration that reported no cost, or that no code check decided, is listed under the chart instead of drawn at zero. |

### The numbers of a range

`GET /api/numbers` gives what finished in a range, what it cost and what needed a person, for one
factory or for all of them (`src/numbers/report.ts`). The Metrics page shows most of them
([`ui/metrics.md`](ui/metrics.md)).

- **Range**: today, 7 days, 30 days, 90 days, all.
  *A task counts in a range by the time of its last terminal event: the event that set its final status of completed, failed or cancelled.*
  A task that was retried or opened again counts once, by whatever finished it in the end; a task still
  running counts in no range. **All** has no start of its own.
- **Scope**: *One registered factory, or every registered factory together.*
  One whose state cannot be read has no numbers and says why, in the words of the read layer.
- **Split**: none, by worker, by model, by adapter. The whole range comes first, then one block per
  group.
  *The worker, model or adapter of the task’s last stage turn (a judge’s turn does not count); a task whose log records none is in the group “not recorded”.*

A number the log does not report is **not reported**, never zero. The definitions, as the code
sends them with the numbers:

| Number | Definition |
| --- | --- |
| A worker's own turns (`workerTurns`, with the split by worker) | What each worker did itself: the tasks in which a turn of the worker returned in the range, whether or not the task has finished, with the number of those turns and their time (durationMs, tool calls included). A task several workers took turns in counts for each of them. The turns of stages, edges and gates count; a judge’s turn is a scorer’s and does not. It is not the split by worker, which puts a whole task under the worker of its last stage turn. |
| …what they cost | What the worker’s own turns in the range reported (usage.costUsd), and that sum divided by the tasks it took them in. A turn whose adapter reported no cost is never counted as zero, so the cost is a lower bound where there is one; a cost the runtime estimated is kept beside the sum and never added to it. A turn that was recorded with the whole total of its session counts with its own share. |
| Completed | Tasks whose last terminal event in the range set the status completed. |
| Failed | Tasks whose last terminal event in the range set the status failed. |
| …resolved | Failed tasks in the range that are resolved and were not retried or opened again since: a person marked them as finished by hand (ofs resolve), or the runtime found their work in its target branch. They are counted as failed as well: the factory did not finish them. |
| Cancelled | Tasks whose last terminal event in the range set the status cancelled. |
| Cost, sum | The sum of usage.costUsd over every agent turn of the completed tasks in the range, judge turns included; a turn whose adapter reported no cost is never counted as zero, and a cost the runtime estimated is counted under “Estimated” instead, never here. It links to the completed tasks that reported a cost, or, when none did, to the completed tasks themselves. |
| Cost, median per task | The middle per-task cost of the completed tasks that reported one, the mean of the two middle ones when their number is even. |
| Estimated, beside the sum | The sum of usage.estimatedCostUsd over the agent turns whose adapter reported no cost and whose model has a price: what the runtime worked out from the turn's tokens, not a cost anybody reported. It is never part of the sum above, and a reported cost is never estimated over. |
| Tasks with no cost reported | Completed tasks in the range with neither a reported nor an estimated cost, a task whose agent turns have neither and a task with no agent turn alike. |
| Turns with no cost reported | Agent turns of the completed tasks in the range with neither a reported cost nor a price to estimate one from. A turn with an estimate is not one of these. |
| Gate answers | gate.answered events of the tasks in the range, without the answers an approval at an earlier gate gave (ofs answer --to), since nobody acted at those gates; the mean is that count divided by the tasks in the range. |
| …by a person | Gate answers recorded as typed by a person in an interactive terminal. |
| …not a person | Gate answers recorded as non-interactive, or from a script, test, CI or bot channel or operator: counted apart and never as a person’s. |
| Criteria given | Acceptance criteria given with the request (the criteria of task.created), summed over the tasks in the range; the mean is that sum divided by the tasks in the range, a task given none included. |
| Criteria in force | Acceptance criteria in force when the task finished: those of the last gate.answered that carries criteria, else those given with the request. |
| Answers that changed criteria | gate.answered events that carry criteria: answers at a gate that changed what the task is asked for. |
| …criteria added | Single criteria such answers added (criteriaOps with op add). An answer in a log written before criteriaOps existed counts every criterion it carries as added. |
| …criteria removed | Single criteria such answers removed (criteriaOps with op remove). An answer in a log written before criteriaOps existed counts every criterion in force before it as removed. |
| …criteria changed | Single criteria such answers gave a new text and left their id (criteriaOps with op change). |
| Decisions recorded | Decisions the request did not settle, as the task’s stages recorded them: the entries of outputs.decisions of every output.accepted marked decisions, summed over the tasks in the range; the mean is that sum divided by the tasks in the range, a task that recorded none included. |
| …named in an answer | Recorded decisions that a later gate.answered of the same task named by id (D1, D2, ...) in its text, each counted once however often it was named. |
| Kickbacks | edge.chosen events marked kickback: an edge that followed a gate answer and sent the work back to be done again, to a stage the task entered no later than the gate's own or after an answer its gate declares as a rework. An answer that takes the next step once more is not one. |
| Retries | task.retried events: a person made a failed or cancelled task runnable again. |
| Cancels | task.cancelled events: a person stopped a task. |
| No intervention but a required gate answer | Of every task that ended in the range (completed, failed or cancelled; a task that checks the merged change of another one, ofs qa check, is not among them), the share that completed without needing a person: no act that only exists when something went wrong (an answer to a gate opened at a limit, a retry, a finished task opened again, a resolution by a person, or work done on the task from outside the factory): a failed or cancelled task counts against it. |
| Time to completion, median | The middle time from task.created to the completing event, less any time between the end of a round and the task being opened again, over the completed tasks in the range. |
| Time to completion, 90th percentile | The time from task.created to the completing event at the 90th percentile by nearest rank: the value at position ceil(0.9 × n) of the sorted times. |
| Rework | Rework is how often a task was sent back: the times it entered a stage it had been in before and had first entered earlier than the stage it left, or entered the stage it had just left once more. From review back to implement and on to review again is one. A retry, a rejected output, a failed check and another run of a waiting command are not counted by themselves: only entering a stage is. |
| Stage visits above one | Visits of each stage above one, summed over the tasks in the range: a stage a task entered three times adds 2. |
| Rejected outputs | output.rejected events: a stage result the runtime sent back, because it did not match the output schema or because a check failed. |
| Failed checks | check.ran events with passed false, by check name. |
| Reviews at high risk | The reviews at high risk: how many ran on an escalation of the reviewer's role, and how many had none to run on, because no entry of the role named one that could be used. Each counts by the time of its verdict, as every review does, whether or not its task has finished. |
| What made tasks high risk | The factory's rules for high risk that matched the changes of those reviews, by their number in the factory's list when the review started, each with the conditions that were met. The count is of tasks, each once for a rule however often it was reviewed; a task that two rules matched counts for both. “No rule” is the tasks at high risk that no rule made so: the risk was declared, a stage set it, or it is the factory's default. |
| Permission denials | permission.decided events with the decision denied, by the class of the request: the first simple command of the line (wrappers and assignments skipped, a shell keyword as “shell <keyword>”), or, when the request named no command, the tool and whether its target was inside or outside the task’s workspace. No group holds a path of this machine; each row holds the reasons for the refusals and up to three of the requests as they were asked. |

`GET /api/numbers` also answers how often the factory needed a person (`hands`, `handKinds`,
`changesOfMind`, `mindKinds`, `notes` and `workBetweenInterrupts` of each group, and `days`). The
Metrics page's Reliability tab shows them, all but the notes ([`metrics.md`](ui/metrics.md)),
and calls them "Needed you" and "You steered"; their definitions come with the answer as the others do:

| Number | Definition |
| --- | --- |
| Needed you | Acts that only exist when something went wrong, on the tasks in the range: an answer to a gate the runtime opened at a limit (gate.opened with mode limit, such as visit-limit), a task.retried, a task.reopened, a task.resolved by anyone but the runtime, and a task.intervened of the kinds take, push, merge, rerun, config and worktree. A push, a merge or an edit of the worktree that was told counts once with the push or merge the runtime noticed. The mean is that count divided by the tasks in the range. |
| What it needed you for | The times it needed a person in the range by what each was, most first: limit (an answer at a limit), retried (task.retried), reopened (task.reopened), resolved (task.resolved), and the kinds of task.intervened (take, push, merge, rerun, config, worktree). They add up to that number. A kind there was none of is left out. |
| You steered | Acts a person can do at any time for any reason, which the record cannot tell from a correction, on the tasks in the range: a message to a worker (message.sent), an answer at a gate the blueprint declares that sent the work back (edge.chosen marked kickback after such a gate), and a task.cancelled by anyone but the runtime. They are never counted as times it needed a person and never lower the share done autonomously. The mean is that count divided by the tasks in the range. |
| How you steered | The times a person steered in the range by what each was, most first: rework (sent back at a gate), cancelled (task.cancelled) and message (message.sent). They add up to that number. A kind there was none of is left out. |
| Notes | task.intervened events of the kind note, on the tasks in the range: something written down about a task. A note is not a time it needed a person. The mean is that count divided by the tasks in the range. |
| Mean work between interrupts | Mean work between interrupts (after SEMI E10): the tasks that ended in the range, divided by the interrupts among them. An interrupt is a failed task or a completed task that needed a person at least once. There is no value when there was no interrupt. |
| …interrupts that failed | Interrupts that were failures: tasks whose last terminal event in the range set the status failed, whether or not a person had stepped in. |
| …interrupts that were assists | Interrupts that were assists: completed tasks in the range that needed a person, each counted once however often it did. |
| By day | One point for each UTC day the range touches, over the tasks in the range that ended on that day: how many ended, completed, failed and were cancelled, how many needed a person, how often they did, how often a person steered them, the share done autonomously and the mean work between interrupts, each as defined for the range, and the share done autonomously over the seven days that end with that day, which reads the days before the range as well. An act counts on the day its task ended, not the day it was made. The first and the last day hold only what is inside the range; all time starts on the day the first task ended. A day on which no task ended has no share and no mean. |

The **permission denials** are grouped by the *class* of the request, by the very function the
improvement report groups by (`src/model/commands.ts`, which both `src/improve` and `src/numbers`
import — one implementation, decision 190; the rule itself is decisions 166 and 168). So fifteen
different `rm …` lines are one row, `rm`, not fifteen. No row holds more than one line of text and
none holds a path of this machine. A row opens on the reasons of its refusals, each with how many it
refused, and then on up to three of the requests as they were asked, each cut at 300 characters. A
refusal from before the reason was recorded is counted in the row and in no reason.

A tool call is *inside* or *outside* **the task's own workspace folder**, which the report is told,
as the improvement report is: `$OFS_HOME/factories/<id>/workspaces/<task>`, and the same folder
with its links resolved (`workspaceSpellings` in `src/exec/home.ts`), because an agent writes the
path either way. Neither view reads the shape of the path instead: a path that merely looks like a
workspace, in another home, is outside this task's (decision 190).

Every number but the permission denials and a worker's own turns follows the split; the denials are
always of the whole range. A worker's own turns (`src/numbers/worker-turns.ts`) are a list beside the
groups, `workerTurns`, in the answer to `split=worker` alone. With
`worker=` or `automation=` in the request too, they are the turns of the tasks that are kept, whoever took them:
`worker=` keeps the tasks whose last stage turn that worker ran, and its turns in other tasks are left out.
The [Workers](ui/workers.md) page shows them.

### The complaints of a factory

`GET /api/complaints?factory=<id>` gives what the factory's agents said slowed them down, as groups:
the object `ofs complaints --json` prints ([`complaints.md`](complaints.md#the-list)), with the `kind`, `title`,
`weight`, `reason` and `tasks` of each, and in `sorting` when they were sorted, what waits and what it cost. A factory that
is not registered is a 404. No page shows it yet.

### The plan kept as files

The tab Plans reads [the queue](queue.md#reading-it) once that holds a task or a lane, and then none of
the files below. Until then a person can keep a plan as files: `plans/*.yaml` on a branch
`plans` of the repository the factory's folder is in. `GET /api/factory/<id>/plans` gives them with
how far each task is (types in `src/ui/server/plans/types.ts`). The tab **Plans** of the
[Tasks page](ui/tasks.md#the-plans) and a row on the [Dashboard](ui/dashboard.md) show it. The route reads the
checkout's copy of the remote's branch, `refs/remotes/origin/plans`, as last fetched: it fetches
nothing and checks nothing out. Without that branch, and with nothing in the queue, `plans` is `null` in the answer. There is no setting.

```yaml
plan: search
goal: Search that finds things
paused: Until the new year        # optional
groups:
- group: index
  title: The index
  tasks:
  - key: X-index                  # the ticket of the task that does it
    title: Build the index
  - key: X-swap
    title: Swap it when it is whole
    note: At night
    after: [X-index]              # keys, of any plan
  - key: old-work
    title: Work from before tasks had keys
    landed: [12, 14]              # pull requests
  - key: words
    title: Choose the words
    by: person                    # `done: true` ends it
releases:
- needs: [index]                  # groups, or keys of tasks
  when: tested
  raises: middle                  # first (major), middle (minor) or last (patch)
  released: 0.3.0                 # optional: the version it became
```

A version of two parts needs quotes (`released: "1.0"`): without them YAML reads a number, and the file
is unread with that reason. `dropped: true` marks a task that was decided against. Other fields are ignored. The plans come in the
order of their files' names. A file that is no such plan, or is over 256 KiB, is in `unread` with the
reason, and the others are given. All text of a file is data, to be drawn as text.

**The order of work** is a file of its own, `next.yaml`, beside the folder `plans/`. It is optional:

```yaml
lanes:
- lane: Search
  tasks:
  - X-index
  - key: X-swap
    on: Windows PC                # a machine whose tasks this control room cannot see
```

`queue` of the answer has the lanes in that order, without the tasks that are done or dropped, and
`runnerStopped` while no `ofs start` is there. A file that is no such order, or that names a key no
plan has or one key twice, gives `queueUnread` instead, with the reason and, where they are known, the
line and the key. Without the file, or without a lane in it, the answer has neither.

The state of a task is worked out for each answer and stored nowhere. The first of these that holds:

| State | When |
| --- | --- |
| `done` | A commit of the default branch has the line `Ticket: <key>`, or every pull request in `landed` is on it (a commit's subject ends with `(#12)` or begins with `Merge pull request #12`), or the file says `done` |
| `dropped` | The file says so. It is in no count, and nothing waits for it |
| `paused` | A task of this factory with that ticket has not ended, and no runner is there to go on with it, also when it waits for a person. It is the rule of [the card of a row](ui/tasks.md#the-card-of-a-row) that says "Runner offline" |
| `person` | Such a task is at a gate, is held, or waits for a person to merge its pull request |
| `running` | Any other such task |
| `away` | The order names a machine for it (`on`) |
| `waiting` | A task in `after` is not done; `waitsFor` names those that are not |
| `person` | The plan says `by: person` |
| `not-started` | Otherwise |

A task that needs a person has in `holdsUp` how many tasks of all plans wait directly for it: those that
name it in `after` and have neither ended nor begun here.

The line is `Ticket:` whatever tracker the factory names. A task that is done or has not ended names the
task of this factory (`task`) and its pull requests (`pulls`), where there are any. The default branch
is what `origin/HEAD` names in the checkout, else `origin/main` or `origin/master`. A release is `met`
when every group and task it needs is done. This repository's releases read the entries too,
always from the files and never from the queue ([`releasing.md`](releasing.md#the-plan-files)).

The files and the commits are read once for each commit the branches name and kept in the server's
memory; where git could not give one of the files, the files are read again for the next answer. With 300 tasks and 3,000 commits the first answer took 456 ms and the next ones 6 ms (one
run on 2026-12-25, on a busy Mac). While a page is connected the server looks at each check of the
logs whether a branch moved, or every two seconds where only git can read the checkout's branches, and
announces it on the event stream as `plans`, with the factory's id. A change of the queue is announced in the same way. A change of a task is announced by its events.
A runner that stops is announced by nothing, so the page asks again every 30 seconds.

**To remove it:** the queue reads the branches with `read.ts`, `landed.ts`, `at-commit.ts`, `order.ts` and `route.ts` of
`src/ui/server/plans/`, `test/ui/queue.test.ts`, `test/cli/queue.test.ts` and `test/app/queue-helpers.ts` use
`plans-home.ts`, and `factory/release/plans.mjs`, for the releases of this repository, uses `read.ts`, `landed.ts` and
`view.ts` as built. The tab [Drafts](ui/tasks.md#the-drafts) is in `app/src/plans/` too: move what they need first. Then delete `src/ui/server/plans/`, `test/ui/plans.test.ts`, `test/ui/plans-queue.test.ts`,
`test/ui/plans-home.ts`, `app/src/plans/`, `app/src/styles/tokens/parts/plans.css`, `test/browser/next/plans.test.ts` and this
section, `docs/decisions/plan-data.md` too, and take out what names them: the sentence on the plan among the rules of
what the control room reads, further down here, and the link in [`queue.md`](queue.md#reading-it); the route in `routes.ts`, the watch in `live.ts` and the
sentence on `plans` in its head, the kind
`plans` in `app/src/data/live.ts`, its test and `stale.ts`, `PlanTabs` in the Tasks page, `PlanWay` in
the Dashboard, the states of both in their `.bench.ts` files, tests and `test/browser/next/`, the folder in
`app/src/kit/values.test.ts`, and what the documents of the two pages say of it.

### The polls of a trigger

The Automations page reads them, by the two routes [its document](ui/automations.md) describes. Both
read the poll log from the store opened read-only and never run a poll.

A poll that started no task writes no event. So while a page is connected, the server reads the
number of the newest poll in each factory's poll log each time it looks for new events (every half
second, one index lookup), and announces a new one on the event stream as `polls`, with the
factory's id. The page then asks again for what it shows of that factory's automations.

### Documents of a task

The Documents tab of a task's page ([`ui/task.md`](ui/task.md#the-documents)) lists what the person
who started the task or one of its stages attached
([execution.md](execution.md#documents-of-a-task)): a spec, a design or a mock-up. The newest
version of each name is what the page shows; an earlier one is read with
`ofs document <task> <name> --version n`.

A document is a page written by a person or by an agent, so it is **never part of the control
room's own page**. It is served the way the evidence sheet is: from its own address under the task
(`/api/task/<id>/document/<name>`, `?version=n`) as its own document, under its own policy —
`sandbox` with no allowances, `default-src 'none'`, `style-src 'unsafe-inline'`, `img-src
data:` and `media-src data:` so a self-contained page still looks right and a video it holds itself
plays with the browser's controls, `script-src 'none'`, `connect-src 'none'`,
`form-action 'none'`, `frame-ancestors 'self'` — with `X-Content-Type-Options: nosniff` and
`Cache-Control: no-store`, and never with a cookie or any header that would let it act as the
page. **Markdown and plain text are served as text** (`text/plain`), never rendered as HTML by the
server; the page reads them as text and shows them preformatted. That policy, with no script, is
what the address answers with when it is opened by itself, called or saved (`?download=1`).

An HTML document can [fill the page area](ui/task.md#a-document-that-fills-the-page). It is the same
frame then, with the same guards, and is not loaded again.

In the page an HTML document is shown in an `iframe` whose `sandbox` attribute is `allow-scripts`
alone (no same origin, no form, no new window and no navigation of the page that holds it), and a
frame's request (`Sec-Fetch-Dest: iframe`) is answered under a second policy that lets the
document's own inline scripts run and nothing else: `sandbox allow-scripts`, `default-src 'none'`,
`script-src 'unsafe-inline'`, `style-src 'unsafe-inline'`, `img-src`, `media-src` and `font-src`
of `data:` and `blob:`, `connect-src 'none'`, `frame-src 'none'`, `worker-src 'none'`,
`object-src 'none'`, `base-uri 'none'`, `form-action 'none'`, `frame-ancestors 'self'`
(decisions 660 and 2).

An unknown name or version is a 404; a name with path characters — a slash written as
one or as `%2F` — or a malformed `%` is a 400 and reaches no file system (a `..` segment written as
one is resolved away by the address before any route sees it, so it is a 404, decision 271);
and a document of another task cannot be read through this task's address, because the name is
looked up in this task's own events and the text is read from that event's blob.

What this does not stop: a page can still send its own frame to another address, with a
`<meta http-equiv="refresh">` or a link the reader follows. Neither the policy nor the `sandbox`
attribute forbids a frame navigating itself, so a document written by an agent can make one
request to an address of its choosing when someone opens it, and that address then fills the
frame. It cannot read the control room's page or reach the page's own address with the reader's
authority. In the page, where its scripts run, a script can do the same without the reader, only
to an address of the control room itself (the page's `frame-src 'self'` refuses any other), and
it can open a peer connection (WebRTC), which no policy of a browser refuses today: decision
662 lists what the frame does not protect against.

## Security model

The control room is a window for the person at this computer. It reads, and it acts through one
folder of routes ([Acting from the page](#acting-from-the-page)) unless it was started with
`--read-only`. What it does:

- **Listens on loopback only**: `127.0.0.1`, and `[::1]` when the machine has it. `ofs ui`
  listens on no other address.
  The one way to another address is `ofs start --serve --host`, which does not start without
  access control ([One command, and a hosted one](#one-command-and-a-hosted-one)).
- **Refuses any other Host** with 403: only `127.0.0.1:<port>`, `localhost:<port>` and
  `[::1]:<port>` are served. This blocks DNS-rebinding pages from reading it.
- **Answers only GET**, but for the acting routes (`/api/act/`). Any
  other method gets 405 with `Allow: GET`. No other route changes state, and the server has no
  other code path that can: outside its acting folder its import graph reaches no human-only
  module (`runtime/human.ts`), and nowhere anything that runs a task (a test checks this).
- **Opens every store read-only** (SQLite's read-only flag): no folder, no migration, no write.
  The one exception is an act: the store it changes is opened for writing for the length of that
  act, and closed again. A
  store with a newer schema is named on the overview, not migrated. When no other process has a
  database open, SQLite itself creates its `-shm` and `-wal` files beside it on the first read; the
  database file and every other file stay byte-for-byte the same (a test checks this).
- **Reads a factory's own measurement records** for the Scorers and Benchmarks pages — the agreement record of each
  scorer and the `report.json` of each benchmark run, under that factory's folder in `$OFS_HOME`.
  They are opened for reading, parsed defensively and shown as text; a file it cannot read is
  reported with its run, never guessed at. Nothing outside the factory's folder is opened: a scorer
  slug or run id that could leave it is refused. The same reports give what earlier trials of a suite
  took (`GET /api/bench-estimate`), for the form that plans a run
  ([`ui/benchmarks.md`](ui/benchmarks.md#planning-a-run)). A queued run is read from the factory's
  benchmark store, read-only: `GET /api/bench-run?run=<run-id>` has its plan, how it stands, each
  trial with its state and time, the cost so far and an estimate of what is left
  ([`measure.md`](measure.md#a-queued-run)). How each task of a suite stands on its
  [checks](measure.md#checking-a-task) is read from it too. `GET /api/bench-trial` and the routes under
  it give one trial from [the files it keeps](measure.md#what-a-trial-keeps), by its cell; a request
  names a file or a turn only by what the trial kept, and the judge's grade is in no answer. The
  agent of a later trial could [read all of it here too](measure.md#what-the-agent-can-reach). In these
  texts, which an agent and its commands wrote, the state folder, the factory's folder, the mapped
  checkouts and the person's home are replaced by a name; the lines of a changed file are as the agent
  left them.
  `GET /api/bench-source?factory=<id>` lists the branches of the factory's repository, with git
  commands that only read and fetch nothing; a request from another site is refused.
  `GET /api/factory/<id>/branches` lists the branches every repository of the factory has, for
  [New task](ui/new-task.md#the-branch). It asks each remote (`git ls-remote`), as a start does, and
  fetches nothing; when a remote does not answer, it lists what the checkout last fetched and says so
  (`unasked`).
  `GET /api/factory/<id>/plans` reads [the plan kept as files](#the-plan-kept-as-files) and the
  messages of the default branch's commits in the same way, and `GET /api/factory/<id>/queue` reads
  [the queue](queue.md#reading-it) with those messages, as the routes under it do that say what a commit,
  a move and the end of a lane would do. Another serves a document of a queued task from the factory's store.
- **Reads a factory's files only to draw its blueprint and to check it**, with the loader and resolver a run uses, and
  **offline**: a git component source is read from its cache or reported, never fetched, and
  nothing is written. No absolute path of this machine is ever in a response, but for what an agent or a
  command wrote into a text a trial kept, of which only the folders named above are replaced.
- **Sends a factory's own files as text, by the names of a listing**
  ([the file route](ui/definition.md#the-file-route)). The listing is what the loader reads to
  build the factory, and the prompt files and review rules its blueprint names. A request names a file by its name
  in that listing and never composes a path: any other name, `..`, an absolute path and a symlink
  are the same 404. A file over 256 KiB or one that is not UTF-8 text is refused, and the page
  draws the text as text.
- **Reads the improve loop through its own read functions** (`improveReport`, `listChanges`, `listProposals` in
  `src/improve/read.ts`): the event log, the plugins' signals, the factory's `x-ofs.improve` (parsed,
  not resolved) and the proposal records under `$OFS_HOME`. It reaches no module that starts a proposal or
  writes a record (the import test checks this). The git commands it runs are read-only: the
  `git merge-base` that says whether a proposal's commit is in the repository's current branch,
  and, for the page of one proposal (`GET /api/improve/proposal/<id>/detail`), the `git diff` of
  its base and its commit, run plain (no external diff program, no text conversion, no colour)
  and cut at 2,000 lines. For [the lines a task changed in a file](ui/task.md#the-lines-of-a-changed-file)
  it runs `git diff-tree` between two commits of the task's log, as plainly, with fetching switched
  off and a limit in time and size. The older answer about a proposal still runs none and shows the command. A proposal record holds paths of this
  machine (the repository, the worktree, the patch file, the commands of its benchmark); the
  answers hold none of them: the repository and the patch file go by their names, the commands
  name the proposal alone (`ofs improve diff`, `ofs improve compare`), and the folder of the
  record is named from the runtime's home. The answer about one task
  (`GET /api/task/<id>`) names the task's workspace and worktrees from the runtime's home:
  `workspace` is `folder` (`factories/<factory>/workspaces/<task>`) and `present`, whether it
  exists, and each of its repositories has a `folder`. `test/ui/no-paths.test.ts` holds the server
  to that over a fixture home. Text a task's log holds, such as its request or the reason it failed, is sent as
  it was written.
- **Asks the forge one thing without a press of a button**, signed in as this machine's `gh` is
  ([The one read of the forge](#the-one-read-of-the-forge)).
- **Opens a file of a task in VS Code when a person clicks its name**
  ([A file in the editor](ui/task.md#a-file-in-the-editor)), also with `--read-only`: it changes
  nothing of the runtime. The server hands the file to the system's opener itself, so no answer
  says where the file is. A request gives a name the task's own records hold, never a path; a name
  that leads outside the task's workspace, links followed, is refused, and so is a page of another
  site and every request to a server that is not reached at a loopback address.
- **No CORS header**, and these on every response: `Content-Security-Policy: default-src 'self';
  script-src 'self'; style-src 'self'; ... frame-src 'self'; frame-ancestors 'none'` (no inline
  script or style; the only thing it may frame is a document of its own), `X-Content-Type-Options:
  nosniff`, `Referrer-Policy: no-referrer`, `Cross-Origin-Resource-Policy: same-origin`,
  `Cache-Control: no-store`.
- **Treats all log text as untrusted.** The page writes it as text (React's text nodes); nothing
  writes markup from a string (`app/quality/source-rules.ts` checks the source for every HTML sink). Raw
  output, a command's output and an unknown payload are plain text, a URL in them included. What an
  agent wrote for a reader is drawn as Markdown by one component, which says what of it may be a link
  ([Text an agent wrote](#text-an-agent-wrote)). Blobs are served by SHA-256 only (64 lowercase hex
  characters, inside the factory's blob folder) as `text/plain`, in pages.
- **Keeps the evidence sheet apart.** The sheet is HTML the runtime generates (`src/proof/sheet.ts`,
  docs/proof.md), never built from log text by the page. It is served from `/api/task/<id>/sheet`
  as its own document, under its own policy — `default-src 'none'; style-src 'unsafe-inline';
  img-src data:; media-src data:; script-src 'none'; frame-ancestors 'self'` — and the page links to
  it, so it opens as a document of its own that runs no script. The route answers only for a task with an approved proof
  plan; anything else is a 404. The page of a task's reviews (`/api/task/<id>/review`,
  `src/deliver/review-html.ts`) is served the same way, under the same policy, for a task with a
  review round. The page of a task also shows each of the two in the place of its timeline, in a
  frame whose `sandbox` attribute is empty.
- **Keeps a task's documents apart in the same way.** A document is a page written by a person or
  by an agent ([execution.md](execution.md#documents-of-a-task)), never built from log text by the
  page. It is served from `/api/task/<id>/document/<name>` (`?version=n`) as its own document
  under its own policy — `sandbox` with no allowances, `default-src 'none'; style-src
  'unsafe-inline'; img-src data:; media-src data:; script-src 'none'; connect-src 'none'; object-src 'none';
  base-uri 'none'; form-action 'none'; frame-ancestors 'self'` — and the page frames it with a
  `sandbox` attribute of `allow-scripts` alone, where a second policy lets its own inline scripts
  run and nothing else (above). Markdown and plain text are served as `text/plain` and are never
  rendered as HTML by the server. The name never reaches the file system: it is looked up in this
  task's own `document.attached` events and the text is read from that event's blob, so a name
  with path characters — a slash written as one or as `%2F` — or a malformed `%` is a 400, an
  unknown name or version a 404, and a document of another task is not reachable through this
  task's address. A `..` segment written as one is resolved away by the address itself before any
  route sees it, so it names no document and is a 404 (decision 271); either way nothing of
  the name reaches a file system.
- **Sends a worker's own picture as an image.** `/api/factory/<id>/worker-icon?worker=<worker id>` sends
  the SVG or PNG a worker's file names as its icon ([architecture.md](architecture.md#worker-icons)). The
  request names the worker and no path; the file is in that worker's own folder, below no symlink and at
  most 256 KB, else the answer is a 404. The page draws it with `<img>`, where no script of an SVG runs,
  and the answer has a policy of its own (`sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src
  data:; script-src 'none'; frame-ancestors 'none'`), so none runs when the address is opened by itself.
- **Serves only the page's own files** by name: `index.html` at `/`, and files whose path is
  lower-case letters, digits and dashes with one `.js`, `.css` or `.svg` extension, and `.woff2` for the fonts (the page's
  build names its files to fit, and fails if it did not). Anything else is a 404, and a path that
  leaves the page's folder is refused.
- **Reads one more file, named on the command line only**: the theme of `--theme`, served at the
  fixed path `/theme.css` as `text/css` with `nosniff` and `no-store`, under the same policy as the
  page. No request can name a file: a query or a path under `/theme.css` reads nothing else. A
  file over 256 KiB or that is not a regular file is refused, and the reason given names no path.
- **A read writes nothing to disk**, but for one program on Windows: `GET /api/doctor` builds the
  agents' watch when it is not there ([harness.md](harness.md#when-the-runner-is-killed)). What an act
  writes is what its command writes ([Acting from the page](#acting-from-the-page)). With
  `--read-only` the server writes nothing but that program.

What it does **not** protect against:

- **Another user or process on this computer.** Any local process can connect to a loopback port;
  there is no login. On a shared machine, anyone with a shell can read what the page shows (they
  can usually read `$OFS_HOME` directly too, unless its permissions say otherwise), and, while the
  page may act, can act as whoever started it: the token of the acting routes is given to any
  local process that asks. Start it with `--read-only` there.
- **Malware on this computer**, or a **malicious browser extension**: these can read any page you
  open, this one included.
- **Secrets in the log.** The page shows what the log holds. If an agent printed a secret, it is
  on the page.

### Text an agent wrote

Text that an agent, or a factory's file, wrote for a person to read is drawn as Markdown by one
component, `app/src/markdown.tsx`: what a stage gave a gate, a review's findings and evidence, a
prompt and a reply, a worker's instructions, a pull request's description. A task's request and its
criteria, a message to a worker and the note of a gate's answer are drawn by it too. The policy
stops a script; what is left is a link or an image that sends a person, or a request, somewhere. So:

- **No raw HTML and no image.** Rendering fetches nothing.
- **Links are followed.** Only an `http:` or `https:` address becomes a link; anything else stays
  text. It opens in a new tab with `rel="noopener noreferrer"`. The words of a link are the
  agent's and the address may not match them, so the address is the link's `title`. In a pull
  request's description, which came from outside this machine, only `https:` is a link.
- **Raw output is not Markdown.** What a tool or a command printed, and a payload the page does not
  know, stay plain text. So does a task's document, a Markdown one too: it is shown as it was written.

### What came back in a turn

`GET /api/task/<id>/visit/<n>/conversation` answers what the agent's calls were given and what came
back, its thinking and its to-do list, turn by turn and in order, with `all` for `<n>`
(`src/ui/server/api/conversation.ts`). Every content is a reference with its size, kind and, where
there is one, the reason it is not kept; a turn of which nothing is kept says why: it did not
complete, recorded nothing, or its results were removed.
`GET /api/task/<id>/conversation/<event>/<content>?offset=&limit=` gives one content of the turn that
ended with that `turn.completed`: 64 KB at a time unless more is asked for, at most 1 MB, with
`X-Next-Offset`. It is data: always `text/plain`, except a PNG, JPEG, GIF or WebP picture, which is
sent whole as itself. One that is not kept is answered with the words that say so and
`X-Not-Kept`. The conversation on a stage's page shows them
([ui/task.md](ui/task.md#the-entries-of-a-conversation)).

### Where a task's time went

`GET /api/task/<id>/elapsed` answers where a task's time went (`src/ui/server/api/elapsed.ts`): its
stage visits in order (`stage`, `visit`, `ms`; the time before the first stage is a first entry with
neither name), the `attempts` of each, and the `stretches` of each attempt: `kind`, `group` (`work`,
`waiting` or `setup`), `start` and `ms`. The kinds are those of `ofs show <task> --times`
([cli.md](cli.md#where-a-tasks-time-went-ofs-show-task---times)), from the same report, so the two
agree; `agent` is what that table calls `not split`. The stretches leave nothing out and add up to
the attempt, the visit and the task. While the task has not ended `running` is true, the last
stretch has no `ms`, and the sums are counted to `now`. The page of the task shows it
([Elapsed time](ui/task.md#elapsed-time)) and asks again when the live stream names the task or its
running turn; a check that gets its place in the work pool writes no event, so that change is seen
at the next read.

### The one read of the forge

`GET /api/task/<id>/pull-requests` answers how the task's pull requests stand on their forge: title,
description, state, the commit, each check of it (check runs and outside statuses) with its
state, its times, its address and whether the target's rules require it, and what it changes
against its target: how many files, the lines put in and taken away, and at most 100 of the files
with their lines. It is the one read a page
makes of something outside this machine without being asked to.

- **When.** Only while the page of a task that has a pull request is open and its tab is seen: every
  12 seconds while a check is under way or still to come, so five times a minute, once a minute
  while the pull request is open and every check has ended, and not again once it is merged or
  closed and its checks have ended: what was read then is answered for as long as the server runs,
  unless the task pushes again. The server decides the wait (`againMs`); nothing is read for a page
  nobody looks at. A reading serves every tab for 9 seconds from when the forge gave it, however
  long that took, and "too many requests" for a minute. It is kept in the server's memory and
  written nowhere.
- **Nobody waits for it.** An answer is given at once. It has the number and the address of the pull
  request and whether the change landed, which the task's log knows, and the last reading, if there
  is one, with when it was read (`readAt`). Where that reading is too old, the forge is asked behind
  the answer, and the page asks the server again every quarter of a second (`againMs`) until it has
  the new one. Until then the page says how old an old reading is, and the time of a check
  that was running then stands still.
- **As whom.** One `gh api graphql` query for a pull request, as whoever `gh` is signed in as on the
  machine of the server, never as an identity a factory delivers with: the server mints no token and
  reads no key. `gh` starts without a shell, in the environment the runtime gives its commands (a
  `GH_TOKEN` reaches it only where `commands.env.pass` names it), and is ended after 15 seconds. The
  query changes nothing. The step a check is at or failed at is asked for only of checks that are
  under way or failed: at most 20 and 10 of each check suite, in the first 10 suites of the commit;
  a check beyond those shows the name of its workflow. In a hosted control room everyone who may open it sees what that sign-in
  may read of the task's pull requests.
- **Of what.** The request names a task. The address of the pull request comes from the task's own
  log and must be `https://<host>/<owner>/<name>/pull/<number>`, so a page cannot have another
  repository read. A page of another site is refused.
- **What is passed on.** Text, drawn as text, with the folders and credentials this machine knows of
  taken out; the description is Markdown without HTML; only `https:` addresses are links. Of a read
  that failed the answer gives one reason from a fixed list, never what `gh` printed.

A machine without `gh`, without a sign-in or without a network has the whole page; the card says
which of these it is, and keeps what it read last, marked with its age.

### Pull requests in a list

Where a list names the pull request of a task (Tasks and its board, All tasks, the Inbox, the
Dashboard, the most expensive tasks of Metrics) it is one mark with the number, and beside it the
checks as a ring and a count (`app/src/kit/pull-mark.tsx`).

- **The mark** says by its shape or the sign at its corner, and by its colour, that it is a draft,
  open, open with checks running, open with a failed check, ready to merge (every check that was read
  passed, and all were read), merged or closed. Pointed at, or with the focus of the keyboard, it
  shows a card: the state, the title, the branch and its target, the lines and files; Escape closes
  it. What is not known is left out. A press opens the pull request on its forge.
- **The checks** are as wide for two as for thirteen. The count is of those that passed, in the colour
  of the worst; a skipped check is in the list and not in the count. Pointed at, focused or pressed it lists every check
  with how it stands and how long it took.
- **Where it comes from.** `pull` of a row of `/api/tasks`, `/api/overview`, `/api/inbox` and
  `/api/spend`: the last pull request the task's log says it delivered, as the factory's index has
  folded it, and the last reading the task's own page had made, while this server keeps it. No list
  asks the forge and none makes a read of its own for it, so a pull request nobody has looked at since
  the server started has its number, the state its log knows and its branches alone.
- **How old it is.** The card of a draft or an open one says "As of 3h ago" when what is known is a
  minute old or more: one that was merged by hand on the forge stays open here until its task's page
  is opened, or the task's log says it landed or was found merged. A minute after they were read,
  checks that were under way are only counted, as not read; one that had ended still says how. The
  lines and files are left out once the task has delivered again.

### Acting from the page

The control room (`ofs ui`, `ofs start --serve`) answers a gate, starts a task, gives a person's commands for one task
(cancel, pause, stop, resume, retry, reopen, resolve and accept), records what was found in a task's merged change, dismisses an older proposal of the improve loop, labels a sample of a
scorer, publishes the draft of a scorer, asks for an automation to run now, switches one on or off, makes a new self-improvement loop, registers a factory or a checkout, and starts and stops
the runner of the machine. Those are the
things it changes, with three settings of the machine (how many tasks run at once, where a factory
is read from and which plugins are enabled for it), and what follows holds them. `--read-only` turns all of them off.

**Who the page acts as** is whoever started its server, with exactly the rights the command line
would give that process, and nothing the reader of the page types changes it:

| The server was started | The page acts as | An answer is recorded |
| --- | --- | --- |
| by a person: no marker of an agent's session in its environment, the check `ofs answer` makes | that person, under the name their events carry (`OFS_ACTOR`, else the name `ofs` works out) | as `ofs answer` records one, with `channel: "control-room"`, `interactive: false` and the actor `{ kind: "person", via: "control-room" }` |
| inside a coding agent's session, with `OFS_ACTOR` naming a delegate | that delegate, and only at the gates where `delegates` in `$OFS_HOME/config.yaml` lets it answer: the check of `ofs answer --as`, made by the same function. With a task it may do what that config gives it (below) | as `ofs answer --as` records one, with the rule that allowed it, `channel: "control-room"` and the actor `{ kind: "delegate", via: "control-room" }` |
| inside a coding agent's session with no `OFS_ACTOR`, or as a worker of a task | nobody | never: the route answers 403 with the sentence a person-only command gives, and the command a person would run |
| with `--read-only` | nobody | never: every acting route answers 403, and the server's process does not load the acting code at all |
| on a network, behind an access token | nobody, for now | never: a token names no person. Acting from a hosted control room waits for sign-in |

Inside an agent's session `OFS_ACTOR` therefore names the delegate, where in a person's terminal
it names the person. A name that the config does not declare as a delegate may answer nothing, so
an agent that sets the person's name gains nothing by it.

**Starting a task is not a person's command alone**, on the page as on the command line: `ofs run`
lets an agent start one, and records it as an agent. So a control room that was started inside a
coding agent's session, or as a worker of a task, may start a task though it answers no gate, and
the task's `task.created` carries `{ kind: "agent", name: "agent", via: "control-room" }`; one a
person started records that person. Where the runtime started the server for a task, the actor also
has `ofTask` ([events.md](events.md#who-caused-an-event)). `--read-only` and an access token refuse it as they refuse an
answer.

**Setting a machine up is a person's alone.** `POST /api/act/register` registers a factory from a
folder and `POST /api/act/checkout` maps a repository to its clone, as `ofs register` and `ofs
checkout` do; both write `$OFS_HOME/config.yaml` and nothing else. A delegate, an agent's session
and a worker get 403 with the command, which is stricter than the command line
([First run](first-run.md)). A folder is typed, and no answer names one but in the typed words.

**Changing a setting of the machine is a person's alone too**: how many tasks run at once, where a
factory is read from, and enabling or disabling a plugin for it
([Factory settings](ui/settings.md#what-is-changed-here)). Each change from the page is recorded in
`$OFS_HOME/setting-changes.jsonl`, and the rest of `config.yaml` stays as it is written. The slots of
a factory are a person's to set too, but they are in its queue, with their history. The Dashboard's **Change** beside Parallel tasks still shows how to open the file.

**The session.** `GET /api/session` says which of these the page is (`acts`: `person` or
`delegate` with the name, or `none` with the reason), whether it may start a task (`start`: `may`,
and the reason when not) and, for a server that may do either, a `token`.
The token is 32 random bytes made when the server starts; it is kept in memory and is never
logged or written, and a server that is started again has another. `GET
/api/session/gate/<gate id>` says whether this session may answer one gate and with which of its
answers, or why not, in the words the command line uses. Where one of those answers may change the
task's criteria it also gives `criteria`: the list such an answer changes (criteria the factory
proposed that wait at this gate, else those in force) and the answers that may carry a change. That
is asked of the rule the answer itself is held to (`criteriaRefusalAt` in
`src/exec/rework-criteria.ts`), so the form and the route cannot disagree. `GET
/api/session/task/<task id>` says what this session may do with one task: for each act
(`cancel`, `pause`, `stop`, `resume`, `retry`, `reopen`, `resolve`, `confirm`, `refuse`, `accept`, `say`, `rename`) whether it may, with the reason
when not. A person may do all of them. A delegate may accept where `delegates.<name>.accept` in the
machine config names the task's factory (the check of `ofs accept --as`, made by the same function,
`acceptEntryOf`), and may cancel, pause, stop, resume, retry, reopen, resolve and write where a rule of
`delegates.<name>.commands` gives it that command there (the check of `ofs <command> --as`, made by
the same function, `delegateCommandRule`); `confirm` and `refuse` go with `resolve`. `rename` goes by none
of these: whoever may start a task from this control room may rename one. Whether
the task is in a state that takes the command is not said here: the runtime says it when the
command is given. All three only read.

**The acting route** is `POST /api/act/answer`. Its body is JSON, read by a schema the page
shares (`src/app/act.ts`): `gate`, and any of `choice`, `text`, `to` (how far the task runs, as
`ofs answer --to`), and the changes of the criteria
that `ofs answer` takes (`criteria` for a whole list, or `addCriteria`, `removeCriteria`,
`changeCriteria`). It is answered only when all of these hold, and each has its own refusal:

| The request | Else |
| --- | --- |
| is a `POST` | 405, `Allow: POST` |
| has an `Origin` that is the server's own (`http://` and the `Host` it was asked by) | 403 |
| carries the session's token in the header `x-ofs-act-token` (compared in constant time) | 403 |
| has `Content-Type: application/json` | 415 |
| has a body of at most 256 KiB (a start: 20 MiB) | 413 |
| has a body the schema reads | 400 |
| comes from a session that acts as somebody, who may give this answer at this gate | 403, with the reason and the command |
| names a gate that is open, of a task that still runs, with an answer the gate takes | 404, 409 or 422, with the runtime's sentence |

A refusal is `{ "error": …, "command": … }`: the reason, and where there is one the `ofs answer`
command that gives the same answer from a terminal. No answer carries a CORS header, no cookie is
set, `form-action 'none'` stays in the policy, and no answer names a path of this machine.

An answer that says what a task is called has `name`, `ticket` and `standIn`, each only when it is so: `standIn`
says that the name was derived from the request and no title has taken its place yet. Some name a task by
its id alone, as the judge's verdicts after a label walk do.

**Starting a task** is `POST /api/act/start`, behind the same checks. Its body is `factory` (the
id), `request`, and any of `ticket`, `name`, `criteria`, `documents` and `causedBy` (the landed task
that caused the problem, as `ofs run --caused-by` takes it; one that cannot be a cause is answered 422). `branch` is optional too: the branch the task starts from and lands on, as
`ofs run --branch` takes it; one that does not exist is answered 422 with the names that come close, `auto` has a model choose.
`landsIn` is the branch it lands on when that is another, as `ofs run --lands-in` takes it. The page
sends both from its [branch button](ui/new-task.md#the-branch). The criteria are text, in the format of
a criteria file ([`cli.md`](cli.md)), and never the path of one: the server opens no file a page
names. `documents` is a list of `name` and `content`, the whole text of each file a person chose,
under the rules of `--attach` ([`execution.md`](execution.md)); for them the body of this act alone
may have 20 MiB. The task is created through the function `ofs run --detach` calls, always detached: the
server queues it and runs no step of it, and the body has no field that could ask it to. The answer
is the task's id, its factory's id and `runnerAlive`, and `earlier`, one line, when a completed task of
the factory has the same ticket ([`cli.md`](cli.md)); the page does not show that line yet. What the runtime refuses (a key that is not
one, a factory that requires criteria and got none, a factory that cannot run) is answered 422 in
its sentence, an unknown factory 404, each with the `ofs run --detach` command for the same task.
`--stage`, `--risk`, `--effort` and `--onto` are not taken: a task that
needs one is started from a terminal.

**Running an automation now** is `POST /api/act/automation/run`, behind the same checks, for whoever
may start a task. Its body is `factory` (the id) and `automation` (its name). It keeps the request
through the function `ofs triggers run` calls ([`execution.md`](execution.md#running-an-automation-now));
the server polls nothing and starts no task. The answer is `does` (`poll` or `task`), `at` (when the
request that waits was made), `kept` (false when one waited already) and `runnerAlive`. An automation
the factory does not have, and one that is off in its file when no person asks, are answered 422, an
unknown factory 404, each with the command.

**Changing the queue** is `POST /api/act/queue/<act>`, behind the same checks, for whoever may start a
task. The acts are `move`, `drop`, `restore`, `undo`, `pause`, `resume`, `add-lane`, `rename-lane`,
`order-lanes`, `delete-lane`, `slots`, `lane-slots`, `rename-draft`, `discard-draft`, `commit`, `seen` and `looked-at`, each through the function its [`ofs queue`](cli.md#the-queue) command calls. Every body has `factory`
(the id) and `from`, the [version](queue.md#changes) the page read, with the keys, the draft, the lane, the place or
the number of the change it is about (`QueueAct`, `src/app/act-queue.ts`). **No act takes the text of a
task**: a body with a field more is answered 400, an act of another name 404. What was changed since the
page read it is not written over, but answered 409; what the queue refuses 422, an unknown factory 404, each
with the command. What an agent's session does here is news in a draft, and it cannot set the
factory's number of slots, both as from a terminal.

**Writing an automation's file is a person's alone**, behind the same checks; a delegate, an agent's session
and a worker get 403. The three acts go through `src/runtime/automation-file.ts`, write in the factory's folder and commit
nothing, and refuse a factory that is read from a branch (422). No body has a path or the text of a file.

- `POST /api/act/automation/switch` takes `factory` (the id), `automation` (its name) and `on` (how it shall
  be, so a request that is sent twice leaves it so). It changes `enabled` in the file and nothing else, by a
  new file renamed into its place, and answers `changed`, false when the file said so already. An automation the
  factory does not have is answered 404, a file that cannot be edited in place 422.
- `POST /api/act/automation/create` takes `factory` and `loop`, the fields of
  [the form](ui/improvement.md#a-new-loop). The server builds the file with the function the page previews with and
  validates a copy of the factory with it. It answers `written: true` with the automation's name and path, or
  `written: false` with `problems`, each a `message` and, where it is about one, the `field`. The new folder appears in
  one step with its file in it, and never in the place of another.
- `POST /api/act/complaints/switch` takes `factory` and `on`. It changes `x-ofs.complaints` in `factory.yaml`, or
  adds it ([complaints.md](complaints.md#turning-it-off)), in the way the first of these changes `enabled`, and
  answers `changed` too.

Each change is recorded in `$OFS_HOME/setting-changes.jsonl`, as a changed setting is.

**A person's commands for a task** are `POST /api/act/task/cancel`, `.../pause`, `.../stop`, `.../resume`, `.../retry`, `.../resolve`,
`.../confirm`, `.../refuse`, `.../accept`, `.../say` and `.../rename`, behind the same checks. The address names the command, and a body that names one is
refused. The body is `task` (its id or its ticket key) and what the command takes: `reason` for a
cancel, `note` for a retry, a pause, a stop and a resume, `cutCommand` for a stop that may cut a command which is not run again ([`ofs stop <task>`](cli.md#pausing-one-task)), `note` (required) and `commit` (4 to 40 hexadecimal digits) for a
resolve, `commit` (the whole id of the one the person was shown) for a confirm and a refuse, which
answer [a near match](cli.md#a-near-match), `text` (the exact words), `to` (a worker; without it the one `ofs say` would choose) and `way` (`into-turn`, which is
what a body without it means, or `after-turn`, as `ofs say --after-turn`) for a message, `name` for a rename (an empty one takes the name away). Each goes through the function its command calls (`cancelTask`, `pauseTask`, `resumeTask`, `retryTask`,
`resolveTask`, `answerNearMatch`, `acceptFactoryChange`, `sendMessage`, `renameTask`; for a delegate those of the
same commands with `--as`, in `src/runtime/delegate-commands.ts` and `delegate-accept.ts`), so the
log holds what `ofs cancel`, `ofs pause`, `ofs stop <task>`, `ofs resume`, `ofs retry`, `ofs resolve`, `ofs accept`, `ofs say` and `ofs rename` write, with `channel:
"control-room"` and the actor's `via: "control-room"`. The answer is the task's id, its factory's
id, its status and `runnerAlive`. A session that is nobody, and a delegate whose rules do not
give it the command or accepting for the factory, is answered 403; a task or a worker that is not there 404; a
task that is not in a state for the command (one that ended, one that is not paused, one whose command a stop would lose, one that did not fail, one with no
change to accept, one with no near match that waits or with another commit than the one named) and a message without words 409, in the runtime's sentence; factory files that do not validate, and a name that is not one, 422. Every
refusal carries the command for a terminal, and none names a folder of this machine.

The server continues no task after a retry or an accept: a runner does, and without one the task
waits for `ofs start`, which the page says. **One thing does run in the server's process.** A
cancel of a task that no live runner holds runs the factory's `x-ofs.finally` steps before the
route answers, exactly as `ofs cancel` does ([`cli.md`](cli.md)): they are commands the factory's
files declare, run with the environment the machine config lets commands have, and the request
takes as long as they do. A task a runner is working on is stopped by that runner, which runs the
steps itself. The page asks once before it cancels, pauses or stops, and before it marks a task resolved.

**The answer to a version** is `POST /api/act/version`, behind the same checks. Its body is `factory` (the id),
`version` (its name or its commit), `done` (the tasks the page showed that work) and `wrong` (`task` and `note`
of each that does not). It goes through the function `ofs done` calls, so all of it is recorded or nothing
([`execution.md`](execution.md#marking-a-version-done)). The answer is how many tasks are `done` and `reopened`,
both 0 when it was recorded before, and `runnerAlive`. A session that is nobody, and a delegate without the rules,
is answered 403; a factory or a task that is not there 404; an answer that disagrees with what was said meanwhile, and a version that was
not released or not fetched, 409. Every refusal carries the `ofs done` command.

**A check of a merged change** is `POST /api/act/task/qa`, behind the same checks. Its body
(`src/app/act-qa.ts`) is `task` (whatever [`ofs qa`](cli.md#ofs-qa-task-accepted--returned--not-checked---found-what---from-file---fix---json)
takes: an id, a ticket key, or the merged commit or pull request), the fields of the event a person
gives (`result`, `commit`, `note`, `run`, `replaces` and `findings`), and `fix`, which queues one task
for what was found. It goes through the function the command calls (`recordQa`), so the record is
the same but for `channel: "control-room"`, `interactive: false` and the actor's `via`. As on the
command line an agent may record one: a session that may start a task may, and a delegate the
config declares needs no rule for it. The answer is that of the commands above with `cycle`, and
`fix`, the id of the new task. A check that breaks a rule is answered 422, a task, commit or pull
request that is not there 404. The read of a task (`GET /api/task/<id>`) has the checks as `qa`
and the task's cause as `causedBy`. No page draws them yet, but for the row of the event in the
task's log.

**A factory file drafted on the page** has two acts, behind the same checks
as every other. Both take `factory` and `scorer`,
the fields of a new scorer; neither takes a path or the text of a file. The server builds
`scorers/<slug>/scorer.md` from the fields with the function the page previews with
(`scorerFile`, `src/app/act-draft.ts`). `POST /api/act/draft/check` validates a copy of the
factory's folder, made under `$OFS_HOME`, with the file added, removes the copy, and answers with the diagnostics, each
marked as the draft's or as one the factory had before, and whether a file is already at the path.
A person or a delegate may ask it. `POST /api/act/draft/publish` is a person's alone and goes
through `publishDraft` (`src/runtime/draft.ts`): a new branch `ofs/draft-scorer-<slug>` from the
repository's target branch, in a worktree of the runtime's own under `$OFS_HOME`; the factory
validated there with the file; one commit of the one file, without the repository's hooks; the
branch pushed with the function a delivery pushes with, never forced; and a pull request opened
with `gh`. It refuses a file that exists, a branch that exists and a factory that does not
validate. Without a remote the branch is left and the answer says so; a push or a `gh` that fails
is said in the answer beside what was done. It never merges, and the person's working copy, its
branch and its index are not touched. The answer names the branch, the commit, the target branch
and the pull request, and no folder of the machine. **The owner decides** whether this stays: it
is the one act that runs `git push` and `gh` in the server's process and writes refs into the
factory's repository (`docs/decisions/acting-elsewhere.md`, 12 and 17).
A person needs no command line to add a scorer this way: the draft touches no checkout, and it is
published as a pull request, never as a direct write. Once the merged file is where the factory is
read from, the scorer is there for tasks started from then on; tasks that started before it go on
with the files they started with ([`execution.md`](execution.md#the-factory-a-task-runs-under)).

**A label for a scorer's sample** is `POST /api/act/label`, behind the same checks: `factory`,
`scorer` (its slug), `key` (the sample, `<task>/<target>`) and `label` (one the scorer defines).
Only a person labels: a delegate and a session that is nobody are answered 403, since the labels
are what says whether a judge agrees with a person. It goes through `labelSample`
(`src/runtime/label.ts`), which writes the label with the person's name, `channel:
"control-room"` and the time into the scorer's `labels.json`, and, with the last label of the walk
(with each label, of a scorer that is validated), writes the agreement record through the function `ofs score agreement` calls
([`measure.md`](measure.md#labelling-one-sample-at-a-time)). The answer says how many are labelled
and how many are left. The answer to the last label, and it alone, has the judge's verdict of every labelled sample (its label, score and reason, and
whether the two agree) and the record. The read beside it,
`GET /api/label-walk?factory=<id>&scorer=<slug>[&key=<sample>]`, gives the scorer's labels, how far
the walk is, the samples that wait and one of them with what the judge was shown except the change and the code, and never the
verdict of any sample; the scorer's state and its record's counts only once the walk is over. A sample that is not there is 404, a label the
scorer does not define 422; the command of a refusal is `ofs score agreement`, which takes the
same labels from a file.

**Answering a proposal** that is a task is answering its gate, `POST /api/act/answer`, with `request` beside an
approval when the person changed it. It calls `giveAnswer`, which starts the task that makes the change in the
transaction of the answer, and the reply names that task (`started`). The gate is a person's alone, so a
delegate is refused.

**Dismissing a proposal of an older version** is `POST /api/act/improve/dismiss`, behind the same checks of the
request (method, `Origin`, token, JSON, size, schema: `src/app/act-improve.ts`). Its body is
`factory` (the registered factory's id; a name or a path is not read), `proposal` and, when the
person gave one, `reason`. Only a session that acts as a **person** may: `ofs improve dismiss`
has no delegate, so a delegate gets 403 here whatever the config lets it answer at gates, and so
does a session that acts as nobody. The server calls the function the command calls
(`dismissImprovement`), which makes the person-only check again, and the record says who:
`dismissed.by` is the person's name, where the command line writes `human`. A proposal that is
not open is a 409, one that is not there a 404, each with the command
(`ofs improve dismiss <id> [--reason …] --factory <id>`), which names no folder. Nothing else of
such a proposal is acted on: the runtime merges none, so approving stays the reader's own merge.

**A benchmark run** is started with `POST /api/act/bench/start`, put ahead of the tasks that wait with
`.../now` and cancelled with `.../cancel`, behind the same checks (`src/app/act-bench.ts`). The body
of a start is `factory` (the id) and `suite`, and what `ofs bench` takes: `name`, `configurations`,
`tasks`, `trials`, `branch`, `now`; the other two take `run`. They are a person's only: a delegate, an
agent's session and a session that is nobody get 403. The server writes the run down through the
functions the command calls, which make the person-only check again, and runs no trial of it: that is
`ofs start` ([`measure.md`](measure.md#a-queued-run)). The answer is the run's id, how it stands,
whether it goes first, and `runnerAlive`. A run that is too small, or a factory, suite or branch that
cannot be used, is a 422 with the reason; an unknown factory or run a 404; a run that is over a 409;
each with the command. The [Benchmarks](ui/benchmarks.md#planning-a-run) page sends them.

**A person's commands for the runner** are `POST /api/act/runner/start`, `.../drain` and
`.../stop`, behind the same checks, with an empty body (`{}`). They are a person's only: a delegate
and a session that is nobody are answered 403 with the command for a terminal (`ofs start`,
`ofs stop`, `ofs stop --now`), and the page shows that command in the button's place.

- **start** launches `ofs start` as a process of its own, as a terminal would: detached, in a
  session of its own, with no pipe to the server, in `$OFS_HOME`, with the server's environment. What
  it prints is appended to `$OFS_HOME/runner.log`. The server does not become the runner and runs no
  task; the runner goes on when the request ends, when the page is closed and when the server
  stops, and `ofs stop` in a terminal stops it. The route answers once `runtime.db` says who holds
  the home: `started` with the new process's id, or `running` with the id of the runner that already
  did (also when a terminal's `ofs start`, or a second click, took the lock first: the process that
  lost it exits, as a second `ofs start` does). One start runs at a time; a second request joins it.
  It is refused 409 while the runner is stopping, 422 in the config's own words where
  `config.yaml` is invalid, and 500 where the process exited before it held the home or did not
  hold it within 20 seconds.
- **drain** is `ofs stop`: the request is written where the runner looks (`runtime.db`), and the
  runner starts no new step, lets its running steps end, and exits. **stop** is `ofs stop --now`:
  it quits at once, and the next runner runs the cut steps again. Either works on whatever runner
  holds the home, wherever it was started. The route answers at once, `asked` with the runner's
  process and how many steps it ran then, or `none` where there was no runner to ask; it never
  waits for the runner to exit, which can take as long as an agent's turn. A runner whose heartbeat
  stopped, or one of a version that does not look for the request, is refused 409 in the words
  `ofs stop` uses.

The page reads `GET /api/runner` meanwhile (types in `src/ui/server/api/runner-types.ts`):
`alive`, `pid` and `startedAt` of the process that holds the home, `stopping` (`after-steps` or
`now`) once it was asked, `running` (the slots that process holds, with those of a runner that hands
over to it), `lastActivity` (when the newest event of those tasks was written; a benchmark's trial
counts in `running` and not here; absent without any), `limit`, `home` (the name of the home's
folder), and `serves`: true when
that runner is the one that serves this control room (`ofs start --serve`: the runner's own record,
`control-room.json`, names this server's process). It reads `runtime.db` and the stores of those
tasks read-only, and says nowhere where a folder is. **Stopping the runner that serves the page stops the page**: the server ends when that
runner has exited. The page says so in the question it asks before it stops such a runner, and
again in a note that stays when the server is gone; start both again with `ofs start --serve`. A
start is refused while such a runner is stopping.

**What the server does with an answer.** It opens the factory's store for writing, writes the
answer through the function `ofs answer` calls, and closes the store again; between answers it
holds every store read-only, as before. It does not run the task: a runner that is alive sees the
answer and goes on, and the route says whether one is (`runnerAlive`). The code that can do this is
one folder, `src/app/server/act/`, the only place of the server that may import the runtime's
human-only modules, and it takes from the runtime only the names its acts call (what answers a
gate, starts a task, gives a person's commands for a task, dismisses a proposal and changes a
setting), which
`test/ui/imports.test.ts` lists one by one. Starting the runner adds one thing to what that
folder may do: it starts a process, `ofs start` of the same build and nothing else, with no word
of the request in its arguments or its environment.

**What this does not protect against.** The checks stop another site's page, a form, and a
well-behaved agent. They are no boundary against a process that runs as the same user: it can
read the token from `GET /api/session` and send the request itself, as it could run `ofs answer`
with the markers of its session removed. A control room a person started acts as that person for
any local process that asks, one of another user of the computer included. Start it with `--read-only` where that is not wanted.

## One command, and a hosted one

```sh
ofs start --serve                      # the runner and the control room, one command, on 127.0.0.1
ofs start --serve --host 10.0.0.5      # refused unless OFS_ACCESS_TOKEN_SHA256 is set
```

`ofs start --serve` runs the runner and the server of `ofs ui` with one command, one lock
and one stop ([`cli.md`](cli.md#ofs-start---drain---serve---port-n---host-address)). It is the
proof of two rows of [the direction](design/direction.md#decisions): the runner and the server
together, and a hosted mode that refuses to start open (decisions 777 to
780). Sign-in and roles are not built.

**Two processes, one of them in charge.** The server runs in a process of its own
(`ofs control-room`), which the runner starts and supervises (`src/cli/actions/supervise.ts`):

- **Nothing in the server can end the runner or a task.** The runner loads none of the server's
  code. When the server's process ends, for any reason, the runner writes a line, goes on with its
  tasks and starts the server again on the same port: after 1 second, then 2, 4, 8, 16, and every
  30 seconds from then on. It never gives up while it lives. A page that was open loses its event
  stream and reconnects.
- **The runner says what happened.** Each stop is a line of its output with the reason (the
  server's own error, or how its process ended), and `ofs doctor` has a line `control room`: where
  it is served, how often it was started again, and when and why it last stopped; a warning while
  it is down. The runner keeps this in `$OFS_HOME/control-room.json` while it runs. It is working
  data, not a record: no event is written for a restart.
- **The server ends with the runner.** One signal, or `ofs stop`, ends both: the runner after its
  running steps, the server after the runner, so the page shows the steps ending. The runner stops
  the server by closing its input, and the server also ends by itself when the runner is gone,
  however it went: no server is left holding the port.
- **The server runs no task, twice over.** Its import graph reaches nothing that runs one
  (`test/ui/imports.test.ts`), and its process holds no runner either: the rule is a process
  boundary as well as a rule about imports. It answers a gate through its acting folder alone, and
  the runner beside it takes the task on. With `--read-only` it answers none, and opens
  `$OFS_HOME` read-only throughout.

What the second process costs in memory is in
[Results of the proof](design/proof-results.md#one-command-two-processes). The owner chose it:
the first build put both in one process, where an error in the server ended the runner, and that
trade of reliability for memory was refused.

**A server other machines reach** is one started with `--host <address>` where the address is not
this machine's own. Three things then hold, each in the server itself and not only in the command:

- **It does not start open.** Without `OFS_ACCESS_TOKEN_SHA256` the command is refused before a
  store, a port or the runner's lock is opened (exit 2).
- **Every request passes one check before any route**, the page's own files and the event stream
  included (`src/app/server/access.ts`): it must carry `Authorization: Bearer <token>`, and the
  SHA-256 of what it carries is compared with the configured one in constant time. Anything else
  is a 401 with the same headers as every answer and no word of a factory. The token is read from
  that header alone, never from an address or a cookie. When the variable is set, the check holds
  on loopback too.
- **It answers only to its name.** It listens on the one address given and not on loopback, and a
  request whose `Host` is not that address or name with the port is a 403. `0.0.0.0` and `::` are
  refused, because the server could not tell its name.

The runtime is given the digest when it starts, never the token: nothing in its environment, its
files or its output is a credential, and an agent that reads them learns nothing it can send. It
does read the token from each request's header, to hash it, and keeps neither. That is where the
rule "the runtime never reads a credential value" ([`CONTRIBUTING.md`](../CONTRIBUTING.md)) is
bent, and it is the owner's to accept (decision 780). So
the token must be one that cannot be guessed from its digest: make it with
`openssl rand -hex 32`, and never choose it by hand.

**What this does not give yet.** The page itself cannot be opened in a browser against a server
that asks for the token: a browser sends no `Authorization` header for a page or an event stream.
Until sign-in is built, a hosted server is read with a client that sends the header (`curl`, an
agent), or through a proxy of your own that adds it. The connection is plain HTTP: on a network the
token and everything read travel in the clear unless something in front of the server speaks TLS.
One token is one identity: it names no person and has no role.

### The rules, and what holds each

The server that `ofs start --serve` supervises is the one function `ofs ui` starts
(`startAppServer`), so a rule held for one is held for both. The tests of `test/ui/` run
against that server;
`test/runtime/serve.test.ts` asks the server of a running `ofs start --serve` once more, with a
task in flight.

| Rule | Written in | Held by |
| --- | --- | --- |
| Listens on loopback only, unless told one address and given access control | [Security model](#security-model) | `test/ui/server.test.ts` ("binding"); `test/runtime/serve-host.test.ts` ("stays on loopback…", "starts on another address…") |
| Answers only to its own `Host` | the same | `test/ui/server.test.ts` ("refuses with 403 any Host…"); `serve.test.ts` ("keeps every rule…"); `test/app/access.test.ts` ("answers only to the name…") |
| One policy on every response, errors included; no CORS header; no cookie | the same | `test/ui/server.test.ts` ("sends the security headers…"); `test/app/server.test.ts`; `serve.test.ts` ("keeps every rule…"); `access.test.ts` (the 401 and the 403) |
| Two narrower policies for framed content | the same | `test/ui/documents.test.ts`, `test/ui/inbox.test.ts` |
| A worker's own picture is a file of its own folder, sent as an image under a policy with no script | the same | `test/ui/worker-icon.test.ts`; `test/browser/next/workers.test.ts` ("draws a worker's own picture as an image…") |
| Serves only its own built files, by name | the same | `test/ui/server.test.ts` ("serves the page and its files…"); `test/app/server.test.ts` |
| Every read opens its store read-only, and reads write nothing, the session and a gate's rights included | the same | `test/ui/readonly.test.ts`; `test/app/act.test.ts` ("is the person who started it… writing nothing") |
| Runs no step of a task (a cancel runs the factory's `x-ofs.finally` steps where no runner holds the task, as the command does), and changes anything only through `src/app/server/act/`, which takes from the runtime the functions of its acts and nothing else | [Acting from the page](#acting-from-the-page) | `test/app/act-task.test.ts` ("cancel runs the factory's finally steps…", "retry makes a failed task runnable again…"); `test/ui/imports.test.ts`, which also starts from `src/cli/actions/serve.ts` and `control-room.ts`, all that the server's process runs. Under `ofs start --serve` it is a process boundary too: the server's process holds no runner (`test/runtime/serve-supervised.test.ts`) |
| The page acts as whoever started the server, with the rights of the command line: a person, a declared delegate, or nobody | the same | `test/app/act.test.ts` ("who a control room acts as", "an answer from the page"); `test/app/act-refused.test.ts` ("refuses a delegate what its rule does not allow…"); `test/runtime/serve-act.test.ts` |
| An act is a `POST` of JSON under a size limit, from the server's own origin, with the session's token; each refusal has its own answer | the same | `test/app/act-refused.test.ts` ("has its own answer for each rule it breaks…") |
| `--read-only` turns every acting route off, and the server loads no acting code | the same | `test/app/act.test.ts` ("is nobody on a server started read-only…"); `test/app/act-load.test.ts`; `serve-act.test.ts` ("with --read-only…") |
| A hosted control room does not act | the same | `test/app/act.test.ts` ("is nobody for whoever holds an access token…") |
| No path of this machine in an answer | the same | `test/ui/no-paths.test.ts` |
| A file is opened in the editor only by a name of the task's records, inside its workspace, and on this machine | the same | `test/ui/editor.test.ts` |
| The forge is asked only about a pull request of the task's own log, with a query that changes nothing, and an answer carries no token, no folder and nothing `gh` printed | [The one read of the forge](#the-one-read-of-the-forge) | `test/ui/pull-requests.test.ts` ("is of the pull request of the log…", "is not made for a page of another site"); `test/ui/pull-checks.test.ts` ("passes on nothing of what gh printed…"); `test/ui/no-paths.test.ts` |
| A draft is validated on a copy and published as one commit of one file at a path the format defines, on a branch of the runtime's own, by a person alone; the working copy is not touched, nothing is merged or forced. It is the one act that runs `git` and `gh` in the server's process (**the owner decides**) | the same | `test/app/act-draft.test.ts`; `test/browser/next/scorers-new.test.ts` |
| GET only, outside `/api/act/` | [Security model](#security-model) | `test/ui/server.test.ts` ("answers only GET…"); `serve.test.ts` ("keeps every rule…") |
| Text of a log is never markup | the same | the page's own check (`app/quality/source-rules.ts`, `app/src/page-source.test.ts`) |
| Every library of the page runs under the policy | [`proof-results.md`](design/proof-results.md) | the browser suite (`npm run test:browser`), on the same server function: the helpers that open a page or a section of the workbench (`shell-support.ts`, `support.ts`) end by checking that the policy was not violated, and `test/browser/next/workbench.test.ts` holds the header and both fonts; by hand once on `ofs start --serve` |
| The runtime never stores or logs a credential value, and the server reads one only from a request, to hash it | [`CONTRIBUTING.md`](../CONTRIBUTING.md), bent as said above | `serve-host.test.ts` ("…keeps the token nowhere"); `access.test.ts` ("refuses a value that is not a digest, without repeating it") |
| A hosted server refuses to start open | [`direction.md`](design/direction.md#decisions), "Serving" | `serve-host.test.ts` ("refuses to start open, before anything is opened"; `ofs restart` the same); `access.test.ts` ("does not start open…"); `serve-supervised.test.ts` (the server's process, started by hand, refuses as the runner does) |
| Nothing in the server ends the runner or a task; the server ends with the runner | this section | `serve-supervised.test.ts` (killed in a request; failing at every start; a home that cannot be written; the runner's stop); `test/runtime/stop-process.test.ts` (a runner that is killed takes its server with it) |
| A plugin runs in its own process, with a short list of variables | [`plugins.md`](plugins.md) | `test/plugins/`. Neither process of `ofs start --serve` starts a plugin: only `ofs plugin` does today |

Rules a server on a network needs that are written nowhere yet. They are **proposed, not built**:

- **TLS.** Refuse a hosted start that is not behind TLS, or speak it; and send
  `Strict-Transport-Security` then.
- **A limit on open event streams** and on connections from one client. Each stream is held open,
  and nothing bounds their number.
- **Time limits on a request** chosen for a network. The server has Node's defaults: 60 s for the
  headers, 300 s for a request.
- **A limit on failed tokens** from one address. A token made as said above cannot be guessed, so
  this guards a weak one.
- **No machine path to a remote reader.** `GET /api/task/<id>` names the task's folders on the
  server's disk, which a person at that machine may see and a remote reader need not.
- **A public name** that differs from the address listened on (a proxy that keeps the `Host` it
  was asked for), as a list the person who starts the server gives.
- **Requests from another site, once there is sign-in.** The acting routes check `Origin` and a
  token in a header, which a page of another site cannot read or send. Sign-in brings a cookie,
  which a browser sends with requests from any page. It then has to be `HttpOnly` and
  `SameSite=Strict`.
- **Acting from a hosted control room.** Refused today: it needs a person behind the request.

## The fixture home

A reproducible `$OFS_HOME` for tests, screenshots and demos, made with the fake agent (no model,
no network) and a fixed clock:

```sh
npm run build
dir=$(mktemp -d)/fixture                                     # a folder of this run's own
node dist/ui/fixture/make-fixture-home.js "$dir"             # or: npm run ui:fixture -- "$dir"
OFS_HOME="$dir/home" node dist/cli/main.js ui
node dist/ui/fixture/make-fixture-home.js "$dir-large" --large   # plus 500 tasks and a task with 5,000 events
```

The folder must not exist or be empty. It holds three factories. Two of them have run: a task in
each status (queued, running, at a gate, completed, failed, cancelled), three open gates (one of
them on a task whose proof plan was approved, so it has an evidence sheet) and nine answered ones,
a kickback, a failed check, a result the runtime sent back because it did not match the stage's
output schema, a denied permission, a retry, a cancel, a turn with no reported cost,
scores of a validated and an unvalidated scorer, a proof plan with evidence and a
reviewer assignment, an event of an unknown type, one with a newer `schemaVersion`, and a reply
holding `<script>alert(1)</script>` and `<img src="http://example.invalid/x">`, as well as a
refused command holding the same markup. Every task of the first factory also carries two
**documents** its `plan` stage attached (`x-ofs.documents`): `design.html`, an ordinary design
with headings, a list, a table and a link, and `mock.html`, a mock-up holding a script that would
rename the page, set a global on it and call another origin — and that must never run. It also holds one **benchmark run** of three
configurations over two tasks: one configuration passes both, one fails a task's check, and one is
a model the provider refuses — so that run has a cell that did not run (with the provider's message,
which holds the same markup) and a configuration whose cost nobody reported. The second factory,
`docs-site`, also carries the **improve loop**: refused edge answers, reached visit limits and
recorded errors that repeat
(appended to its log the way the two events above are, because the fake agent never fails), which
make one candidate, one roll-up of two patterns and one pattern under the thresholds; its folder
is a git repository; and three proposal records written the way the runtime writes them, with no
model asked — one open (a branch with one commit and its worktree under `$OFS_HOME`), one
dismissed (a patch file), one refused (every turn refused, nothing kept). The third,
`release-train`, is registered but never run: it is the blueprint the Blueprint page needs — a nested
build scope, three loops back to an earlier stage, a gate a command opens (`x-ofs.openIf`),
per-stage `maxVisits`, a permission rule of its own (`x-ofs.permissions`), and a worker that
`extends` a shared component from the local registry in `components/` beside the factories. Human
actions go through `runtime/human.ts`, nearly all as a non-interactive operator, so the log carries
what such an operator leaves; one gate answer (the completed task's `ship`) is recorded as a
person's at a terminal, so a reader can tell the two apart. `fixture.json` maps each
role to its task and gate ids. Counts, costs and texts are the same on every run; ids and commit
SHAs differ. The fixture's clock ends on 2026-03-08; ages on the page are measured against the real
clock unless a test passes the fixture's.

The first factory also has **plugins**, five synthetic ones written to the raw protocol and run
through the host's own delivery (`src/ui/fixture/plugins.ts`), one for each state a page must draw:
`example.checks` works and adds to every place (a view of each task with a summary, a view of the
factory, a page of its own, observations, one of them holding the same markup), and one event was
skipped for it; `example.quiet` is enabled for `docs-site` alone and answers nothing;
`example.broken` supplied a view the control room refuses; the deliveries of `example.slow` failed
until it was paused, so one of its views is stale and its page was never supplied; and
`example.gone` was uninstalled with its records kept. `fixture.json` names them under `plugins`.

### What a plugin adds to a page's load

Measured on the fixture home on 2026-12-23, against the same home with its plugins taken away
(`ofs ui` on the loopback, Chrome, the median of seven loads of each page; the machine was
busy, with a load of 36, so the times say only that the difference is within their noise):

| | Without a plugin | With the fixture's plugins |
| --- | --- | --- |
| `GET /api/contributions?factory=…`, the list | 208 bytes, 2 to 4 ms | 4,516 bytes, 3 to 9 ms |
| …`&task=<id>` / `&summaries=tasks` / `&bodies=factory` / `&bodies=page` | not asked | 1,464 / 2,411 / 1,803 / 3,029 bytes, 3 to 9 ms each |
| Dashboard (three factories) | 3 requests more than before, 624 bytes; no code | the same 3 requests, 8.4 KB (4,516 bytes for the factory with plugins; the others list the machine's plugins); no code |
| Tasks | 1 request more, 208 bytes; no code | 2 requests, 6.9 KB; no code |
| A task's page | 1 request more, 208 bytes; no code | 2 requests, 6.0 KB, and the renderer: 522 KB of JavaScript in 7 files |
| Factory settings, Integrations | 1 request more, 208 bytes; no code | 2 requests, 6.3 KB, and the renderer |
| Time until the network is idle | 772 to 830 ms | 807 to 1,059 ms |

Sizes are of what is sent: this server compresses nothing. When this
was measured each request was made a second time as the live stream opened; it is made once now
(decision 499). The renderer is what `/workbench?section=views`
loads too: the schema, the table, the chart and the timeline; it is loaded once, by the first place
that has a view's body to draw, and a view's one line and a task's chip need none of it.

## Browser tests

```sh
npm run test:browser
```

Builds, then drives the page (`dist/app/page`) in a real browser with Playwright (a pinned dev dependency), from
vitest (`vitest.browser.config.ts`). Not part of `npm test`. The browser is chosen by
`OFS_UI_BROWSER`: `chrome` (default: the installed Google Chrome; nothing is downloaded),
`msedge`, or `chromium` (Playwright's own build: run `npx playwright install chromium` first; CI
does this and sets `OFS_UI_BROWSER=chromium`). `npm run check:browser` starts that browser once and
names it, or gives the command that installs it.

The fixture home of a run is made in a folder of that run's own (`mkdtemp` under `/tmp` when the
machine has a writable one, else the system temporary folder) and removed again when the run ends:
two runs at the same time never share one, and no fixed path is in the tests or in this document
(decision 197). The base is preferred for carrying no user name, because the fixture's paths are
in the screenshots.

A test of the control room that measures, takes a picture or reads what moves first waits for the page
to be at rest, in one way (`settled` in `test/browser/next/support.ts`): every font is loaded, no
read is under way (`data-reading`, above), no animation or transition that ends is running, and no
box that is drawn is somewhere else a frame later. It waits as long as a locator waits, and then
says which of the four did not hold. A state that is loading by design, and a test that holds a
read on purpose, say so (`{ reading: true }`), and only the read is then not waited for. This is
the state the test claims to measure, not a second try: a test never measures and then measures
again.

The control room's tests are in `test/browser/next/`: each library does its work under the strict
policy, no request leaves the page's origin, a new event shows without a reload, and axe-core finds
no violation of any impact. Those of its frame (`shell*.test.ts`) draw each of its states, walk the
navigation by keyboard, follow an old address, and read the sidebar and the toast frame by frame.

A run writes screenshots of the states it opens to `test-output/ui-screenshots/` (git-ignored). The
fixture of a run lives in that run's own temporary folder, whose name holds no personal path, so
none appears in a screenshot.

## Adding a route

A page asks the server for what it shows, and where no route has it a route is added
([Adding a page](#adding-a-page) has the rest):

1. **The route.** A read-only one in `src/ui/server/api/<name>.ts` (a `Route` with a pattern and
   a `handle` that returns JSON, or a promise of it), listed in `ROUTES` in
   `src/ui/server/routes.ts`. Read
   through `UiContext` (the `ReadHome` and the per-factory numbers index); never import
   `runtime/api.ts`, `runtime/runtime.ts` or `runtime/human.ts`. Put any new number in
   `src/numbers/` with unit tests. Add the response type to `src/ui/server/api-types.ts`.
2. **Its test**, over HTTP, in `test/ui/`.

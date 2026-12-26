# The Dashboard

A page of the control room ([`ui.md`](../ui.md#the-page)), in
[`app/src/pages/dashboard/`](../../app/src/pages/dashboard).

The **Dashboard** is the first page of the control room. From top to bottom it has:

- **In the top bar, three numbers of the last 30 days**, over every factory together
  ([The numbers of 30 days](#the-numbers-of-30-days)).
- **Its title**, with a line that says "Every factory and the runner they share." and a button **Add a
  factory** that leads to the [first-run pages](../first-run.md).
- **The runner**: whether one is alive (a green dot with a faint ring while it is), a pip for each slot
  (none over 8; blue when in use, an empty outline when free), how many slots are in use and how many
  tasks are queued. **Change** shows how to open the config file, where
  `limits.parallelRuns` sets how many tasks run at once. A second line says how many tasks wait to run a
  step again ("2 waiting · not using a slot"), when there are any, and which [usage limits](../execution.md#an-agent-at-its-usage-limit) some of them wait for, and
  until when, or, when no runner is alive, **Start runner**; while one is alive **Stop runner** stands
  after **Change** ([Starting and stopping the runner](#starting-and-stopping-the-runner)); at its end it says whether the page is live
  ("Live · updated just now"), which the top bar says only while it is not.
- **Inbox**, with how many wait, across every factory: a row for each open gate, failed task and held
  task, newest first. It is everything that waits on a person, which is more than the gates: the
  **Inbox** page of a factory and `ofs gates` list the open gates alone, the same ones as here
  (`test/ui/waits-on-a-person.test.ts`), so on a machine with failed tasks and no open gate this
  list has rows and the page's **Open** tab has none. A failed task that a person finished by hand
  (`ofs resolve`) waits on nobody and has no row; it stays on the Tasks page as "Failed, resolved". A row begins with the mark of its state: a yellow square for a task that waits
  on you, a lock on a tile for a held one, a red cross for a failed one. Then it has the task's title
  with its ticket under it (the start of its request, lighter, until it has a title; one that is cut is
  whole while the row is pointed at or focused), and its state in words, without a second mark:
  **Waiting on you**, **Held**, or **Failed at** with the stage's name (**Failed** alone when the task
  started no stage), with what it waits for as the title. After the state stand the stage of a gate or
  of a held task, and a small chip with the mark and the short name of the person, the agent or the
  automation that started the task ([Who started a task](tasks.md#who-started-a-task)). Last are the factory and how long ago it began to wait. The row leads to
  the task; the task's pull request, where it has one, stands after it
  ([Pull requests in a list](../ui.md#pull-requests-in-a-list)). A row has no read state, and cannot be archived or dismissed. A long list scrolls in place.
  A failed or cancelled task whose work [seems to have landed](task.md#a-task-that-looks-finished) is
  asked about after the other rows, and not among the failed ones too: its name, the pill **Looks
  finished**, "`7c03e9a` on main has 98% of its lines" with the factory and since when, and **Check**,
  which leads to the question on its page. Two or more are one item, "6 failed tasks look finished",
  which opens to a list of them, the most alike first; **Check one by one** begins with the first. Each
  counts as one in the number beside the title.
  **Retry**, at the end of a failed task's row, is the button of the
  [task's own page](task.md): at once for a person, after the question "Retry
  this task?" with an optional note for a delegate, and where this control room may not retry the
  task the same button shows the reason and `ofs retry <task>`. The row goes when the server no longer
  lists the task as failed, also under the pointer. A refusal is said in a toast.
  While the pointer or the keyboard is in the list, or at a link or a button of the factories under
  it, rows that come or go wait until it leaves; a row that was retried from here
  does not wait. With no row it says "Nothing waiting on you".
- **All tasks**, a link beside the heading of the factories: the tasks of every factory as one list
  ([All tasks](all-tasks.md)). The design does not have it.
- **Factories**: a card over the full width for each, one under the other, in the order the server
  gives them. A factory that something stops has its card in that same place, and keeps it when it can
  work again. The card of one that can work begins with a tinted tile with the factory
  icon; the hue is one of six, chosen by the factory's id as its icon in the sidebar chooses it, so a
  factory has one hue in both places. No picture can be given to a factory. Then come its repositories, links to its Blueprint, its
  tasks and its metrics, and how many of its tasks are in each state, zeros too, each after a small
  square in the state's colour: **Waiting on you**, **Running**, **Queued** (a hollow square),
  **Blocked**, **Held**, **Failed** and **Completed · 7 days**. Where every task under way
  has lost its runner, **Paused** stands in the place of **Running**; where an `ofs run` still has one,
  **Paused** stands after the others. **Blocked** are the tasks whose
  worker asked for a decision before it goes on, at a gate that opens only on request; they are not in **Waiting on you** as well. A server
  that does not count them apart has "not available" there.
  **Waiting** (tasks that wait to run a step again, for the forge, the landing slot, a time or a usage limit) and **At an answered gate** (tasks whose gate is answered and
  that no runner has taken yet) are not in the design: each is left out while its count is zero and
  stands after the others when it is not. Cancelled tasks that nobody landed, and those completed
  longer ago, are not counted there. Every other count leads to the factory's [Tasks page](tasks.md) with that state
  chosen, and is counted by that page's rule (`listed` of the card in `/api/overview`): a held task is
  under **Held** alone, and a failed task that a person landed is no longer **Failed** but completed.
  **Paused** shares a tab with **Running**, and **At an answered gate** with **Waiting on you**: while
  more than one of a tab have tasks each link also names the tasks it counts (`ids`), and a zero beside
  another is text: it has no task to name, and the whole tab would list the other's. **Completed · 7 days** leads to every complete
  task, the last that ended first, so those it counts are the first rows: the page has no list of 7 days. The tile is a picture;
  the factory's name and **Open factory** lead to its tasks. Under a faint line are its cost today and in 7 days. "≥" before a cost says that some
  turns reported none, and then a small note with an info icon says so in words.
- **The plan of a factory** that [keeps one as files](tasks.md#the-plans) is one row at the foot of its card,
  of either kind: **Plan**, the goal of the current plan (the first neither finished nor paused) and its
  progress. It leads to the tab **Plans**. Where no plan is current there is no row, but where a file
  cannot be read it says "Plan can’t be read".
- **A factory that something stops** has the same tile, its name, its repositories and **Open
  factory**, and under them a banner as wide as the card: one that cannot run on
  this machine says how many things there are to fix, and one whose files do not validate how many
  errors; both lead to its Blueprint, the first as a whole and the second by its blue link **View
  errors**. Under that the card has one line, "Last task 6 days ago · 38 tasks": when the factory's
  newest task was created, and how many tasks it has in all. Under files that do not validate the line
  begins "Tasks can't start until the files validate.", which is so: the runtime starts no task of a
  factory that is not valid. The card has neither the counts by state nor the cost; those are on the
  factory's own pages, so it is lower than the card of a factory that can work. The design has
  these cards two in a row at half the width; the owner decided against that.
- **Factories that cannot be shown**: one row at the foot, which opens to say why for each.

**Where one factory is registered** the page says nothing that tells several apart: the line under
the title is "Your factory and its runner.", the heading over the card is **Factory** with no count,
"across every factory" is not beside the Inbox, no row of the Inbox names the factory, and the card
has no numbers of its own, since those in the top bar are its numbers. A second factory makes several
as soon as it is registered, also when it cannot run or cannot be shown. Until the server has
answered the page has the words for several.

## The numbers of 30 days

**Cost per merged PR**, **Shipped** (how many pull requests were merged) and **Median time to
completion** stand in the top bar over every factory together, and with several factories at the end
of each factory's card for that factory alone, also of one that something stops. The pages of a factory
have [the same three](../ui.md#the-page) in their top bar. They are the numbers
of the [Metrics page](metrics.md) set to 30 days, with "≥" where that page has it, and come from the
same functions. Beside each is a line with a point for every day: the number over the seven days that
end with that day. Where there was nothing to measure the cost and the time have a gap, and Shipped
is 0.

Pointing at a number, the keyboard on it, or a press says in one sentence what it is. A second is there
only when it applies: where the cost has a "≥", that the real cost may be higher; in the top bar, where
factories cannot be read, how many are not counted, which then stands on all three and in place of the
sentence about the cost.

| It says | When |
| --- | --- |
| `none merged`, and Shipped `0` | No pull request was merged in the 30 days |
| `none completed` | No task completed in them |
| `not recorded` | There were some, and no record says the cost or the time |
| `not available` | The server's answer cannot be read, as from a server older than the page, or none of the factories can be read |

One request, `GET /api/headlines`, brings all of them, after the page's own answer; it is made again
when a task ended and once a minute. Each has its place
from the start, so nothing moves when they come. The server reads each factory's log once and after
that only what is new. What the costs are made of it reads a slice at a time, with other requests
answered in between.

In a window under 1220 pixels wide the numbers stand on a second line of the top bar, a third of its
width each. Under 900 their labels are "Cost per PR", "Shipped" and "Median time", and each line
stands under its number. On a phone the numbers of a card have a row each, with the same labels. While
the page is paused in a window under 1332 wide, the bar leaves out the version and the runner's word
for it.

At 1332 pixels wide the content is 995 wide and starts 34 from the sidebar, after the hairline at
the sidebar's edge. The runner's card is 69
high, the Inbox with three rows 203 and a row of it 50, a wide card 187, the card of a factory that
cannot run 201 with a banner of 44 (its arrow has a place a hand can press), and the card of one whose
files do not validate 188 with a banner of 32. The last 45 of each are the line of its numbers: the
card of the only factory is 142. The runner's card and the Inbox are 16 apart, and the
cards of the factories 12. Under 900 pixels what stands beside a task's name goes under it.

Some of what the design has there cannot work yet. It is drawn where it belongs, switched off, with the
tooltip "Not built yet":

| Control | Where | What it will do |
| --- | --- | --- |
| **Review gate** | A row of the Inbox with an open gate | Answer the gate |
| **Review change** | A row with a held task | Accept what the task waits for |

For the row and the card of a factory that something stops the overview says four things more, each optional, so that an older
server's answer is still read: `stage` of a failed and of a held task (the stage it last started),
`startedBy` of every task that waits (`{ kind: "manual", by }` or `{ kind: "trigger", automation, key }`),
and `lastTaskAt` of a factory. Where one is absent its chip, or that part of the line, is left out.

Three things of the design are not there, or not as the design has them:

- The chip of a task that an issue started. The runtime records the poll trigger that started a task
  and the key of its item, not what kind of thing the item is, so such a task has the automation's
  name.
- A picture of the factory in its tile. A factory has none.
- The words of the line under the runner. The design says that tasks wait on CI or on a review; the
  overview says which tasks of each factory wait to run a step again (`listed.retrying`), for which no slot is held, and which usage limits they wait for (`listed.limits`), and of a command not what it
  waits for. The line says that, and is absent when there are none.

## Starting and stopping the runner

**Start runner** and **Stop runner** are in the runner's card, in the top bar's **Local runner**
(the popover of the runner's pill: its state, which process it is and since when, the last activity,
the queue, the parallel tasks, the name of the folder its data is in, and **Open settings**), in **Local runner** of the Factory settings,
and **Start runner** on the page of a task that is queued or was running while no runner is alive. They are one part,
`app/src/shell/runner-acts.tsx`, and send `POST /api/act/runner/start`, `.../drain` and `.../stop`
([Acting from the page](../ui.md#acting-from-the-page)).

**Last activity** is when the newest event of the tasks the runner works on was written, and the
pointer is told the time itself. The calls of a turn are written when the turn ends, so during a long
turn it is when the turn began. A runner that works on no task has no such row. **Data** is the name of
the home's folder (`.ofs`) and never where the folder is.

| The session | The buttons |
| --- | --- |
| acts as a person | **Start runner** starts one and shows that it works until the server says the new process holds the machine. **Stop runner** asks first: the question says which process the runner is, since when, and how many tasks it runs, and has **Stop after running steps** (it starts no new step, lets those that run end, and exits), **Stop at once** (it cuts them; the next runner runs them again) and **Not now** |
| acts as a delegate, or is nobody (`--read-only`, an access token) | The same buttons show the server's reason and the command to copy: `ofs start`, or `ofs stop` and `ofs stop --now` |

While the runner ends its running steps the button reads **Stopping after steps**, the card still
says that the runner runs, and the button asks whether to stop it at once. Nothing is drawn as
started or stopped before the server says so: the page reads `GET /api/runner` every ten seconds,
every second while a runner stops, and every page reads again when a runner started or stopped. A
command the server refuses is said in a note with its reason and the command for a terminal.

Where the runner is the one that serves the page (`ofs start --serve`), the question says that the
page stops with it and how to start both again, before anything is sent; once it is asked a note
that stays says the same, and when the server is gone the top bar says that the page is paused.

**Change**, of the parallel tasks, still shows how to open the config file; the number is changed in
[Factory settings](settings.md#what-is-changed-here). The states are on the workbench: `/workbench/shell?state=dashboard/runner-start` and the eight
after it, and the question in each wording at `/workbench?section=runner-stop`.

# Tasks

A page of the control room ([`ui.md`](../ui.md#the-page)), in
[`app/src/pages/tasks/`](../../app/src/pages/tasks).

**Tasks** is at `/<factory>/tasks`: every task of one factory as a list, or as
[a board](#the-board). A factory that keeps a plan has [a second tab](#the-plans) over it. For the list it
asks the server one thing, `/api/tasks?factory=<id>` (the board one more), and counts, narrows and orders the answer itself, so a
tab, a filter or a letter typed asks for nothing. From top to bottom it has:

- **Its title**, and beside it **Gate history**, a link to the answered gates of the factory
  ([Inbox](inbox.md)), and **New task**, which shows the command that starts one
  (`ofs run "what to do" --factory <name>`).
- **Tabs by state**: **All tasks**, then **Waiting on you**, **Running**, **Waiting**, **Queued**, **Held**,
  **Completed**, **Failed**, **Blocked** and **Cancelled**. Those of what is under way or waits,
  **Failed** and **Blocked** say
  how many they hold, whatever else narrows the list. Every task is under one of them: a held task is
  under **Held** whatever its status, until it has ended, and one that
  waits to run a step again (for the forge, the landing slot, a time or a usage limit) is under
  **Waiting** and not under **Running**: no runner slot is held for it. One whose pull request a person must
  merge is under **Waiting on you**. **Blocked** has the tasks whose worker stopped in the middle
  of its work to ask for a decision (`blocked` of a row of `/api/tasks`: an open gate whose `mode` is
  `requested` and which the factory opens only on request, `openIf: requested`); such a task is not under **Waiting on you** as well, and it leaves the tab when the
  question is answered. A gate the factory opens by itself, such as the one before shipping, is under
  **Waiting on you** also when the worker asked for it, as it does after a landing failed. The arrow keys go from tab to tab.
- **The bar**: a search that narrows the list as it is typed (it looks through the name, the ticket
  key, the first line of the request, the id, the stage by its name and its identifier, the state, and the
  model that has the turn by its name and its id), **Stage**, **Trigger**
  (**Person**, **Agent** for an agent, or the automation whose poll trigger started the
  task), and at the far end **Sort**:
  **Newest** (when the task was created), **Oldest**, **Last finished**, **Highest cost**, **Slowest**
  (from when it was created to when it finished; those that have not finished come last) and **Stage**
  (by the name of the stage each stands at or stood at last, the newest first in each; those that were
  at none come last). [Metrics](metrics.md) links to the list in the last two orders. After it
  **List** and **Board**, how the tasks are shown.
- **The list**: a row for each task, a link to the task. It begins with the mark of its state, then the
  task's title with its ticket under it (one line for a task that has no ticket). Until a title is written the start of the
  request stands in its place, lighter and in the regular weight. At the end of the row stand, where they
  apply: how often it was sent back, its state in words (**Waiting on you**, **Needs a decision** for a blocked task, **Held** (**Paused** or **Pausing** where [somebody paused the task](task.md#a-paused-task)), what it
  waits for in the words of [its card](#the-card-of-a-row) with when it goes on ("Tries again 14:30"; no time while no runner is on, and none once that time has passed), **Queued**, **Failed at** with the stage, **Cancelled**, and **Paused** for a task that
  was running when the runner stopped, whose mark is then not that of one that runs), its stage, the chip that says who or what started it
  ([its mark and a short name](#who-started-a-task)), one small mark for each state its factory
  names with the name of the last one the task reached ([the states of a
  task](task.md#the-states-of-a-task); a task without states has no place for them), its cost and
  how long ago it was created. A task that is running or complete has no words: its mark says it. "≥"
  before a cost says that some turns reported none, "~" that the runtime estimated it, and a dash that
  nobody reported one; it is never shown as $0.00.
- **The pull request of a task**, at the end of its row (on a phone under it, on the board at the foot
  of the card), beside the row's link and no part of it: its mark with the number, which leads to the
  forge, and its checks ([Pull requests in a list](../ui.md#pull-requests-in-a-list)).
- **What happens in a task now, while its row is pointed at**: after a third of a second, or at once
  with the focus of the keyboard, a card over the row says it in at most three lines: the state with its
  icon and how long it has lasted, what happens in it, and who does it; under them the id of a model
  that is named by its everyday name
  ([below](#the-card-of-a-row)).
- **Finished by hand**: a failed or cancelled task a person or a delegate resolved (`ofs resolve`), and a
  completed one with a merge by hand in its log, has a hand as its mark and the green pill **Finished
  by hand**, with the first seven characters of the commit where one is recorded. It is under
  **Completed**; who finished it and the first line of the note are in the row's card, and how the
  factory itself ended it is on the task's page.
- **The resolved mark**: a failed or cancelled task whose work the runner found in its target branch
  keeps its mark and its tab, and says **Resolved** in green, with the commit where its stage would
  stand.
- **Looks finished**: a failed or cancelled task whose work [seems to have
  landed](task.md#a-task-that-looks-finished) keeps its mark and its tab, and says **Looks finished** in
  green, with the commit where its stage would stand, until a person answers. After a yes it is
  **Resolved**, as one whose work the runner found.
- **What became of the guarantees** of the task's application ([`guarantees.md`](../guarantees.md)), as
  the last run of their checks found them: a red pill **Guarantee broke** (or "2 guarantees broke") on
  any task whose last run broke some, and a green **6 kept** on a complete task that kept them all.
  Nothing on a task that is at work and broke none, on one where a guarantee could not be judged (its
  page says so), and on one without guarantees. The counts are `guarantees` of a row of `/api/tasks`,
  absent where nothing was run.
- **How often people stepped in**: a small hand with the number, on every task somebody stepped into. A
  note is not counted.
- **Who finished it**, under the bar of the tab **Completed**: **All**, **By the factory**, **Finished
  by hand**, each with its count. The design has no search or filters on this tab; the row stands
  under them, so that nothing moves from tab to tab.

The tab, the filters, the search and the order are kept in the address (`status`, `by` for who finished the
tasks of the tab Completed (`factory` or `hand`), `stage`, `trigger`,
`q`, `sort`, and `ids` for the tasks a link from elsewhere chose), so a reload, a link and the way back
show the same list; an address from before this page has the same names and leads here. A letter
typed replaces the address and leaves one way back. While the pointer or the keyboard is at the list,
or at the tabs, no row comes, goes or changes its place and no count of a tab changes; the bar says
how many rows wait, and they are shown when the reader leaves. What the reader asks for (a tab, a filter, a search) is shown at once. A row's own
words are always current.

A task is found when it has every word typed, in any order; a part of a word is enough, and upper and
lower case are alike. `failed deliver` finds the tasks that failed at the stage `deliver`. A hyphen, an
underscore and a space in a task are alike: `stuck review`, `review stuck` and `stuck-review` all find
`X-stuck-review`. Words typed with a hyphen between them must stand side by side, so `t-wj6` finds the
task whose id begins so. Something in quotation marks is one phrase, found only as it is written:
`"review loop"` does not find `review-loop`. The rule is one function, `searchFor` in
[`search.ts`](../../app/src/pages/tasks/search.ts); **All tasks** uses it too.

## The board

**Board** in the bar shows the unfinished tasks in columns by the stage they are in, and **List** the
list again. This browser remembers the choice, for every factory, and the board's switch with it
(`ofs-app-tasks-view` and `ofs-app-tasks-finished` in its storage). An address with `view=board` or
`view=list` says how the tasks are shown at that visit, through every tab and filter, and changes
nothing that is remembered; choosing in the bar does, and takes `view` out of the address. Where the
browser blocks storage, the choice is kept in the address instead.

- **The columns** are first **Not started**, the tasks that have been at no stage; then the stages of
  the blueprint, in the order it declares them. A scope is no column: the stages in it are, where the
  work happens. (A task stands at a scope only until the first stage in it begins, and the scope has a
  column for as long.) Last come the stages a task is in that the blueprint no longer has, by name, so
  that no task is missing. A task that was retried, or whose gate was answered, waits for a slot at
  its stage and stands there.
- **A column** has the stage's name (made from its identifier, which is the name's title), how many tasks are in it, and
  one line under it where that is so: **Waiting on you** or **Blocked** where a task waits for a
  person's answer, **Waiting for a runner slot** (**Runner offline** without one) under **Not started**. One with no task folds to a narrow strip.
- **A card** is a link to its task and says what the row says: the mark, the title and the ticket, the state in words
  (**Running** and **Completed** too), the marks of its factory's states with the name of the last one reached, how it was started, how often it was sent back and how long ago
  it was created. One under **Waiting on you** is yellow. A name has four lines at most. The card has
  the row's card over it while it is pointed at; the cost is on the list and on the task's page.
- **Show finished tasks**, a switch in the bar that the list does not have, adds a last column,
  **Finished**: twenty cards at most, then a link to the list with the same filters: **All** with
  their number **in the list** under a tab of finished tasks, and **More in the list** elsewhere, as
  the list has the unfinished ones too. The tabs **Completed**, **Failed** and **Cancelled**, and a link that
  chose its tasks one by one, have that column without the switch.

The tabs, the search and the filters work as on the list, and **Sort** orders the cards in each
column, the finished ones too. No card moves or goes while the pointer or the keyboard is at the
board. It scrolls sideways by itself, and the page does not; the keyboard comes to it as **Tasks by stage**, and then to each card.

The order of the stages is in no answer the list reads, so the board also asks for the blueprint,
`/api/factory/<id>`, which a task's page reads too. Where that cannot be read, or the blueprint does not
validate, the board says so and has the stages the tasks were in, by name.

Every card is in the document. Measured in Chrome on the built page: 247 cards, one column with 242
of them, are drawn 384 ms after the address was opened; from the list of 5,000 tasks the board of the
1,428 unfinished ones is drawn 176 ms after the click, and a letter typed there 33 ms after it.

A column is 256 wide with 10 inside each edge, so its cards are 236; a strip is 40 wide and at least
240 high; 10 is between two of them. The line over them stands 12 under the bar and 12 over them.

The same list over every factory of the machine is a page of its own, [All tasks](all-tasks.md).

Only the rows near what is seen are in the document, so the list stays fast with thousands of tasks.
Measured on the made-up list of 5,000 (`/workbench/shell?state=tasks/five-thousand`, the built page,
Chrome, a window 1332 by 1011, the machine's load average at 28): 23 rows and 409 elements in the page
area, the first row 206 ms after the address was opened, each of 17 changes of the search and 6 of the
tab painted in the next frame (16.4 ms at most), 40,000 pixels scrolled in 200 steps with no frame
longer than 16.8 ms, and no task of the page longer than 50 ms when the stream told of a gate and
the 5,000 were read again. The made-up server answers from memory, so these numbers leave out what
the real server takes to read 5,000 tasks and to send them.

A factory with no task has the tabs, a picture of the rows that will be there, **Start a task** with
the same command, and whether a runner is alive; it has no bar and nothing beside its title.

At 1332 pixels wide the tabs are 28 high and 2 apart, and the first begins 2 before the title. The bar
is 32 high, 12 under the tabs, with a search 300 wide. The rows begin 14 under the bar and reach 12
past the content at each side; a row is 48 high, or 58 with a ticket, with a line of 1 under it.
The picture of a factory with no task is 320 wide between its edges, 80 under the tabs.

## The card of a row

The card is 320 wide and as high as the lines it has: two or three, and the id of a model. Nothing in it wraps but a question,
which has two lines. There is one for the list and one for the board; the pointer goes through it, Escape closes
it, a finger does not open it, and a screen reader reads it as the description of the row. Only the
card of a task that waits on you is filled.

| The first line | The second | When |
| --- | --- | --- |
| **Agent working**, how long its turn has lasted | Its newest action and how long ago that was; one that still runs before a newer one that ended | An agent has a turn |
| **Agent quiet**, since its last action | The last action | It did nothing for five minutes, and no action of it still runs |
| **Fixing a failed check** | The check, and which attempt this is of how many | The turn answers a check that did not pass, of its own stage or of the delivery that sent the work back |
| **In review** | Which review of the change this is | A review stage has the turn |
| **Sent back by review** | How many findings the review named, where it named any | The turn answers a review that asked for changes |
| **Sent back** | The stage it came from | The turn follows another way back: a conflict at the delivery, a landing or another command, an answer at a gate that leads to an earlier stage |
| **Check running**, **Checks running** | The check that runs, and how many of the stage's are done | The checks of a stage run |
| **Waiting for local machine** | What runs next | A check or a command waits for its share of the machine |
| **Waiting for GitHub checks** | How many have ended, where all of them were read; the one that runs again | The task waits for the checks of its pull request |
| **Waiting for landing slot** | The task whose change lands first, or what the landing says | Its landing has to wait |
| **Landing**, **Landed** | That the change is checked on the newest base; where it was pushed to | |
| **Command running**, **Waiting for next attempt** | The stage; what the command says it waits for | Any other command of the blueprint |
| **Waiting for usage limit** | When it goes on, or when it tries again, until that time has passed | An agent is at the limit the third line names |
| **Waiting on you**; **Blocked** at a gate that opens only when its worker asks | The question of the open gate, or that the pull request is to be merged | |
| **Held** | What holds it | |
| **Queued** | **Waiting for a runner slot**, or **Runner offline** where no runner is there | |
| **Paused** | **Runner stopped · resumes from last step** | It was under way when its runner stopped |
| **Failed**, **Cancelled**, **Completed**, **Finished by hand**, how long ago | The check that failed it and after how many attempts, or the reason; the reason; the branch it was merged into; the note | It ended |

The third line is who does it: the worker and its model with the mark of its agent, or who cancelled
or finished the task. A model is named by its everyday name, and its id stands under that. A thing the runtime does not record is left out: how many tasks are ahead of a
queued one, since when a runner is gone or a task is held, that an `ofs run` in a terminal waits to go on
with a task (without `ofs start` it reads **Waiting for next attempt** meanwhile), and the number of checks where not all of
them were read. What a landing or an early check waits for is taken from its own words
([`delivery.md`](../delivery.md)); words that are not known stand there as they are.

The words are made in one place, `app/src/data/doing.ts`, for the card, the row and the board, the
dashboard's counts and the [task's page](task.md), so a state reads the same on each. Each is a label
of at most six words, or a label with a value. While a card is open, the page asks
`GET /api/task/<id>/now` for that one task when the log says something new of it and every ten
seconds, since the actions of a turn are in no log before it ends; the card changes in its place. A
task nobody points at is asked for nothing, nor is one that ended. The whole title of a row that cuts
it, its cost and how often it was sent back are not on the card.

## Who started a task

Every place that says who or what started a task has the mark of its kind and a short name: a person
(their name, **You** for whoever this control room acts as, **Person** where the log has no name), an
agent (its name, or **Agent**), or an automation (its name). After it stands the way, **CLI** or
**MCP**, or what the automation started it for: **Schedule**, **Run now**, the number of an issue. The
title says who or what, and how: "Started by sam · Terminal", and after the dot **Control room**,
**MCP**, **Schedule**, **Run now**, **Loop** or **Poll**. Beside the state on the page of a task the
name stands alone, without the mark, and the same words show on hover and focus. The page of the task, the lists, the Dashboard, the Inbox, a proposal that is a task and the settings
take it from `startWord` of `app/src/data/start.ts`.

## What is not built yet

What the design has there and the control room cannot do yet is drawn where it belongs, switched off,
with the tooltip "Not built yet":

| Control | Where | What it will do |
| --- | --- | --- |
| **Archived** | The tabs | Tasks put away. A task cannot be archived |
| **Background tasks** | The tabs | Tasks the runtime starts for itself. It starts none |
| **Tests** | The tabs | Tasks that only test. The runtime does not tell them apart |
| **Worker** | The bar | Narrow the list by the machine that ran the task. One runner on one machine runs them all |
| **Take the blueprint tour** | A factory with no task | A walk through the Blueprint, which is not built |

For the row the answer of `/api/tasks` says four things more, each optional, so that an older server's
answer is still read: `doing`, what happens in the task ([the card](#the-card-of-a-row)); `startedBy` of a task (`{ kind: "manual", by }` or
`{ kind: "trigger", automation, key }`), `failureReason` of a failed one, and `pull`, its pull
request. Where `startedBy` is absent the chip is left out.

These things of the design are not there, or not as the design has them:

- The first tab is **All tasks**, not "My runs": the control room knows one actor, so there is no
  list of anybody else's tasks to set it apart from.
- The key hint "/" in the search. "/" opens the frame's own search, and one key cannot do both.
- The words **Waiting on CI**, **Review round 2** and **Merge conflict** beside a task. The list's
  answer says the task's status and stage, not what a stage waits for. A pull request is named by its
  mark ([Pull requests in a list](../ui.md#pull-requests-in-a-list)), not in words.
- The chips **Git hook** and **Agent session · Claude Code**. The runtime records whether a poll
  trigger started a task and which, and else who did and from where, not which agent's session.
- The order of the design's rows, which follows no one rule. The list is ordered by what **Sort** says.
- The card over the list that says "1 requires human review". It belongs to the frame, which names a
  gate that opens in a toast.
- The triangle of a running task is the blue every other mark of a run has, where the design draws it
  orange: beside a red cross it read as an error (the owner decided).
- The numerals of a tab's count are of one width, as the design language asks of a number that
  changes in place, so a count of 1 is 2.8 pixels wider than the design draws it. A count that comes,
  goes or gets another digit moves the tabs after it; while the pointer or the keyboard is at the
  tabs or at the list, the counts wait with the rows.
- The line under the title is "Tasks executed on this machine by the local runner." alone. The
  design goes on "Other machines keep their own history." and wraps into two lines; the owner
  decided against the second sentence, so the line is one, and everything under it stands 19 pixels
  higher than in the design.

Of the board:

- The words **Merge conflict** and the like, as in the list.
- "holds no slot" under a stage that only waits. Neither answer says that of a stage, only that a task
  waits to be run again now.
- The line over it is shorter, in the owner's words.
- **Stage** and **Sort** are in the bar, as on the list. The search gives way to them, down to 240
  wide; in a window narrower than about 1400 **List** and **Board** go to a second line.
- What a plugin says of a task, its guarantees and how often people stepped in are on its row only.

The filter by factory of an old address (`factory=`) is not read: the list is that of the factory in
the address. An old address of the tasks that names no factory leads to
[All tasks](all-tasks.md).

## The plans

Over the page are the tabs **Tasks** and [**Drafts**](#the-drafts). A factory whose repository has
[the plan kept as files](../ui.md#the-plan-kept-as-files) has **Plans** between them, at
`/<factory>/tasks?tab=plans`. So has one whose [queue](../queue.md#reading-it) holds a task or a lane; the
tab then shows the queue and not the files. Without files the tab is there as soon as the queue was ever written, also with drafts
alone. With neither there is no such tab, and that address shows
the list of tasks. This browser remembers that a factory has plans
(`ofs-app-plans/<factory>` in its storage), so the tabs have their place before the answer comes.
The page asks `GET /api/factory/<id>/plans` and takes the order, the state of each task and the counts from it.
The parts are in [`app/src/plans/`](../../app/src/plans).

- **The queue** stands over all of it. [The one the runtime keeps](#the-queue) can be changed there. Without one
  it is what [an order of work](../ui.md#the-plan-kept-as-files) says, only to be read: a
  lane beside the other for each of the file. A lane has first the tasks that need the person, then those
  that run, then what comes next in the written order: three tasks, and one more for each of another
  machine, with the rest behind "5 more". A line under each name says how it stands: **Needs you**, with how many tasks it
  holds up, **Local machine**, **Paused**, **On** another machine, what it waits for, or **Ready**. With the
  runner stopped, **Runner stopped** stands beside the title. An order that cannot be used is named with
  its line and the task, in place of the lanes. The name of a task that is here opens its page.
  **Show in plan** and **Show in Queue** lead from one row of a task to the other; of the queue the runtime keeps there
  is only **Show in Queue**, from the plan. What is folded over it opens, and it is marked and has the focus.
- **The line over the list** says how many tasks of all plans are done, has a piece for each plan, as
  long as the plan has tasks, and says how many tasks run and how many need a person.
- **A plan** is a row that opens: its mark, its place, its goal, what runs and waits in it, its version and
  its progress. The first that is neither finished nor paused is open. A paused one says why when it is open.
- **A group** in it opens too, and is open where a task has begun or needs a person. In a group that is not
  finished the tasks that ended are one line, "2 done · 1 dropped", which opens.
- **A task** has a mark with a shape and a name for each state: done, running (**Local machine**), **Needs
  you**, **Paused** (it had begun, and the runner is stopped), waiting for another task, not started, on
  another machine and dropped. [Which is which](../ui.md#the-plan-kept-as-files) is the server's to say. What it
  waits for stands at the end of its row, the first by name and the others behind "+2". A task that exists in this
  factory opens from its row, and a pull request of one that is done opens on the forge.
- **The version** a plan leads to is a tag: full for a major one, half for a minor one, an outline for a
  patch, with the number behind it once the file has it (`released`). Its name is said when it is pointed
  at or its row has the focus of the keyboard, and in words in the last row of the open plan, with how many of
  its groups are tested.
- **A file that cannot be read** stands over the list with its name and the reason; the other plans are shown.

The list follows the plan while it is open. What a person opened or closed stays so until the page is
left or loaded again. On a phone the lanes stand under each other, the place, the bar and the keys are left out, and what stands at the end of a row goes under a long name.
Nothing in the list of plans changes a plan or starts a task. The name of a task the queue has opens
[its window](#a-task-in-full).

### The queue

Once the [queue](../queue.md) holds a task or a lane, it stands over the plans with a column for each lane. A
column has three bands, and the **Backlog** stands under all of them:

- **Now** is what has begun, what needs the person first. Of more than five the first four are shown, and the rest
  behind "2 more running". The name leads to the task's page. Nothing here can be moved.
- **Next** is the task whose turn is next in the lane. The one that gets the next free slot of the factory has a blue edge.
  When a task that has begun waits for a slot and gets that one, the edge is on it, under Now.
- **Later** is the rest, under its features, as in [a draft](#the-drafts). The first two features are open.

At a task the pointer or the keyboard is at, what it needs and what waits for it is lit, in every lane. The name of
a task after "After" leads to its row, and the rest fades until the next press or Escape.

**A task or a feature moves** in its lane, to another one and to the Backlog: by its handle, or with a mouse
by the whole row. A line shows where it would stand, and the card at the pointer names what comes along and why, or says
"Stays where it is". The handle's menu has the same places, with how many come along ("+2"), and Alt with an arrow key is a
step. From a lane the menu moves to the front of another one, out of the Backlog to the end. What comes along is
[the runtime's answer](../queue.md#lanes-the-pool-and-the-backlog). Each move is made at once, says what came along and offers **Undo**.

**Lanes** are added with **New lane**, and a lane's menu pauses, renames, moves and deletes it. Before a lane with
tasks is deleted, the page lists what goes where; **Undo** brings it back. Without the last lane the queue is one list
that can still be ordered, and a new lane takes it over. Five lanes stand beside each other in a window 1280 wide; more scroll sideways.

**Pauses** are of the queue, a lane or a task, each with its own way to resume. The mark is two grey bars, never the yellow of what
needs a person. With the queue or the lane paused, what comes next has a dashed edge. What runs goes on. A task that
failed or was cancelled and is paused has the mark and **Resume** too, which puts it back in the queue. A queue that
[paused by itself](../queue.md#when-starting-does-not-help) says so under its name and names the tasks that failed.

**Check again** stands under a task when [what its details rest on has changed](../queue.md#check-again) since they were
written, with the first two reasons and how many more there are. It is in plain ink, never yellow: the task starts all the same. Only one whose
ticket is on its branch already does not, and its mark says so.

**Slots** stand over the lanes ([what they mean](../queue.md#pauses-and-slots)):

- **The factory's number**, with a step down and up, is a person's to set. It is at least one more than what is reserved.
- **The bar** has a part for each lane, as wide as its share, with the percent where it fits and a cell for each slot: in use,
  free, or dashed when it is lent, which names to whom ("Lent to Main"). A line between two lanes moves slots from one to
  the other, dragged or with the arrow keys. Without lanes the bar is of all tasks.
- **Other work** says "Spare only" until slots are reserved. It opens **Reserve slots**: how many are kept for benchmarks,
  for automations and loops, and for repairs of main, and what that leaves for tasks. They stand at the end of the bar behind a thin
  line, grey when in use.
- **The head of a lane** has its slots, with steps; the other lanes give or take. A lane with none has "Spare only". The only lane has all of
  them and no steps.

The number that was pressed changes at once, the bar once the server has it, and then every number is said to a screen reader.

On a phone the bands stand under each other, each with every lane under its name, and a lane moves up and
down. Whoever may start a task may change the queue ([Acting from the page](../ui.md#acting-from-the-page)). For
anybody else the page only reads.

## The drafts

**Drafts**, at `/<factory>/tasks?tab=drafts`, has the number of [drafts](../queue.md#drafts) in its tab, and a
blue dot while one of them has changes nobody marked as seen. A draft is a row with its name, how
many tasks and features it has, how many need details, what changed and when it was edited, or
that an agent is editing it. Nothing in a draft can start, and nothing on the page offers it.

**Agents write drafts, and the page has no field for a task or its text.** **New draft** copies a prompt to
paste to an agent. So do **Continue with agent** in the menu of a draft, and **Ask agent to change** and **Ask
agent to write them** in the window of a task. A note at the button says that it is copied and goes by itself; where the
browser refuses to copy, it holds the prompt to copy by hand and stays. The words are in
[`prompts.ts`](../../app/src/plans/prompts.ts).

**A draft** opens at `?tab=drafts&draft=<id>`:

- **Its tasks** stand under their features in their order, with a line from a task to the one it waits for.
  What else it waits for is named after "After", and opens. A row has the counts of its criteria and documents, or **Needs details**.
- **What changed** since the draft was last marked as seen is counted over the list and marked on each task:
  new, changed, removed. The marks stay until **Mark as seen**; opening the draft does not take them away.
- **A task or a feature moves** by its handle: dragged, by the menu a press opens, or with Alt and an arrow key.
  The menu leaves out the steps that change nothing and says how many tasks come along ("+2"). A move is
  made at once and offers **Undo**. A task that was removed stays in its place, struck through.
- **Its menu** renames it, copies the prompt to go on with, or deletes it, with **Undo**.
- **Commit** asks for the lane and for its end or its front, and lists where the tasks would sit, as the
  runtime answers it. A queue without lanes asks for no lane. It says when an agent is still editing, when changes were not seen
  and when tasks need details; none of these stops it. Then the tab Plans opens on the new tasks. **Undo**
  stays until it is closed, and is refused once one of them has started.

Whoever may start a task may do this ([Acting from the page](../ui.md#acting-from-the-page)). For anybody else the page only reads.

### A task in full

A task of a draft or of the queue opens in a large window: its request as it was written, its criteria
with their number, its documents, what it waits for and what waits for it, its branch, its ticket once
it is queued, and when it was edited. Once it was begun the window says **Started**, **Landed**, **Failed** or
**Cancelled**, and offers no change, also where its request was never written. **Fill the page** gives it the whole page; on a phone it has the whole screen. The arrows
lead to the task before and after it in its draft or lane, a name under **After** or **Needed by** to that task. A
document opens in the same window, with the way back over it.

A task to [check again](../queue.md#check-again) has every reason over its request, and **Looked at**, which clears the
mark, for whoever may change the queue.

Where a text was changed, the old line stands in red over the new one in green, and **Restore old text**
brings the old one back. **Restore task** brings back a removed one. A task an agent is writing cannot be removed.
What an agent changes while the window is open is shown at once: the window stays open, and what is being
read stays where it is on the screen. An HTML document keeps the version that is read, under **Show new version**: only
the page in the frame knows how far it was read. Closed, the window gives the focus back to the row.

### What these brought to the kit

| Component | For | Not for |
| --- | --- | --- |
| `BigWindow`, `BigWindowTitle` | One thing that is read in full, over the page. It can fill the page, and is the whole screen on a phone. Its content scrolls under its head, and the caller names what gets the focus back | A decision (`Dialog`) |
| `ActionMenu` | What can be done with one thing, at the control that was pressed. Each row does something and closes it. One that does another kind of thing stands under a line (`apart`) | A choice that lasts (`Menu`) |
| `useCopied`, `Copied` | A text to paste elsewhere: says at the button that it is copied and what to do next, and goes by itself. Refused by the browser, it holds the text | A value in a row that is copied as it is (`CopyButton`) |
| `Toast` with `act` | News that can be taken back: one press in the toast | A way to a page |
| `SlotsBar` | Slots split between lanes, with a cell for each and lines that move them | A share of something that is not counted in whole pieces |
| `SlotStepper` | A number of slots with a step down and up | A setting in a row of the settings (`SettingStepper`) |
| `SlotsTable` | Factories with what runs, their slots and a total | Rows to sort or to open (`Table`) |

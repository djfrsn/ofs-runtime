# The control room (`ofs ui`)

A local, read-only web page over the event log of every factory registered in `$OFS_HOME`. It
shows what needs a person, how each factory is doing, and what happened in each task, step by
step. It never answers a gate, cancels, retries or starts anything. For those it shows the
exact command to run in your own terminal.

![Overview](images/ui/overview-light.png)

## Start it

```sh
ofs ui                 # http://127.0.0.1:7419/, opened in your browser
ofs ui --no-open       # print the address only (or set OFS_NO_OPEN=1)
ofs ui --port 0        # any free port
ofs ui --theme my.css  # your own theme (see Themes below)
```

It serves the page from the installed package: React, built from [`ui/`](../ui) into
`dist/ui/app`, at `/`. `npm run build` builds it, installing `ui/`'s own dependencies first when
they are missing, so a git clone or `npm install github:…` builds it on `npm install`. The page
only reads: every action is a command it shows for you to run (see Security model). It needs no
network and loads nothing from another site. If port 7419 is taken, it stops and says to choose another with
`--port`. Ctrl-C stops it.

The page stays live: a new event in any factory shows within about a second, with no reload. The
header badge says what it is about in its own text — **event feed: live** — so it is never read as
"a runtime process is running", which is a different fact and is on the overview (decision 192).
If the stream stops (the server stopped, the laptop slept), it says
**event feed: not live since HH:MM:SS · retrying**, and the page reconnects on its own.

The views that show **open gates** (the overview, the inbox and a task page) also read their gates
again every minute. A gate carries one thing the log does not decide — whether the note on it is
stale, which the server works out from its own clock when it reads ([`cli.md`](cli.md#ofs-gate-note-gate-id---text-text---as-delegate---json-ofs-gate-note-gate-id---clear---as-delegate---json))
— and a gate nobody touches sends no event at all, so there would be nothing to follow.

The document title carries what needs a person while that is above zero: `(3) Inbox · ofs control
room`. It counts the same things the overview's **Needs you** does (open gates and failed tasks)
and follows the event stream, so a window in the background still says that something is waiting.

## The new control room (`--next`)

```sh
ofs ui --next          # the new page, on the same port and with the same rules
```

A new page is being built beside this one, slice by slice ([the plan](design/ui-transition.md)).
So far it has the frame, a sidebar and a top bar, the Dashboard, and the Metrics of a factory. A toast names
the task of a gate that opens, or says how many opened together. The other pages are empty: each says
where `ofs ui` has what will be there, and Factory settings, which `ofs ui` does not have, that a
factory's settings are in its files. It changes nothing; to start the runner it shows the command.

**The sidebar** has the Dashboard at its top, with a button that collapses it, then one group for
every registered factory, in the registry's order. The head of a group has the factory's icon with a
mark of its state, its name, and at its end what needs saying: how many of its gates wait, else
"Can't run here", how many errors its files have, or "Can't be shown" for one whose state cannot be
read. Under the head is the branch its files are read from ("Viewing main"; "Viewing its folder"
outside git) and its pages: Tasks with the number of its tasks that wait for a person, Blueprint,
Self-improvement with the number of proposals to answer (of the factory you are in), Benchmarks,
Metrics, the views of plugins (each with a plug at its end), and Factory settings. One group is open
at a time: the factory you are in. A click on another head opens that group and closes the open one,
and a click on the open head closes it. On the Dashboard, which is of no one factory, the group that
was open last stays open, which the browser keeps until its tab is closed; at first it is the
factory of the address. Under the factories, **Recents** lists up to four tasks with their factory
and age. No record says which tasks a person opened, so these are the tasks that changed last, in
any factory. The mark before each is its state: an amber square for one that waits for a person, a
blue dot for one that runs or waits to try again, a red cross for one that failed, a green dot for
one that completed, and a grey dot for one that is queued or cancelled.
At the foot is the first letter and the name of who is here: the actor name the runtime
would record for this machine (`OFS_ACTOR`, else the machine config, else the operating system's
user). Collapsed, the sidebar is a rail with an icon for the Dashboard and one for each factory.

**The top bar** says the factory and the page, or the page alone on the Dashboard; then whether a
runner is online, which opens what that means and the command that starts one; then the runtime's
version. While the page does not hear of changes it says so there ("Paused since 10:42 · retrying").

**Drawn and not built yet.** These are where the design has them, greyed, with the tooltip "Not
built yet", and lead nowhere: the search beside the Dashboard, and in every factory Workers,
Automations, Scorers and Factory definition.

The frame reads two routes of its own besides `/api/overview`, both only after the overview has
answered, so nothing new is asked before the frame is drawn: `GET /api/frame` (the version, the
actor name and the recent tasks; about a millisecond) and `GET /api/frame/factories` (for each
registered factory its branch, the number of errors in its files and whether this machine can run
it). The second loads every factory's files: with six registered copies of this repository's own
factory it took 108 ms the first time and 17 to 21 ms after. The page asks for it when it opens,
when its stream connects or a factory becomes readable, and otherwise every five minutes.

The first page that is built is the **Dashboard**; [New task](#new-task) is built too. From top to bottom it has:

- **Its title**, with a button **Add a factory** that shows the command to register one.
- **The runner**: whether one is alive (a green dot with a faint ring while it is), a pip for each slot
  (none over 8; blue when in use, an empty outline when free), how many slots are in use and how many
  tasks are queued. **Change** shows how to open the config file, where
  `limits.parallelRuns` sets how many tasks run at once. A second line says how many tasks wait to be
  run again and hold no slot ("2 more tasks wait to be run again and hold no slot."), when there are
  any, or, when no runner is alive, how to start it; at its end it says whether the page is live
  ("Live · updated just now"), which the top bar says only while it is not.
- **Inbox**, with how many wait, across every factory: a row for each open gate, failed task and held
  task, newest first. A row begins with the mark of its state: a yellow square for a task that waits
  on you, a lock on a tile for a held one, a red cross for a failed one. Then it has the task's name
  alone (its ticket key when it has no name, the first line of its request when it has neither; the
  name, the key and the id are the title of the name), and its state in words, without a second mark:
  **Waiting on you**, **Held**, or **Failed at** with the stage's name (**Failed** alone when the task
  started no stage), with what it waits for as the title. After the state stand the stage of a gate or
  of a held task, and a small chip that says how the task was started: **Manual** for a person's or an
  agent's `ofs run` or `start_task`, or the name of the automation whose poll trigger started it, with
  the item's key in its title. Last are the factory and how long ago it began to wait. The row leads to
  the task. A row has no read state, and cannot be archived or dismissed. A long list scrolls in place.
  While the pointer or the keyboard is in the list, or at a link or a button of the factories under
  it, rows that come or go wait until it leaves. With no row it says "Nothing waiting on you".
- **Factories**: a card over the full width for each, one under the other, in the order the server
  gives them. A factory that something stops has its card in that same place, and keeps it when it can
  work again. The card of one that can work begins with a tinted tile with the factory
  icon; the hue is one of six, chosen by the factory's id as its icon in the sidebar chooses it, so a
  factory has one hue in both places. No picture can be given to a factory. Then come its repositories, links to its Blueprint, its
  tasks and its metrics, and how many of its tasks are in each state, zeros too, each after a small
  square in the state's colour: **Waiting on you**, **Running**, **Queued** (a hollow square),
  **Blocked**, **Held**, **Failed** and **Completed · 7 days**. The runtime has no blocked state yet,
  so **Blocked** is drawn switched off, with a dash for its count and the tooltip "Not built yet".
  **Retrying** (tasks between two tries) and **At an answered gate** (tasks whose gate is answered and
  that no runner has taken yet) are not in the design: each is left out while its count is zero and
  stands after the others when it is not. Cancelled tasks, and those completed longer ago, are not
  counted there. Under a faint line are its cost today and in 7 days. "≥" before a cost says that some
  turns reported none, and then a small note with an info icon says so in words.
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

At 1332 pixels wide the content is 995 wide and starts 34 from the sidebar, after the hairline at
the sidebar's edge. The runner's card is 69
high, the Inbox with three rows 203 and a row of it 50, a wide card 142, the card of a factory that
cannot run 156 with a banner of 44 (its arrow has a place a hand can press), and the card of one whose
files do not validate 143 with a banner of 32. The runner's card and the Inbox are 16 apart, and the
cards of the factories 12. Under 900 pixels what stands beside a task's name goes under it.

Some of what the design has there cannot work yet. It is drawn where it belongs, switched off, with the
tooltip "Not built yet":

| Control | Where | What it will do |
| --- | --- | --- |
| **Review gate** | A row of the Inbox with an open gate | Answer the gate |
| **Review change** | A row with a held task | Accept what the task waits for |
| **Retry** | A row with a failed task | Try the task again |
| **Blocked** | The counts of a factory's card | How many of its tasks something outside the factory blocks |

For the row and the card of a factory that something stops the overview says four things more, each optional, so that an older
server's answer is still read: `stage` of a failed and of a held task (the stage it last started),
`startedBy` of every task that waits (`{ kind: "manual" }` or `{ kind: "trigger", automation, key }`),
and `lastTaskAt` of a factory. Where one is absent its chip, or that part of the line, is left out.

Four things of the design are not there, or not as the design has them:

- The chip of a task that an issue started. The runtime records the poll trigger that started a task
  and the key of its item, not what kind of thing the item is, so such a task has the automation's
  name.
- A picture of the factory in its tile. A factory has none.
- The words of the line under the runner. The design says that tasks wait on CI or on a review; the
  overview says how many tasks of each factory wait to be run again (`waiting_retry`), which is what
  holds no slot, and not what each waits for. The line says that, and is absent when there are none.
- A link from each count of a factory's card to its tasks in that state.

### Tasks

The second page is **Tasks**, at `/<factory>/tasks`: every task of one factory as a list. It asks the
server one thing, `/api/tasks?factory=<id>`, and counts, narrows and orders the answer itself, so a
tab, a filter or a letter typed asks for nothing. From top to bottom it has:

- **Its title**, and beside it **New task**, which shows the command that starts one
  (`ofs run "what to do" --factory <name>`).
- **Tabs by state**: **All tasks**, then **Waiting on you**, **Running**, **Queued**, **Held**,
  **Complete**, **Failed** and **Cancelled**. Those of what is under way or waits, and **Failed**, say
  how many they hold, whatever else narrows the list. Every task is under one of them: a held task is
  under **Held** whatever its status, until it has ended, and one that waits to be run again
  (`waiting_retry`) is under **Running**. The arrow keys go from tab to tab.
- **The bar**: a search that narrows the list as it is typed (it looks through the name, the ticket
  key, the first line of the request, the id, the stage and the state), **Stage**, **Trigger**
  (**Manual**, or the automation whose poll trigger started the task), and at the far end **Sort**:
  **Newest** (when the task was created), **Oldest**, **Last finished**, **Highest cost**.
- **The list**: a row for each task, a link to the task. It begins with the mark of its state, then the
  task's name (its ticket key when it has no name, the first line of its request when it has neither;
  the name, the key and the id are the title of the name). At the end of the row stand, where they
  apply: how often it was sent back, its state in words (**Waiting on you**, **Held**, **Waiting to run
  again**, **Queued**, **Failed at** with the stage, **Cancelled**, and **No runner** for a task that
  was running when the runner stopped), its stage, the chip that says how it was started, its cost and
  how long ago it was created. A task that is running or complete has no words: its mark says it. "≥"
  before a cost says that some turns reported none, "~" that the runtime estimated it, and a dash that
  nobody reported one; it is never shown as $0.00.
- **The resolved mark**: a failed or cancelled task that a person finished by hand (`ofs resolve`)
  keeps its mark and its tab, and says **Resolved** in green, with the first seven characters of the
  commit where its stage would stand; who resolved it and the note are the title.

The tab, the filters, the search and the order are kept in the address (`status`, `stage`, `trigger`,
`q`, `sort`, and `ids` for the tasks a link from elsewhere chose), so a reload, a link and the way back
show the same list; these are the names the page of `ofs ui` uses, and its links lead here. A letter
typed replaces the address and leaves one way back. While the pointer or the keyboard is at the list,
or at the tabs, no row comes, goes or changes its place and no count of a tab changes; the bar says
how many rows wait, and they are shown when the reader leaves. What the reader asks for (a tab, a filter, a search) is shown at once. A row's own
words are always current.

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
past the content at each side; a row is 47 high, and they are 2 apart.
The picture of a factory with no task is 320 wide between its edges, 80 under the tabs.

What the design has there and the control room cannot do yet is drawn where it belongs, switched off,
with the tooltip "Not built yet":

| Control | Where | What it will do |
| --- | --- | --- |
| **Blocked** | The tabs | Tasks something outside the factory blocks. The runtime has no such state |
| **Archived** | The tabs | Tasks put away. A task cannot be archived |
| **Background tasks** | The tabs | Tasks the runtime starts for itself. It starts none |
| **Tests** | The tabs | Tasks that only test. The runtime does not tell them apart |
| **Worker** | The bar | Narrow the list by the machine that ran the task. One runner on one machine runs them all |
| **Board** | The bar, beside **List** | The tasks as columns by state |
| **Gate history** | Beside the title | Every gate that was answered. No read of the server lists them |
| **Take the blueprint tour** | A factory with no task | A walk through the Blueprint, which is not built |

For the row the answer of `/api/tasks` says two things more, each optional, so that an older server's
answer is still read: `startedBy` of a task (`{ kind: "manual" }` or
`{ kind: "trigger", automation, key }`), and `failureReason` of a failed one. Where `startedBy` is
absent the chip is left out.

These things of the design are not there, or not as the design has them:

- The first tab is **All tasks**, not "My runs": the control room knows one actor, so there is no
  list of anybody else's tasks to set it apart from.
- The key hint "/" in the search. "/" opens the frame's own search, and one key cannot do both.
- The words **Waiting on CI**, **Review round 2**, **Merge conflict** and **PR #132 open** beside a
  task. The list's answer says the task's status and stage, not what a stage waits for, and nothing
  about a pull request.
- The chips **Git hook**, **Automation** and **Agent session · Claude Code**. The runtime records
  whether a poll trigger started a task and which; everything else is **Manual**.
- A row for a blocked task, with its red triangle: there is no such state.
- The order of the design's rows, which follows no one rule. The list is ordered by what **Sort** says.
- The card over the list that says "1 requires human review". It belongs to the frame, which names a
  gate that opens in a toast.
- A row with no stage beside its name is 47 high like every other, where the design has it 46: a
  task that gets a stage then moves no row under it.
- The numerals of a tab's count are of one width, as the design language asks of a number that
  changes in place, so a count of 1 is 2.8 pixels wider than the design draws it. A count that comes,
  goes or gets another digit moves the tabs after it; while the pointer or the keyboard is at the
  tabs or at the list, the counts wait with the rows.
- The line under the title is "Tasks executed on this machine by the local runner." alone. The
  design goes on "Other machines keep their own history." and wraps into two lines; the owner
  decided against the second sentence, so the line is one, and everything under it stands 19 pixels
  higher than in the design.

The address of the old page's board (`view=board`) and its filter by factory (`factory=`) are read as
the list of the factory in the address.

### The page of a task

`/<factory>/tasks/<task>` is the page of one task. It has no title of the frame's: the task's name is
its heading. It reads the task (`/api/task/<id>`) and the map of the task's factory
(`/api/factory/<id>`), is drawn when both have answered, and is read again at every event of the
task; what arrives moves nothing. It has two columns, the left one 667 wide and the right one 300 in a
window of 1332, 28 apart while the task runs or waits at a gate and 32 apart otherwise, as the
design's boards have them.

On the left, from top to bottom:

- **The way back** to the tasks, and under it **the task's name** (its name; the first line of its
  request when it has none; all it is known by is the title of the name).
- **Its state** as a pill (**Waiting on you**, **Running**, **Starting** while a runner has taken
  it and no stage has begun, **Held**, **Failed**, **Completed**, **Queued**, **Cancelled**,
  **Waiting to run again**), a pill **Resolved** when a person marked it so, the chip that says how
  it was started, as on the Dashboard, and in words who started it and how long ago.
- **The request**, in a bubble; of a queued task that an automation started, in a card that names
  the automation and what it asked about.
- **What happened, stage by stage**: for each visit of a stage a line "Worked for 4m 2s", the stage
  with what became of it ("Completed in 4m 2s", "Running for 8m", "Failed after 22m", "Visit 2 · …"),
  and under it the worker that ran it with what the worker said it did (the summary of its accepted
  output; what it ran on, its turns, its checks and its cost are the line's title, and the line
  itself where there is no summary). A stage has the icon and the tint of its kind, by its name:
  triage and review, spec (also plan, design), implement (also build, fix), security; any other has
  a cube on a grey tile. Where a visit took more than one attempt, or its one attempt did not end
  well, each attempt has a line in place of the worker's: its number, how it ended (**Accepted**,
  **Check failed** with the command and its exit code, **Output rejected** with the reason, **Turn
  cut** with the limit and the last activity), and how long it took. A gate
  that was answered is a row in its place: its name, the answer, who gave it and how long it waited. A
  gate that waits is a card in its place: what it asks, what the stage gave it (as Markdown), a note of
  whoever is looking at it, and **Your answer**. What holds the task is a card too. Then come how the
  task ended (the reason of a failure, "Cancelled", and a card **Marked resolved** with who, when,
  the commit and the note), and the stages of the blueprint it has not started. A queued task has a
  card "Nothing has run yet" instead, and one that is starting a card with the stage it starts at
  and the stages ahead, each with its description from the factory's file. A completed task has one line over the list: how long it took,
  and how many stages, gates and workers.
- **The place of a reply** to the worker, switched off; before the first stage has begun, one line
  that says a reply can be written then.

A queued task whose machine has no runner alive has a strip over the page that says so, with
**Start runner**: a popover with `ofs start`.

On the right: a card of **facts** (status, who started it, the stage under its scopes, the attempt
under way or the attempts of the last visit, and the visits, with their limits, the gates that were
answered while the task runs, who resolved it and the commit they named, the worker and its model, the branch, the pull request, the digest
of the factory's files with "changed since" when they changed, the cost, when it started and ended),
and **the path through the blueprint**: every stage and gate in the blueprint's order, nested scopes
indented, with a green dot for what is passed, a yellow square with a ring where the task waits or is
held, a blue one where it runs, a red one where it failed, and a hollow one for what is ahead. When
the factory's files cannot be read or do not validate the path says "Not available", and the stages
that are not started are left out.

A task that failed or was cancelled has a notice over both columns: where it stopped ("Failed at
unit-tests after 3 of 3 attempts"), why, and on which branch its commits stay. Its actions stand in
the design's order, under the words where they do not fit beside them: **Cancel task** and **Send
back to** the stage before (both switched off), **Mark resolved**, and **Retry from** the stage. A
cancelled task has **Retry from** alone, as its board has. The pill of a failed task has a round
dot, as the board has, and not the kit's square; so has the pill of one that runs or starts, in blue. A
person's retrying is a command, so it shows the command to copy. A task that was marked resolved has
one notice instead: who resolved it and when, where the work is, the note, and that its end stays in
its log.

In the top bar the page says where the reader is: the factory, **Tasks** (the way back), and the
task's name. The window's title begins with the task's name too. A row of the Tasks list opens this
page. It is a page of its own in `registry.ts` (`of: "task"` beside the list's entry), and gives
the steps through `crumbs`, as the page of a proposal does; the frame asks for them at every
drawing of the page, so they may read the task's name.

The page reads neither the task's `workspace` nor a repository's folder, so it is the same over
the answer that names them by whole paths and the one that names them from the runtime's home.

**The page changes nothing.** Where the design has a form that is sent, a PIN or an unlock step, the
page has the command to copy instead (the owner dropped the PIN):

| In the design | On the page |
| --- | --- |
| The answer of a gate, with its PIN | The design's form, marked **Read only**: **Your answer** with one card for each of the gate's answers, **Note to** the stage's worker, and the row **Send back to…** and **Answer**, both switched off. Directly under that row is the command for the answer that is chosen, with the note as its text (`ofs answer <gate> <answer> --text '<note>'`, quoted for a shell), and why the page shows a command. A gate that takes any words has no cards |
| **Retry from** a stage | A popover with `ofs retry <task>` |
| **Mark resolved** | A form that opens under the notice: a commit and a note are typed, and the command is written as they are (`ofs resolve <task> --commit <sha> --note '<note>'`, quoted for a shell). Nothing is sent |
| **Continue on the new definition** | A popover with `ofs accept <task>` |
| **Cancel task** (of a held task) | A popover with `ofs cancel <task>` |

What the design has and the control room cannot do yet is drawn where it belongs, switched off, with
the tooltip "Not built yet":

| Control | Where | What it will do |
| --- | --- | --- |
| The pencil | After the task's name | Rename the task |
| **Worked for …** | Over each stage | Open what the worker did in that visit (the stage's own page) |
| **Launched 1 worker** | Under each stage | Open the stage and its attempts |
| **Artifacts** | The first tab of the card of facts | The pull request, the documents, the screenshots, the commits and the changed files |
| **Open full output** | A gate that waits | All of what the stage gave the gate |
| **Send back to…** | The notice of a failed task, and the end of a gate's form | Send the task back to an earlier stage |
| **Answer** | The end of a gate's form | Answer the gate from the page |
| **Cancel task** | The notice of a failed task | The design has it; `ofs cancel` takes only a task that has not ended |
| **Show output** | Under an attempt that did not end well | The output of the check or the turn. The task's answer does not carry it |
| **Open on GitHub** | The notice of a resolved task | Open the commit. It is a link where the task has a pull request |
| **Queue** | The facts of a queued task | Its place among the queued tasks, which the task's answer does not say |
| **Keep the old definition for this task** | The card of a held task | Go on under the files the task started with |
| **View changes** | The card of a held task | What changed in the factory's files |
| The reply, its history, its file and its send button | Under what happened | Write to the worker |
| **Scorers**, **Summary** | A completed task | Each is a card that says "Not built yet" |

What the design has and the page leaves out, because the runtime has no such data, and nothing is
made up for it:

- **Blocked**: a task that something outside the factory blocks. The runtime has no such state.
- **The assessment of a gate** (what an autonomy policy would have answered, and why).
- **The description of each answer of a gate** ("spec starts with the scope as proposed"), and the
  chips under what the stage gave ("Risk: low", "3 files"). A gate has the names of its answers only.
- **The output of an attempt, and the sentence after its exit code** ("2 high vulnerabilities").
  The log keeps the output as a file of its own, which the task's answer does not carry.
- **What a worker is doing now** ("Turn 3 · read …") under a stage that runs.
- **The gates in the list of a starting task**, and "1 ahead" in the pill of a queued one.
- **The files that changed in a held task's factory**, and the commit they changed at. A hold has the
  two digests only.
- **Commits and changed lines.** The task's answer has neither.

Owed to the design, and not built yet:

- **The narrow window** (the design's board `NarrowRun`): there the facts are a panel over the
  page that a button in the head opens and closes. At 1024 the frame's sidebar is a rail and both
  columns stand, and where the window has no room for both the right one goes under the left one.
- **The sizes of the form that marks a task resolved** (the board `ResolveReadOnly`): the form has
  the board's fields and order, and not yet its measures.
- **The Evidence and Documents views** (the boards `RunEvidence` and `RunReview`): under the head
  stands the design's row of tabs, **Timeline** chosen, and **Evidence** and **Documents** switched
  off with "Not built yet" and no counts. The row is the kit's `Tabs`, whose type is 14 pixels with 16
  between tabs where the boards have 13.5 and 22: the kit has no size for it that leaves other
  pages as they are. Evidence is where the design lists the acceptance
  criteria (the list in force with its ids, the proofs, which criterion each proves, "3 of 3
  proven"); the page reads no criteria until that view is built, and `GET /api/task/<id>` of the
  new server carries neither `criteria` nor `criteriaHistory`.
- **The history of a criterion** (when it was added, changed or removed, at which gate and by
  whom): the task's record has it (`criteriaHistory`), and no board draws it yet.

Three places take what a plugin gives (docs/design/contributions.md), and are empty until a plugin
host gives something: rows of what happened (a plugin's observation is a row at its own time, marked
with the plugin's name), one line under the task's state for each view's summary, and a panel under
what happened for each view. Views are drawn by the one renderer of views.

For this page the task's answer says two things more, both optional, so that an older server's answer
is still read: `answeredGates` (the gates that were answered, in the order they opened, as the Inbox
gives an answered gate) and `startedBy` (as in the overview). Each visit of a stage may say its
`attempts`: for each its number, when it began and ended, how it ended (`accepted`, `check-failed`,
`rejected`, `cut`), and what the log says of that end (the check and its exit code, the reason, the
limit and the last activity, the summary of the accepted output).
### Metrics

**Metrics** of a factory (`/<factory>/metrics`) has the tab **Reliability**, laid out as the design's
board of it: how the factory's tasks ended and what they needed. It reads `GET /api/numbers` once.

- **Beside the title** are a button that says what the page is, and **Arrange**, which is not built.
- **The tabs** are Spend, Efficiency, Scorers, Autonomy and Reliability, in the board's order. Only
  Reliability is built; the others are drawn switched off, with the tooltip "Not built yet". They are
  tabs under the title, where the board has chips beside it.
- **The filters**, in one row: Repo, Automation and Worker, and at the end of the row the range
  (Today, Last 7 days, Last 30 days, Last 90 days where the page opens, All time). Worker narrows
  every number to the tasks whose last stage turn ran on that worker; Repo and Automation are drawn
  switched off. The range, the worker, the split and the tab are kept in the address
  (`?range=30d&worker=reviewer&split=model`), so a reload, a link and Back keep them.
- **Four numbers**, each on a card: Tasks finished (with how many failed and were cancelled), Median
  time to completion (with the 90th percentile), Done autonomously (with "29 of 39 completed
  tasks") and Interventions per task. Under each value is its change against the period before,
  with an arrow: a count by its percentage ("↑ 17% vs previous 90 days"), a time by the time
  between, a share by its points, a rate by the difference. Green is a change for the better and
  red one for the worse, and the arrow and the words "up" and "down" say the direction without the
  colour. A count that had none before is "new", with no percentage; a value that did not move, or
  one that was not recorded in either period, has a dash; all time has no period before it and no
  such line. The icon after the label says what the number means and what it was in the period
  before. Tasks finished is a link to the factory's Tasks page narrowed to exactly those tasks
  (`/<factory>/tasks?ids=…`), as is every underlined count below.
- **Finished tasks**: one bar of the completed, failed and cancelled, and each count with its
  share. **Time to completion**: the median and the 90th percentile of the completed tasks.
- **Human interventions**: gate answers by a person and by a script, kickbacks, retries and cancels,
  each with its count and its mean for each finished task. **Rework by stage**: a bar for each stage
  that was visited more than once.
- **Failed checks by name**: a bar for each check, counted once for each task.
  **Permission denials**: each kind of refused request with its count and its tasks, and behind a row
  that opens up to three of the requests as they were asked; the first row is open.
- **Tasks by adapter**: a table of the tasks by adapter, worker or model, or of all in one row
  (None), chosen from the keys beside the heading, with a small bar of how each group's tasks ended.

A range in which nothing finished shows no number: it says so, how many tasks have finished in the
factory in all, and offers the next wider range that has one as a button. A factory in which nothing
has finished shows the command that starts a task, and one whose state cannot be read says why.

What `GET /api/numbers` gained for the page, each optional in the answer so that the page reads an
older server:

| Field | What it is |
| --- | --- |
| `range=90d` | The last 90 days |
| `previous` (`from`, `to`, `tasks`, `total`, `denials`) | The same report over the period before: as many whole calendar days as the range, ending where the range starts. Absent for all time |
| `worker=<name>` in the request, `worker` in the answer | Only the tasks whose last stage turn ran on that worker, in the range and in the period before |
| `workers` | The names of the workers the factory's tasks ran on, whatever the range and before `worker` narrows them: what the filter offers. Without it the filter is off |

Two of the numbers are put together in the page from what the server sends: Tasks finished is the
server's count of tasks in the range, and Interventions per task is the sum of its four means (gate
answers, kickbacks, retries, cancels). The percentages and differences of the change are computed in
the page too, from the value and the value before.

The measures, cards and tabs come from a registry in the page ([`measures.ts`](../app/src/pages/metrics/measures.ts)):
a measure has an id, a label, a unit, where its value is read and which direction is better; a card
has a kind and a width; a tab is its numbers and its rows of cards. A tab without cards is drawn as
not built.

Drawn and not built yet, or not as the board has them:

| What | Why |
| --- | --- |
| **Spend**, **Efficiency**, **Scorers**, **Autonomy** tabs | Each is drawn switched off. Every card of the Efficiency board is for each merged pull request (its cost, how many for $1,000, agent hours, by week, by automation, by worker, the most expensive ones with tokens, tools and compute): the numbers read has the cost of the completed tasks, and no pull request, no week and no automation. Spend, Scorers and Autonomy need series and records it does not have either |
| **Productivity** tab | It comes from a plugin; with none enabled the board has no such tab, and it is not drawn |
| Tabs as chips beside the title | They are the kit's underline tabs under the title |
| **Arrange** | The cards cannot be moved or hidden. Drawn switched off |
| **Repo** and **Automation** filters | A task's record has no repository apart from its factory's, and there are no automations. Drawn switched off, saying "All" |
| "Show the 19 slowest" | The numbers read names no tasks by their time. Drawn as "Show the slowest", switched off |
| The stage after a failed check's name ("npm test · implement"), and "7 tasks at security-check" | A failed check is counted by its name only. The row has the name; the link is drawn as "Tasks by stage", switched off |
| The change line on the cards | The Reliability board has none; the board's other tabs have it, and it was asked for here. It is drawn as on those tabs |
| The card "Tasks that finished" | It is named "Finished tasks": the owner's departure from the board's words |
| The number "Done with no extra help" | It is named "Done autonomously": the owner's departure from the board's words |
| "Counted once per task, whether or not a retry passed", under Failed checks by name | It says "Counted once per task": the owner's departure from the board's words |
| "Every number opens the tasks behind it" | Only a count does, so the line under the cards says "An underlined count opens the tasks behind it" |
| Where the Tasks page came from ("7 tasks behind: failed checks", "Back to Reliability") | A count leads to the Tasks page narrowed by `?ids=`; that page does not yet say which number it came from or lead back |
| The words under the split's card | The board says the adapter of the implement stage; the runtime counts a task by its last stage turn, and the card says that |
| The tasks behind a time, a share or a rate | Only a count is a link; a median has no list of tasks |
| A link from a number with a great many tasks | An address longer than 6,000 characters is not written, since a reload of it would be refused; the count then stands without a link |
| Failed tasks resolved by hand, rejected outputs, the cost of the completed tasks, what each table's number means, the days a range covers, whether the page is live | The runtime has them and the board has no place for them, so they are off this page; `ofs ui` shows them under Numbers |
| Numbers by day | The numbers read has no series over time, and the Reliability board draws none |
| The numbers of every factory together | The design's Metrics is of one factory; `ofs ui` still has the scope of all |

At 1440 pixels wide the content is 1103 wide and starts 34 from the sidebar; the cards are 16 apart,
the four numbers 264 wide each, and a card has 24 inside.

### Self-improvement

The page of one factory at `/<factory>/improvement`, built to the owner's boards: what waits for an
answer, what is done, and what repeats in the factory's log. It reads what **Improve** of `ofs ui`
reads (`GET /api/improve` and, for one proposal, `GET /api/improve/proposal/<id>`) and changes
nothing. The page draws its own head: its title, what the loop does today, and under that a line
of what is so of it (a person starts each proposal; how many signals were counted). Beside the
title are **Settings**, which is off, and **Run now**, which opens a dialog: the patterns that are
candidates without a proposal, a checkbox for `--include-unvalidated`, a field for one task
(`--task`), and the command that starts a proposal as chosen
(`ofs improve --pattern <id> --factory <name>`). The dialog starts nothing itself.

In the wide column:

- **To review**, with how many: the proposals a person has not merged or dismissed, newest first.
  A row has a tile for its kind, the first sentence of what the proposal says (its pattern's label
  when it said nothing) as the link to its page, its state in words, under it the kind (**Factory**:
  a change to the factory's files, the one kind there is), how many signals of how many tasks stand
  behind it and its pattern, then where its change is kept and how long ago it was started; at the
  end **Review** leads to its page. Ten rows are shown, and a button shows all of them.
- **In flight**, which is off: the runtime starts no task for a proposal, so none is under way.
- **Done**, closed until it is opened: the proposals that are merged, dismissed or refused.

Beside them:

- **Next proposals**: each pattern of the log with where it was seen, its kind, a bar of its
  signals against the threshold, the tasks against theirs, and what follows from it (a candidate
  that Run now starts; nothing to start because a proposal waits; under the threshold). Over the
  rows is the rule that makes a pattern a candidate, under them what was not counted and why. Five
  are shown, and a button shows all.
- **What the loop costs**: the costs the records of this factory's proposals report, added up; a
  record without a cost makes the sum a lower bound, and the row says so. Reading the log costs
  nothing. The cost of benchmarks is recorded nowhere, and its row is off.

A proposal has a page of its own at `/<factory>/improvement/<proposal>`, so it can be sent to
somebody; the top bar names the page and the proposal, and the page begins with the way back.
Under its title are its state, its kind, who started it and how (at a terminal or not) and when,
and what it is made from. In the wide column: **What it found** (for a refused proposal, what the
runtime refused, turn by turn), **Changes** (each file with why and what it is expected to
prevent), **Signals** (each leads to its event in the timeline of its task), **Diff** (the text
when the record has it, else one line and the command that prints it, `ofs improve diff`) and
**Compare on the benchmark** (one line and the command `ofs improve compare`, which is the
reader's to start). Beside them **Your answer**, which is read only: for
an open proposal **Approve** says that the runtime merges nothing and names `ofs improve diff` and the branch to merge with git, **Send back** is off, and **Reject** gives the command that
dismisses it; a proposal that is answered says what became of it. Under it is what the record
says: the proposal, its pattern, the worker and model of its session, its branch and repository
or its patch file, when it was started and what it cost. What an agent wrote is drawn as text.
No folder of the machine the runtime is on is shown, and the server sends none: the repository
and a patch file go by their names, and both commands name the proposal alone and work from any
folder.

While the pointer or the keyboard is in a list, rows that come or go wait until it leaves, and the
page says how many changes wait. A number that changes moves nothing. At 1440 wide the cards
begin 24 under the head, the wide column and the cards beside it are 24 apart and those are 300
wide; a row is 98 from the next with a tile of 32 and a button of 32, the title of a card is 15
pixels, and the choices of an answer are 30 high on a track of 38.

Drawn switched off, with the tooltip "Not built yet" or the words "Not built yet":

| Control | Where | What it will do |
| --- | --- | --- |
| **Settings** | Beside the title | Change the thresholds and the schedule of the loop |
| **Schedule** | The line under what the page is about | Say when the loop checks by itself: the runtime has no schedule, a person starts each proposal |
| **Start the proposal** | The dialog of Run now | Start it from the page; today the dialog gives the command |
| **In flight**, **Open the task** | The wide column | The task that makes a proposal's change: the runtime starts none |
| **Benchmarks** | What the loop costs | What comparing proposals on the benchmark has cost |
| **Send back** | A proposal, under "Your answer" | Return it to the loop with a note |

A row of `GET /api/improve` has one field more than `ofs ui` reads: `evidence`,
`{ signals, tasks }`, how many events and how many different tasks the proposal's changes name. It
is optional, so an older server's answer is still read; without it the line has the pattern alone.

Not there, because the runtime does not have it. From the board of the page: a schedule, with its
last check and how many tasks it started today, and the state of the page while the runner is
stopped (a proposal's session does not go through the runner, so the board's sentence would not
be true); proposals of other kinds than a change to the factory's files (the local machine, the
code of a repository); a scorer's verdict on each failed task, whether a scorer is validated, and
the mark of thin evidence; a task that carries out a proposal, and so its stage and the link to
it; the costs of judging and of improvement tasks over thirty days. From the boards of a
proposal: approving in the page, with or without a PIN (the page only reads, and says so where
the board has a lock); the request for a task that an approval would start; the comparison on
past tasks, applying a change and what was applied; a request to the product and a note about the
machine. What the page shows in their place is said above. Removed with this page's earlier form:
the Patterns card with a row that opened to a pattern's counts and the members of a roll-up (the
patterns are the meters beside the page now), the Settings card (the thresholds are in the rule
over the meters), and a proposal opened in place (`?proposal=`, `?pattern=`).

### Blueprint

The second page is the **Blueprint** of one factory (`/<factory>/blueprint`): the factory's stages
as a drawing, and beside it a panel about what is chosen. It reads the factory's files as the runtime
reads them (`GET /api/factory/<id>`) and changes nothing.

- **The drawing** fills the page area, on the canvas. A task goes from top to bottom: **Start**, each
  stage as a box with its icon on a tile, its name and how many tasks entered it, **End**. The
  blueprint's own Start says under its name who orchestrates the whole. A stage that holds other
  stages (a scope) is a card around them, with its name and how many stages it holds on its upper
  edge and the worker that orchestrates it on its lower one; inside it the scope has a Start and an
  End of its own. A human gate is a pill in the yellow of what waits on a person, with a dashed line
  and the words "Human gate", under its stage and joined to it by a line that cannot be chosen; what
  leaves the stage leaves from its last gate. A transition is a line with an arrow. One that leads
  back (a rework loop) runs up the right side, and one that skips stages down the left side, each in
  a lane of its own. A stage's icon and its tint are the ones its factory's file names
  (`x-ofs.ui: { icon, tint }` on the stage, and on a gate; the names are in
  [architecture.md](architecture.md#stage-icons-and-tints)), each key by itself. What the file
  leaves out follows the stage's name (triage and review, spec, implement, security; any other is a
  plain cube), and so does a name the control room does not have, with `ofs validate`'s warning
  among the panel's **Problems**. The tint says nothing by itself. Long names are cut, with the
  whole name as the title. Under the canvas at its lower left a line says that the page changes
  nothing.
- **Where the tasks are** is asked for after the drawing is there (`/api/factory/<id>/live`): each
  stage then says how many tasks entered it ("12 tasks": a task that came back counts once; the
  read gives it as `tasks` beside `entries`, which counts every visit), and has a mark at its corner
  while a task is at it: a blue dot, or a yellow square when one waits on a person there. The places
  are reserved, so nothing moves when the answer comes. If it cannot be read, the boxes stay without
  a count.
- **Choosing**: a press on a box, a card or a line, or Enter or Space on a box that has the focus,
  chooses it; the address then ends in `?at=<what>`, so Back returns to what was chosen before and a
  link can be sent. Escape, or a press on the canvas, lets go of it. A transition is chosen by the
  keyboard from the lists of the panel. While a transition is chosen its way is blue, through the
  gates it passes, the card of its scope has a dark edge, and everything else is fainter (at once,
  with nothing moving); what is fainter can still be chosen.
- **The panel** is 439 pixels wide, a card at the right. Its lists fold; each has its name, how many
  it holds, sometimes a few words about them, and a chevron at its end. With nothing chosen it is
  about the whole blueprint: a note on where it reads from, the lists **Stages** (in the order a task
  meets them, with the tasks that entered each and the mark of what is there now; what a scope holds
  stands behind a line, set in), **Transitions** and **Human gates** (after which stage each opens
  and when, and how many tasks wait at it), **Problems** when the files have warnings, **To fix on
  this machine** when it cannot run the factory (a role its config does not map, an adapter it
  lacks, a repository with no checkout and the command that maps one), and under **Tasks**, with
  their number, every task of the factory that is under way, each a link. For a **stage** it has
  three views: **Overview** (the tasks that entered it as a figure, its description, its human
  gates), **Config** (the worker in a card, with what it runs on; the prompt, as it reads and on
  request as it was written; the transitions in the order they are tried, numbered, each with its
  rule; inputs, outputs, the human gates, the checks; the **Icon** with its names and whether the
  file chose them; **Settings** for the session, the review, the proof plan, evidence and where the
  stage comes from; at the foot the most visits and the most attempts) and **Tasks** (those at the
  stage now, and those that entered it last). For a **scope** it says who orchestrates it and what
  it holds; for a **gate**, after which stage it is and when it opens, that it pauses the task, the
  task that waits there now with the way to it, its prompt, the answers it takes, its outputs, and
  the other gates of its scope, with the way back to its stage; for a **transition**, the stage it
  starts at and the one it ends at, each with its tasks, its rule, its place among the transitions
  of its stage (the one shown marked "Viewing"), and who chooses; for **Start** and **End**, the
  transitions that leave and arrive. The panel can be closed, and a button at the canvas's upper
  right opens it again. What it shows rises into place in the time of a panel (180 ms), and it goes
  in 120 ms; with reduced motion both happen at once.
- **The size**: 100% at first, made larger and smaller in steps from 25% to 200%; **Fit** brings the
  whole drawing into the window. A large blueprint scrolls in the canvas; the page does not.
- **Files that do not validate**: there is no blueprint to draw, so in its place the page says so in
  the middle of the canvas, with how many errors the files have, and under it a card of the
  **Errors** and one of the **Warnings** (the file and the place in it, the sentence, its code), and
  the command that checks the files, `ofs validate .`, to be run in the factory's folder (the page
  does not know where that is). What the machine lacks is a card under them. Warnings beside a valid
  blueprint are the panel's **Problems**.

A stage is 232 by 36, the blueprint's Start 264 by 52, every other Start and End 168 by 36, and a
gate 28 high and as wide as its name asks. The same blueprint is always drawn the same way: the layout
(`app/src/pages/blueprint/layout/`) is tested on made-up blueprints of 3 and of 20 stages and on this
repository's `factory/` and every example under `examples/` (no box over another, every stage inside
its scope's card, no line through a box, every transition drawn).

What the design has there and the control room cannot do yet is drawn where it belongs, switched off,
with the tooltip "Not built yet":

| Control | Where | What it will do |
| --- | --- | --- |
| **Map** | Over the canvas, upper left | A small map of a large drawing |
| **Code** | The switch over the canvas | The factory's files as text |
| **Autonomy** | Under the list of human gates | How far gates answer themselves |
| **Checkpoints**, **Permissions**, **Reviewers**, **Gate owners**, **Components** | The panel of the whole blueprint (Permissions and Reviewers also of a stage) | Where a task's work is saved, what the factory may do, who reviews, who may answer gates, what it is built from |
| **Median time**, **Sent back** | The Overview of a stage | How long the stage takes, and how often it sends a task back |
| **Entry conditions**, **Exit conditions** | The panel of a stage | What a blueprint cannot declare yet |
| **Change** | The Icon of a stage, under Config | Choosing the icon and the tint from the page: it comes with editing a factory's files. Until then they are set in the file |
| **Tasks** (the view), **Last 30 days** (Answered, Median wait, With changes), **Who may answer** | The panel of a gate | The tasks that passed the gate, its history, and its owners |
| **Taken**, **Last taken** | The panel of a transition | How often a task went that way, and when last |
| **Validate again**, **Open in editor** | Where the files do not validate | Checking the files from the page, and opening them |

Not there, because nothing says it: the line of the file a transition or a problem is at (a problem
has its file and the place in it as a pointer), and so the lines of the file under a problem; a
condition written on a line of the drawing (the rule is in the panel); the title and the line of an
answer of a gate, and whether a gate can be approved beforehand; a worker's description and its
tools; the panel as a sheet in a narrow window. The tour of the Blueprint is opened from the frame
in the design, so the canvas has no button for it. For this page the read of where the tasks are
gained one optional number: `tasks` for each stage.

### New task

**New task** (`/<factory>/new-task`) is where a person writes what a task of that factory should do.
The control room starts nothing yet, so what comes of the page is the command to copy: `ofs run`
with what was entered, written again at every keystroke. It asks the server for nothing of its own;
the repository in its box is from the overview the frame already has.

In the middle of the page, under the title "Start a new factory task", stands a box for the
request, and under it a row of small controls:

- **+** attaches a document. A page cannot learn where a file a person chooses is on the disk, so
  the path is typed, as the terminal would find it. Only `.html`, `.htm`, `.md` and `.txt` are
  taken, as `--attach` takes them, and each path once. An attached file is a mark over the text of
  the request, with a cross that takes it away.
- At the end, the button that will start the task. The design has the words "Runs on this machine"
  before it; they are left out, and nothing stands in their place.

While nothing is written the page is the design's alone: the title, the box, the suggestions and
the drawing. With the first word of a request, three fields the design does not have come under the
suggestions, each a flag of `ofs run`: **Ticket** (`--ticket`), **Name** (`--name`) and **Criteria
file** (`--criteria`, a path, typed for the same reason), and under them the command, with a button
that copies it. Nothing the design has moves when they come; they come at once, with no animation. They go again when
the request is emptied and no field holds a value; a field that holds one keeps them. A key or a
name that `ofs run` would refuse is marked where it is typed, in the runtime's own rules
([`cli.md`](cli.md)); the page cannot know whether a file exists. While there is no request, or a
field is marked, there is no command, and a line says what is missing. The keyboard goes from the
request through the box's controls and the suggestions to the fields, and then to the button that
copies.

The command names the factory by its id (`--factory`), and leaves out every flag whose field is
empty. Each argument is quoted for a POSIX shell (sh, bash, zsh): a plain word stands as it is, and
anything else in single quotes, so nothing in a request is expanded or run. A value that begins
with a dash is joined to its flag (`--name='-x'`), and a request that begins with one stands last,
after `--`. The space around a field is left out. The flags the design shows nothing for
(`--stage`, `--risk`, `--effort`, `--onto`, `--detach`, `--json`) are not on the page: add them to
the command by hand.

At 1332 pixels wide the title is 120 under the top bar, the box is 680 wide and 144.5 high in the
middle of the page area, its controls are 32 high, the suggestions are 16 under it and 32 high, and
the drawing of a factory, 416 by 240, stands on the foot of the window. The fields and a command of
one line end over the drawing; a longer command pushes it down, and the page scrolls.

Drawn where the design has it, switched off, with the tooltip "Not built yet":

| Control | Where | What it will do |
| --- | --- | --- |
| **Start task** (the arrow) | The end of the box | Start the task from the page. It is off however much is written; the command under the fields is what starts the task |
| **Templates** (the T) | The row of controls | List the factory's templates. A factory has no templates, and `ofs run` no flag for one |
| **Fix a bug**, **Add a setting**, **Write docs** | Under the box | The design's examples of a template: none of them exists in any factory |
| The repository | The row of controls | Choose the repository the task works on. `ofs run` has no flag for it. It shows the short name of the factory's first repository (the last part of `org/name`) and how many more there are, with every whole name as its title; "not known" when the factory names none, and "loading" until the server has answered |

Not there, or not as the design has it:

- The list of templates that opens from the T, and the mark "Template: …" in the box: with no
  templates there is nothing to open or to mark. The mark's look is the one an attached file has.
- A plan by the foreman before the task starts. The runtime has none.
- The **+** opens a place to type a path and not the system's file chooser.
- A factory that cannot run, or whose files do not validate, has the same page: `ofs run` refuses
  such a factory itself, with the reason.

The other pages are not built yet: each says where `ofs ui` has what will be there, and Settings, which
`ofs ui` does not have, that a factory's settings are in its files.

Its addresses are `/<factory>/<page>`, where `<factory>` is the factory's id, and deeper:
`/<factory>/tasks/<task>` and `/<factory>/tasks/<task>/events/<event>`, and for a page that has
places of its own `/<factory>/<page>/<part>` (a proposal: `/<factory>/improvement/<proposal>`). An address of the page
described here (`/#/task/<id>` and every other form) leads to the new one. [The
frame](design/language.md#the-frame) says how it is laid out, and [Adding a
page](design/language.md#adding-a-page) how a page is added to it.

The page is [`app/`](../app), built into `dist/app/page`, and its server is `src/app/server/`. The
server mounts the same API handlers and keeps every rule of the [security model](#security-model)
below; besides, it serves the page's fonts (`.woff2`) and answers any address of the page, however
deep, with the page. For those who build it there are the workbench (`/workbench`) and the page that
uses each library once (`/workbench/proof`). What the libraries needed to run under the policy, and what the server costs in memory, is in
[Results of the proof](design/proof-results.md). `npm run ui-memory` measures the memory again.

## Themes

The page has three built-in themes: **Default** (quiet greys, one amber accent), **Terminal**
(square corners, heavy borders, one monospace face) and **Soft** (large radii, tinted surfaces,
cards on shadows). The switcher in the header chooses one and this browser remembers it. The
address can choose too: `http://127.0.0.1:7419/?theme=terminal` (before any `#`).

Your own theme is one CSS file, given at start:

```sh
ofs ui --theme ~/square-teal.css
```

```css
/* theme: Square teal */
:root[data-theme="custom"] {
  --ofs-radius-sm: 0;
  --ofs-radius-md: 0;
  --ofs-radius-lg: 0;
  --ofs-radius-round: 0;
  --ofs-accent: light-dark(#0f766e, #2dd4bf);
  --ofs-accent-tint: light-dark(#f0fdfa, #042f2e);
  --ofs-accent-line: light-dark(#99f6e4, #115e59);
}
```

The server serves the file at `/theme.css`, and the page links it after its own stylesheet and
outside every cascade layer, so what it sets wins. It is read again on every request: edit it and
reload the page, no restart. The switcher lists it as **Custom**, or under the name a comment on
the file's first line gives (`/* theme: Square teal */`, at most 40 characters), and it is the
default: the order of choice is the address, then the choice this browser remembers, then the
file given with `--theme` (Default without one). If you once picked another theme in the
switcher, pick yours there once. Choosing it sets `data-theme="custom"` on the root element, so
write its rules for `:root[data-theme="custom"]` as above; a rule written for plain `:root` would
apply under every theme. Without `--theme`, `/theme.css` is an empty stylesheet.

What a theme can set is a set of CSS variables in three layers. **Primitives** are raw values
(the grey and amber scales, the font stacks) that only the token files read. **Semantic** tokens
say what a value is for: the page, a surface, a line, text, the accent and its tints, the fonts and
text sizes, `--ofs-density` for spacing, the corner radii and border widths. **Component** tokens
(`--ofs-card-radius`, `--ofs-button-*`, `--ofs-badge-radius`, …) let one component differ from the
rest, and each defaults to a semantic token. Every part of every component also carries a stable
`data-slot` attribute a theme may target. The full list of tokens and slots is in
[`ui/README.md`](../ui/README.md). The kit page, `#/kit`, shows every component in every state
under the theme chosen, so a theme can be checked in one place.

The file is the person's own, on their own machine, but it is served under the page's own policy
(see Security model): the browser blocks `@import` and `url()` that point at another origin, so a
theme cannot load a web font, an image or another stylesheet from the network, and fonts are
system stacks. Nothing in the file is parsed or checked by the server. `ofs ui` stops at start
(exit 2) when the file cannot be read, is not a regular file, or is larger than 256 KiB; if it
becomes so later, `/theme.css` answers 500 with the reason and the page keeps its own look.

## Views

The header holds the product name, the views (Overview, Tasks, Inbox with the number of **open
gates** beside it — the badge says what it counts, in its text and in its tooltip — Map, Numbers,
Measure, Improve), a "read-only" note and the event-feed indicator. A window narrower than 976 px
shows the view icons alone; their labels stay in the markup for the keyboard, the tooltip and a
screen reader. Under 560 px (a phone) the header has two rows, the view icons on the second. The
page does not scroll sideways at any width from 320 px up. Every view has its own address, so
links and the back button work:

| Address | View |
| --- | --- |
| `#/` | Overview |
| `#/tasks` | Tasks (filters in the address: `?factory=`, `status=`, `stage=`, `q=`, `ids=`, `view=board`) |
| `#/inbox` | Inbox |
| `#/factory` | Map of the first registered factory (where the navigation's **Map** goes, from wherever it is clicked) |
| `#/factory/<factory-id>` | Map of one factory (`?stage=<name>` opens one stage) |
| `#/numbers` | Numbers (`?range=`, `factory=`, `split=`) |
| `#/measure` | Measure (`?run=<run-id>` shows one benchmark run) |
| `#/improve` | Improve, for the first registered factory (`?factory=<id>`, `proposal=<id>`) |
| `#/task/<task-id>` | One task |
| `#/task/<task-id>/e-<event-id>` | One task, scrolled to one event (event ids start with `e-`, so this reads `e-e-…`) |

**Overview.** At the top, in words as plain as the heading: **runtime process running**, or **no
runtime process: queued and running tasks will not move**. That is the one fact that decides
whether anything on the page is moving (the runtime process is the page's word for the runner,
`ofs start`). Beside it, run slots in use out of the machine limit; when
no process is alive and tasks are queued or running, a callout says they will not move until you
run `ofs start`.

Then **Needs you**: its count carries what it counts, in the same words as the lists under it —
*3 open gates · 1 failed task* — and the link beside the heading says the same (*Open 3 gates in
the inbox*), as the navigation's badge does (*3 open gates*): no number stands on its own
(decision 194). Under it: every open gate in every factory, oldest first, with its question, the
task, the permitted answers and the exact `ofs answer <gate-id> <answer>` command with a copy
button, followed by the failed tasks. Each failed task carries the exact `ofs retry <task-id>`
command, with the same copy widget the gates use and the same note that **only a person runs it,
in their own terminal**.

Then one card per factory: its repositories, how many tasks are running, queued, at a gate,
failed, completed and cancelled (each number links to the filtered task list), open gates, and the
cost today and over 7 days. A factory registered but never run shows as a card with no tasks and
the `ofs run` command; a factory whose store cannot be read (a newer schema, say) is named below
the cards with the reason. Each card links to that factory's **Map**. An empty home says how to
begin (`ofs register`, `ofs run`).

**Tasks.** A list or a board (columns by stage). Filter by factory, status, stage, or free text
(id, **ticket key**, request, factory). Press `/` to jump to the filter. Each row shows the id with
the task's ticket key under it when it carries one (`ofs run --ticket`: which slice of the plan the
task is), the first line of
the request, the stage, the status with what it means (the meaning wraps over as many lines as it
needs; nothing is cut off), its age, the time in its current status, when it **finished**, the
cost, and the rework count. A card of the board names the key beside the id, and the task's own
page shows it beside the id in its title row. Long lists load in pages as you scroll. `?ids=t-a,t-b` narrows the list
to exactly those tasks and says so above it, with a button that drops the filter again: that is how
each number of the **Numbers** view and each pattern of the **Improve** view link to the tasks
behind them.

**Finished** is the time of the task's terminal event, and is empty for a task that has not
finished. The column header is a button that sorts the list by it, newest first, with the tasks
that have not finished after them; the sort is in the address (`?sort=finished`), so the order can
be linked to and survives a reload.

**Rework** is one number with one definition, stated under the list and used unchanged by the
Numbers view: *stage visits above one, summed over the stages; a retry, a rejected output and a
failed check are counted on their own and are not rework*. A task with rejected outputs or a retry
can therefore show `0` here — the column says what it counts, in its header's tooltip and in the
legend under the table, so the zero is never a bare one (decision 195).

A task whose status is `running` while **no runner is alive** is shown as **running · no
runtime process** — in the list, on the board and on its own page. The status is what the log says;
whether anything is working on it is what the machine says, and the page says both.

**Inbox.** Everything a person has to decide, in one place. The "Needs you" strip of the overview
links here (*Open 3 gates in the inbox*), and the navigation carries the number of open gates with
those words beside it.

![Inbox](images/ui/inbox-light.png)

First the **open gates** of every factory, oldest first. Each one shows, for one gate:

- the question as the gate presented it, and what the stage presented (or what the worker asked,
  for a gate asked for mid-work);
- the permitted answers, or the expected free text;
- the exact `ofs answer <gate-id> <answer>` command for each permitted answer, each with a copy
  button, and the note that **only a person answers, in their own terminal**: this page cannot;
- when someone said they are looking at this gate, a line with who, how long ago and what they are
  doing, marked *stale* past the machine's limit (`ofs gate note`,
  [`cli.md`](cli.md#ofs-gate-note-gate-id---text-text---as-delegate---json-ofs-gate-note-gate-id---clear---as-delegate---json)). It is a note,
  not a claim: whoever may answer the gate still answers it, and this page writes no note. The
  overview's gates and the task page's open gates carry the same line (`note` in the API's gate
  record: `by`, `delegate?`, `text`, `at`, `stale`). Whether it is stale is the **server's** answer,
  by its own clock and the machine's limit, as it is for every other reader; the page shows what it
  was told and decides nothing of its own. Because a gate nobody touches sends no event — while its
  note goes stale, is withdrawn or is replaced — the three views that show gates (this one, the
  overview and a task page) **read their gates again every minute** besides the events they follow,
  so what is shown is at most a minute behind a fresh read, and a reload an event lost (one that
  arrived while a request was in flight) is picked up by the next read;
- the task's request, in full;
- the accepted outputs of the gate's stage, as they are stored;
- every commit of the task with its changed paths (the log keeps at most 50 per commit, and says
  how many more there were);
- a slot for the task's **evidence sheet**.

The evidence sheet is the same HTML `ofs evidence <task>` writes, made from the task's events. It
is shown when the task has an **approved proof plan**, in a frame with an empty `sandbox`
attribute, served from its own address (`/api/task/<id>/sheet`) under its own policy: inline style
and the images and videos it inlines as `data:` URIs, no script, nothing over the network, and
framing only by this page. When the task has no proof plan the slot says *no evidence sheet: this
task has no proof plan*; when it has one nobody has approved yet, it says so.

Below them, the **answered gates** of every factory, most recently answered first, twenty at a
time ("show more" loads the next page). Each shows the gate, the task, the answer, the person's
exact words, and `by`, `channel` and whether the answer was interactive. An answer recorded as
non-interactive, or from a script, test, CI or bot channel or operator, is labelled **not a
person**, never as one — the same rule as the timeline (decision 86). `by` and `channel` are read
as words separated by `-`, `_` or a space, so `ci-runner` and `bot-api` count as much as `ci` and
`bot` (decision 128).

Every text on this view comes from the event log and is shown as text.

**Map.** The blueprint of one registered factory, drawn as a graph.

![Map](images/ui/map-light.png)

The blueprint comes from the factory's files, loaded and resolved by the very functions a run uses
(`validateFactory`: the schemas, the invariants, `extends`, the §4 cascade and the post-expansion
checks; then the machine's role mapping, its adapters and its permission policy). Component sources
are opened **offline**: a git source is read from its cache or reported as unavailable, and nothing
is fetched or written (decision 95).

The graph shows, per stage: its name, its worker, the **adapter and model it runs on this machine**
(after the machine's `roles` mapping, so a role worker shows the model this machine gives it), its
**session mode** — `inline` when the stage's worker already drives its scope, `child` when the scope
worker opens a run of its own — and how many checks and gates it has, and its `maxVisits` when that
is not the runtime's default of five. A stage with `x-ofs.review: true` has **no one model**: its
box says *reviewer chosen per task*, and its panel, the workers list and the list under the graph
say **who reviews** — that the review policy picks the reviewer for each task, by independence from
the author's model, and the candidates in the order it would rank them on this machine (the role's
own mapping, then its `candidates`; ties go to the first), with the escalation models when the
mapping names them. The first entry of a role mapping is never shown as if that model reviewed
(decision 191; docs/review.md). A **nested scope** is a box that holds its own graph. Each transition carries its
`when` text; a transition back to a stage the task has already passed is drawn as a **loop**: dashed,
out of the top of the box, down a lane on the left and back in above the target, so it never runs
through another box. `start` and `end` are rounded boxes.

A **live layer** over the drawing marks each stage that has tasks in it with the number, and the
panel **Where the tasks are** lists every unfinished task with its stage and a link to it. Its
count says what it counts — *2 unfinished tasks of this factory* — beside the number (decision
194). Both follow the event stream: a task that moves shows within about a second, with no reload.

The panel **Triggers** lists the factory's poll triggers, as `ofs triggers --factory` prints them
([cli.md](cli.md#ofs-triggers-automation---factory-f---limit-n---failed---json)): each automation with its
schedule, the time and result of its last poll (`ok` or `failed` with the reason) and its counts,
how many polls in a row failed when the last one did, a link to each task that poll started, and
when it is next due. When no `ofs start` process runs
it says the triggers are not being polled and gives no due time; a factory without one says so.

A new poll shows in the panel within about a second, with no reload, also when it started no task
and so wrote no event. While a page is connected, the server reads the number of the newest poll in
each factory's poll log each time it looks for new events (every half second, one index lookup),
and announces a new one on the event stream as `polls`, with the factory's id. The page then asks
for the triggers again. It also asks when the stream opens, for a poll recorded while it was not
live, and on this factory's events, as the live layer does. With none of these it asks for nothing
and draws nothing again.

The panel's data is
`GET /api/factory/<id>/triggers`; `GET /api/factory/<id>/triggers/<automation>` (`?limit=`,
default 20) gives one trigger's polls newest first, as `ofs triggers <automation>` does. Both read
the poll log from the store opened read-only and never run a poll.

Click a stage, or Tab to it and press Enter or Space, and its **definition** opens beside the graph:
the scope, the worker and what it runs on, the session mode, the visit and attempt limits, every
transition with its condition, the prompt, the inputs, the outputs and the output schema, the checks
with their commands and timeouts, the gates (with **how each one opens**: always, by `when` — the
scope worker decides — or by `x-ofs.openIf`, a command), the review and proof-plan settings, the
**permission policy** its agent answers tool requests under, and the **recent visits** of that stage
with a link to each task. The open stage is in the address (`?stage=<name>`), so it can be linked
to; a picker above the graph moves to another factory, and the navigation's **Map** always goes to
the first registered one.

The permission policy is the effective one, built as a run builds it (`defaultPermissionPolicy`,
then the machine config's `permissions`, then the factory's `x-ofs.permissions`): what applies when
no rule matches, then every rule in order with its action, the kinds, location, command, tool and
path patterns it matches, its reason, and **which layer it came from** — the runtime, this machine
or the factory. When a layer used `mode: replace`, the panel says that it dropped the rules before
it. `x-ofs` has no per-stage override, so one policy answers for every stage and the panel says so.

Beside the graph:

- **whether this machine can run the factory**: it says yes only when a run would start. It says no
  for an unmapped role, a harness type with no adapter, a declared repository with no checkout or
  whose checkout folder is gone (with `ofs checkout <owner>/<name> <directory>`), a `factory.yaml`
  that now names the factory something else than the registry does (with `ofs register`), a
  permission override the runtime refuses, and a setting the schema allows but the executor's
  readers cannot read;
- the **workers**: the role each declares, the adapter and model it runs on here, the shared
  component it extends, and what it runs in this blueprint;
- **from `extends`**: each resolved component with the reference as authored, the version chosen and
  the source it came from (never a path of this machine), and each stage an import supplied;
- the **validation diagnostics**, with their code, file and pointer.

The whole blueprint is also an ordered list under the graph (**Stages and transitions as a list**),
scope by scope, with every stage's worker, model, session and visit limit, each transition with its
condition in full, and how each gate opens: the drawing is never the only way to read it, and no
text a box had to clip is lost. Each entry in the list opens the same stage panel.

The drawing is SVG built element by element — no HTML string anywhere — laid out by the page's own
code (`ui/src/views/factory/layout/`, no dependency). The layout is a pure function of the
blueprint, so the same factory looks the same on every reload; it is tested on its own
(`ui/src/views/factory/layout/map-layout.test.ts`: determinism, no two boxes and no two condition
labels on each other, a blueprint with forty stages, nested scopes and loops). The graph scrolls, and the zoom buttons shrink it, enlarge it or fit it to
the window; it opens fitted.

A factory that does not load or does not validate has **no graph**: its diagnostics stand where the
graph would, with the `ofs validate` command. The live layer still works, because the event log is
readable even when the files are not. A factory whose files are fine but which this machine cannot
run (a checkout that is gone, a rename) keeps its graph and says so beside it.

![Map of a factory with a nested scope](images/ui/map-scopes-light.png)

![A review stage: who reviews is the candidates the policy ranks](images/ui/map-review-light.png)

**Numbers.** What finished, what it cost, and what needed a person.

![Numbers](images/ui/numbers-light.png)

Three controls sit above the numbers, and all three are in the address
(`#/numbers?range=30d&factory=<id>&split=model`):

- **Range**: today, 7 days, 30 days, 90 days, all.
  *A task counts in a range by the time of its last terminal event: the event that set its final status of completed, failed or cancelled.*
  A task that failed and was retried counts by whatever finished it in the end; a task still
  running counts in no range. **All** has no start of its own, so it never prints `1970-01-01`: it
  says **all time**, with the dates of the first and the last task that finished in that scope.
- **Scope**: *One registered factory, or every registered factory together.*
  Every registered factory is offered, readable or not; one whose state cannot be read has no
  numbers and says why, in the words of the read layer.
- **Split**: none, by worker, by model, by adapter. The whole range comes first, then one block per
  group.
  *The worker, model or adapter of the task’s last stage turn (a judge’s turn does not count); a task whose log records none is in the group “not recorded”.*

Every number carries its definition on the card under it, and its value is a link to the task list
filtered to exactly the tasks it counted (`#/tasks?ids=…`). A number the log does not report is
shown as **not reported**, never as zero — and it still leads to the tasks it is about: when no
completed task reported a cost, the sum says *not reported* and links to the completed tasks
themselves (decision 193). A range in which nothing finished shows no numbers at all: it says so,
says what to do, says how many tasks have finished in that scope in all, and offers **the next
wider range that has something** as a link (*Show 7 days — 7 tasks finished in it*). When no wider
range has anything either, it says that another scope does.

The numbers, as the code computes them (`src/numbers/report.ts`; each line is the one the page
shows under the number):

| Number | Definition |
| --- | --- |
| Completed | Tasks whose last terminal event in the range set the status completed. |
| Failed | Tasks whose last terminal event in the range set the status failed. |
| …resolved by hand | Failed tasks in the range a person marked as finished by hand (ofs resolve) and has not retried since. They are counted as failed as well: the factory did not finish them. |
| Cancelled | Tasks whose last terminal event in the range set the status cancelled. |
| Cost, sum | The sum of usage.costUsd over every agent turn of the completed tasks in the range, judge turns included; a turn whose adapter reported no cost is never counted as zero, and a cost the runtime estimated is counted under “Estimated” instead, never here. It links to the completed tasks that reported a cost, or, when none did, to the completed tasks themselves. |
| Cost, median per task | The middle per-task cost of the completed tasks that reported one, the mean of the two middle ones when their number is even. |
| Estimated, beside the sum | The sum of usage.estimatedCostUsd over the agent turns whose adapter reported no cost and whose model has a price: what the runtime worked out from the turn's tokens, not a cost anybody reported. It is never part of the sum above, and a reported cost is never estimated over. |
| Tasks with no cost reported | Completed tasks in the range with neither a reported nor an estimated cost, a task whose agent turns have neither and a task with no agent turn alike. |
| Turns with no cost reported | Agent turns of the completed tasks in the range with neither a reported cost nor a price to estimate one from. A turn with an estimate is not one of these. |
| Gate answers | gate.answered events of the tasks in the range; the mean is that count divided by the tasks in the range. |
| …by a person | Gate answers recorded as typed by a person in an interactive terminal. |
| …not a person | Gate answers recorded as non-interactive, or from a script, test, CI or bot channel or operator: counted apart and never as a person’s. |
| Criteria given | Acceptance criteria given with the request (the criteria of task.created), summed over the tasks in the range; the mean is that sum divided by the tasks in the range, a task given none included. |
| Criteria in force | Acceptance criteria in force when the task finished: those of the last gate.answered that carries criteria, else those given with the request. |
| Answers that changed criteria | gate.answered events that carry criteria: answers at a gate that changed what the task is asked for. |
| …criteria added | Single criteria such answers added (criteriaOps with op add). An answer in a log written before criteriaOps existed counts every criterion it carries as added. |
| …criteria removed | Single criteria such answers removed (criteriaOps with op remove). An answer in a log written before criteriaOps existed counts every criterion in force before it as removed. |
| …criteria changed | Single criteria such answers gave a new text and left their id (criteriaOps with op change). |
| Kickbacks | edge.chosen events marked kickback: an edge that followed a gate answer and sent the work back, to a stage the task had already passed or after an answer its gate declares as a rework. |
| Retries | task.retried events: a person made a failed task runnable again. |
| Cancels | task.cancelled events: a person stopped a task. |
| No intervention but a required gate answer | The share of the completed tasks in the range with no kickback, no retry, no cancel and no answer to a gate the worker asked for mid-work. |
| Time to completion, median | The middle time from task.created to the completing event, over the completed tasks in the range. |
| Time to completion, 90th percentile | The time from task.created to the completing event at the 90th percentile by nearest rank: the value at position ceil(0.9 × n) of the sorted times. |
| Rework | Rework is stage visits above one, summed over the stages: a stage a task entered three times adds 2. A retry, a rejected output and a failed check are counted on their own and are not rework. |
| Stage visits above one | Visits of each stage above one, summed over the tasks in the range: a stage a task entered three times adds 2. |
| Rejected outputs | output.rejected events: a stage result the runtime sent back, because it did not match the output schema or because a check failed. |
| Failed checks | check.ran events with passed false, by check name. |
| Permission denials | permission.decided events with the decision denied, by the class of the request: the first simple command of the line (wrappers and assignments skipped, a shell keyword as “shell <keyword>”), or, when the request named no command, the tool and whether its target was inside or outside the task’s workspace. No group holds a path of this machine; each row opens to show up to three of the requests as they were asked. |

The **Rework** line is the one the task list states under its own Rework column: one definition,
two views.

The **permission denials** are grouped by the *class* of the request, by the very function the
improvement report groups by (`src/model/commands.ts`, which both `src/improve` and `src/numbers`
import — one implementation, decision 190; the rule itself is decisions 166 and 168). So fifteen
different `rm …` lines are one row, `rm`, not fifteen. No row holds more than one line of text and
none holds a path of this machine; a row opens on up to three of the requests as they were asked,
each cut at 300 characters.

A tool call is *inside* or *outside* **the task's own workspace folder**, which the view is told,
as the improvement report is: `$OFS_HOME/factories/<id>/workspaces/<task>`, and the same folder
with its links resolved (`workspaceSpellings` in `src/exec/home.ts`), because an agent writes the
path either way. Neither view reads the shape of the path instead: a path that merely looks like a
workspace, in another home, is outside this task's (decision 190).

Every number but the permission denials follows the split; the denials are always of the whole
range. A fifth control is not needed for the stages, the checks and the request classes: each of
those is a short list, with one row per name and its count.

**Measure.** How well the work scores, and what the benchmark runs compared. Read-only, from each
factory's own records: the scores in its event log, the agreement record of each scorer
(`factories/<id>/scorers/<slug>/agreement.json`) and the benchmark reports under
`factories/<id>/bench/runs/<run-id>/` in `$OFS_HOME`. Nothing here runs a scorer or a suite; for
that it shows the command.

![Measure](images/ui/measure-light.png)

**Scorers.** One card per scorer of each factory — a scorer with a verdict in the log, a scorer
with an agreement record, or both. Each one carries:

- its **state**, from its agreement record alone: **validated** only when the record's `n` and
  `agreement` meet the thresholds the record itself stores *and* it was computed under the rubric
  the latest verdict was made with. The numbers are checked again here; the record's own
  `validated` flag decides nothing, so a stale or hand-written file cannot turn an unvalidated
  judge into a measurement. The rubric must be named on **both** sides: a record that does not say
  which rubric it is of, and a latest score that does not say which rubric it was made under, each
  leave the scorer unvalidated, because neither can then be tied to the other. Only a scorer with
  no score in the log at all is judged on its record alone. Anything else is **unvalidated**, with
  the reason in words (no record yet, no rubric named, no thresholds to judge by, the rubric or the
  labels changed since the record, or the agreement is below the thresholds);
- its **pass rate** with the number of verdicts behind it (`passed / verdicts`), which is **not
  reported** when the log holds no verdict of it, never 0%;
- the record's own numbers: the agreement, `n`, Cohen's kappa (reported, never a threshold) and
  the thresholds it was judged against;
- its **last verdicts**, at most ten, newest first: the label, pass or fail, the target
  (`worker <id>`, `stage <name>` or `task`), the judge's reason as text, when it was recorded, and
  a link to the task it judged.

**Every score of a scorer that is not validated carries "unvalidated" beside it** — the rule of
docs/measure.md, in the view: an LLM judge is a measurement only after it agrees with a person's
labels. A validated scorer's scores say "validated" instead, by the scorer's state now, not by the
flag the event carried when it was written (decision 132).

**Benchmarks.** Every run of every factory, newest first, with its suite, its factory, when it
started and how much it holds. One of them is shown — the newest whose report file reads, or the
one `?run=<run-id>` asks for — as:

- its **configurations**: what each overrode, its code pass rate (`pass / (pass + fail)`), its cost
  and its mean duration. A configuration that did not run says so with the reason instead of a rate,
  and a cost no adapter reported is **not reported**, never `$0.0000`;
- a **chart of cost against pass rate**, one point per configuration, drawn by the page's own code
  as SVG (`ui/src/kit/chart-layout.ts`, no library): the pass-rate axis is always the whole of 0 to
  100%, and the cost axis runs from zero to a round number at or above the highest cost. A
  configuration with no reported cost **is not drawn at zero**: it stands under the chart as *cost
  not reported*. The same values are in a table beside it, so the drawing is never the only way to
  read them;
- a **table of configuration by task**: each cell holds that pair's trials with the outcome the
  task's **code checks** decided, the time and the cost. A cell that did not run says **not run**
  with the reason (a filter, a setup error, or a provider that refused), and a cost the adapter did
  not report says **not reported**;
- the **judge**: how many verdicts it gave and what its turns cost, apart from the configurations'
  cost and never counted in it, as the report of `ofs bench` prints it. The two are counted apart: a
  verdict is a label the judge gave, whether or not its adapter said what the turn cost, and a judge
  turn that gave no label still counts what it spent. A judge verdict is always unvalidated.

A run whose `report.json` cannot be read is still in the list, with the reason, and the newest
readable run is still shown: one broken file never takes the view down. A home with no scorer and
no run says what to do, with the commands (`ofs score`, `ofs bench`). Every text on this view comes
from a log or from a run file and is shown as text.

**Improve.** What repeats in one factory's log, and the changes a person has proposed from it
([improve.md](improve.md)). Read-only like every view: it starts no proposal and dismisses none.

![Improve](images/ui/improve-light.png)

A **factory** control sits above it, as the map has one, and is in the address
(`#/improve?factory=<id>`); the navigation's **Improve** goes to the first registered factory.
Under it stands the rule the report works by: *a pattern is a candidate with at least `minSignals`
signals from `minTasks` different tasks* — the thresholds in force for that factory
(`x-ofs.improve`) — and what was left out (the signals of a merged or dismissed proposal are not
counted again).

Then the **patterns**, candidates first and then the rest, in the order `ofs improve --report`
prints them. Each one shows its id, its label, how many signals it holds and from how many tasks,
when its last signal was, whether it is a **roll-up** (with its largest members and their counts)
and whether a proposal is open on it. Its tasks are a link to the task list filtered to exactly
them (`#/tasks?ids=…`). A candidate with no open proposal carries the exact command —
`ofs improve --pattern <id> --factory <name>` — with a copy button, and the note that **only a
person starts a proposal, in their own terminal**, and that it runs one agent session.

Below them the **proposals** of the factory, newest first: the state (open, merged, dismissed,
refused), the pattern, the branch or the patch file, the cost the record states or *not reported*,
and when it was started. Opening one (`?proposal=<id>`, so it can be linked to) shows:

- the agent's summary, who started it and from where, and the worker, adapter and model its
  session ran on;
- each **change**: the file, what changed, what it is expected to prevent, and the pattern and the
  event ids behind it — each event id a link to that task's timeline at that event;
- the **diff**: the text when the record holds one, otherwise the command that prints it
  (`ofs improve diff <id>`, from any folder) with a copy button. The server never runs git for a
  diff;
- the command that compares the current factory with the proposed one on its benchmark
  (`ofs improve compare <id>`, from any folder) with a copy button, or the record's note that the
  factory has no suite;
- for an open proposal, `ofs improve dismiss <id> --factory <name>`, with the note that **only a
  person runs it**;
- for a refused one, every reason the runtime gave, turn by turn, and that nothing was kept.

Everything on this view comes from the event log or from a proposal record, and is shown as text.

**Task.** The header holds the full request, the status and what it means, the position in the
blueprint, the workspace and branch, the base and head commit of each repository, duration,
tokens, cost and rework. **Duration** says what it measures beside the number and in its tooltip:
*wall time from the task's creation to its terminal event, waiting included* — not the time its
agents worked. A gap in the **cost** says what was not reported in words — *1 turn reported no
cost* — the same words the Numbers view uses for its *Turns that reported no cost*, never a bare
*(1 not reported)*. A cost the runtime **estimated** (a turn whose adapter reported tokens but no
cost, [events.md](events.md#what-a-turn-cost)) is shown as an estimate and never as a reported
one: the amount carries a `~` and the note says *~$0.0123 estimated from token prices over 2
turns*. An estimate is never added into a reported sum, so a mixed sum shows what was reported and
says beside it how much was estimated. A failed task carries the exact `ofs retry <task-id>` command here too, with
the note that only a person runs it. An open gate shows its answer commands right there. A task
whose runtime delivered a **pull request** ([delivery.md](delivery.md)) has one more fact: its
number as a link, the head and base branches, and *draft* when it is one. There is no view of a
delivery; the header is where a reader already looks for the task's facts (decision 295). The
task's response also carries `onto` — the task it was started on top of and that task's branch —
and, on the delivery, `stack`, the pull requests of its stack bottom to top
([delivery.md](delivery.md#a-task-on-top-of-another-task)); the page does not show either yet.

Above the timeline stands the **stage summary**: one row per stage visit, in the order the task
made them (`src/numbers/visits.ts`). Each row holds the stage and its visit number (a second visit
is marked *rework*), the worker and the adapter and model its turns ran on — for a review stage,
the reviewer the **review policy** chose for that visit, with how independent it was, or the
reason the review was skipped — every check of the visit with the result that stood (a check that
failed and later passed shows the final result first and *after failing earlier in this visit*),
what the visit's own turns cost (*not reported* when no turn reported one), and when it ran. The
stage name is a link that scrolls the timeline to that visit; when that part of the log has not
loaded yet, it is scrolled to as soon as it has. The cost of a row is the cost of the stage's own
turns: an edge choice, a gate decision and a judge are counted on the task, not on the stage
(decision 196), and the rows say so.

Below is the **timeline**, grouped by stage visit (a stage entered twice has two groups, and the
second is marked *rework*). A rail on the left marks each event by kind:

- Agent turns: worker, adapter, model, the reasoning effort the agent reported and who decided
  it (*effort medium (default)*, *effort high (selected)*, or *effort not reported*; the event's
  `reasoning`, [`events.md`](events.md)), tool calls, tokens and cost — *cost not reported* when neither the
  adapter nor a price gave one, and *~$0.0031 estimated* when the runtime worked it out — and the
  first line of the reply. The full
  prompt and reply unfold in place, loaded only when you open them, in pages for large ones. A
  turn that was asked but has not answered yet shows as *Agent turn asked*, from its
  `turn.started`. A session the driver opened or loaded shows as *Session opened* or *Session
  loaded*, with the adapter, model and effort it was configured with (`session.configured`), and
  a kept session whose level the agent changed between turns as *Session kept, level changed*.
- Checks: the command, exit code and duration; the output on demand, or **no output** when the
  command printed nothing (never a button offering 0 B).
- Permission decisions (allowed or denied, with the command), outputs accepted or rejected (with
  the reason), commits (with paths), sessions, errors.
- Edges: every option with its condition, the one chosen and the reason. A *kickback* (back to
  a stage already visited) is marked.
- Gates opened and answered. Human interventions (a gate answer, a cancel, a retry) stand apart,
  with the person's exact words and the recorded `by` and `channel`. An answer given by a
  non-interactive operator (a script, a test, CI) is labelled **not a person**, never as a
  person.
- Proof plans, criteria and their evidence, the computed risk tier, the reviewer chosen, scores
  (always marked *unvalidated* unless the scorer's agreement with a person's labels validated it).

**A turn in flight.** At the foot of the timeline stands the turn the runtime is waiting for: the
task's latest `turn.started`, unless a `turn.completed` for the same session key came after it,
and while the task is still `running`. Only the latest one can be running — a task's turns are
asked one at a time — so an older announcement without an answer is a turn that died with its
process, and showing it would be a lie. It reads *Turn running since `<time>`*, with the stage (or
the decision), the attempt, and the worker, adapter and model the turn runs on. It goes away as
soon as the turn completes or the task leaves `running`. When **no runner is alive** — the
same fact the overview shows — it says *Turn started `<time>`; no runtime process is running it
now* instead: the turn was announced and nothing is working on it, which is what a runner that
died leaves behind. This changes nothing in the task list: its *In status* cell still says when
the status last changed.

### Documents of a task

Under the header stands a **Documents** block when the task has any
([execution.md](execution.md#documents-of-a-task)): a spec, a design or a mock-up
attached by the person who started the task or by an agent of one of its stages. It lists them —
title, kind, size, who attached it, version and when — and shows the chosen one below, with a link
that opens it in its own tab. The newest version of each name is what the page shows; an earlier
one is read with `ofs document <task> <name> --version n`.

A document is a page written by a person or by an agent, so it is **never part of the control
room's own page**. It is served the way the evidence sheet is: from its own address under the task
(`/api/task/<id>/document/<name>`, `?version=n`) as its own document, under its own policy —
`sandbox` with no allowances, `default-src 'none'`, `style-src 'unsafe-inline'` and `img-src
data:` so a self-contained page still looks right, `script-src 'none'`, `connect-src 'none'`,
`form-action 'none'`, `frame-ancestors 'self'` — with `X-Content-Type-Options: nosniff` and
`Cache-Control: no-store`, and never with a cookie or any header that would let it act as the
page. **Markdown and plain text are served as text** (`text/plain`), never rendered as HTML by the
server; the page reads them as text and shows them preformatted. An HTML document is shown in an
`iframe` with an empty `sandbox` attribute (so no script, no same origin, no form and no
navigation of the page that holds it). An unknown name or version is a 404; a name with path characters — a slash written as
one or as `%2F` — or a malformed `%` is a 400 and reaches no file system (a `..` segment written as
one is resolved away by the address before any route sees it, so it is a 404, decision 271);
and a document of another task cannot be read through this task's address, because the name is
looked up in this task's own events and the text is read from that event's blob.

What this does not stop: a page can still send its own frame to another address, with a
`<meta http-equiv="refresh">` or a link the reader follows. Neither the policy nor the `sandbox`
attribute forbids a frame navigating itself, so a document written by an agent can make one
request to an address of its choosing when someone opens it, and that address then fills the
frame. It cannot read the control room's page, run a script or reach the page's own address
with the reader's authority.

The block is built on the shared kit alone and is deliberately plain: the views are going to be
redesigned.

Chips above the timeline show or hide each kind of event. Runtime bookkeeping (steps, runners,
leases) is hidden at first. Each event has a link to itself and a **JSON** button that shows the
stored event as it is.

An event of a type this page does not know, or with a newer `schemaVersion`, is shown as a plain
row with its raw JSON. It is never dropped.

## The numbers

All numbers come from pure functions over events in `src/numbers/` (tested on their own), the
Numbers view's included: no view computes a number of its own. The ones the Numbers view shows are
in its section above; these are the ones the other views show.

| Number | Definition |
| --- | --- |
| Tasks by status | The status in the task's latest `step.committed` (or `queued` after `task.created` and `task.retried`, `cancelled` after `task.cancelled`). |
| Time in current state | Now minus the time of the event that set the current status. An event that repeats the same status does not reset it. |
| Finished (task list) | The time of the task's terminal event: the event that set `completed`, `failed` or `cancelled`. A task that has not finished has none, and sorting by it puts those last. |
| Duration (task page) | Wall time from `task.created` to the terminal event — to now while the task has not finished — waiting at a gate included. |
| Stage visits (task page) | One row per `stage.started`, closed by the `stage.ended` of the same stage: the worker, the adapter and model of its own turns (`turn.completed` with `kind: "stage"`), the reviewer a `review.assigned` names, each check of the visit with the result of its **last** run and whether an earlier run failed, and the cost of those turns. |
| Rework | For each stage, its visits above one, summed over the stages: a stage entered three times adds 2. A retry, a rejected output and a failed check are counted on their own and are not rework. |
| Needs you | Open gates plus failed tasks, over every factory. The navigation's badge is the open gates alone, and both say which they are. |
| A task running with no runtime process | A task whose status is `running` while no live process holds a slot in `runtime.db`: shown as `running · no runtime process`. |
| Cost | The sum of `usage.costUsd` over the task's agent turns (`turn.completed`), judge turns included. A turn that reported no cost is **not reported**, never zero; a sum says how many turns did not report. A task with no turn shows "—". |
| Cost today / 7 days (per factory) | The same sum over the turns whose event time falls since local midnight (today), or since local midnight six days ago (7 days), up to now. |
| Turn in flight | The task's latest `turn.started`, unless a `turn.completed` for the same session key came after it. An older unanswered announcement is a turn that died, not one still running: a task's turns are asked one at a time. It counts for nothing (not a turn, not a cost): it only says what is running now, and only on a task whose status is `running`. |
| Run slots | Slots held in `runtime.db` by live processes, out of `limits.parallelRuns` of the machine config. |
| Tasks at a stage (map) | Tasks whose status is `queued`, `running`, `waiting_gate` or `waiting_retry` (a command stage waiting to be run again, [`execution.md`](execution.md#running-a-command-again-later)) and whose latest `stage.started` names that stage. A task that has started no stage is at none. |
| Entries into a stage (map) | `stage.started` events for that stage, over every task of the factory. The ten most recent are kept with their task and visit number. |
| Scorer pass rate (measure) | `score.recorded` events of that scorer with `passed` true, over all of them. A scorer with no verdict in the log has no pass rate: "not reported", never 0%. |
| Scorer state (measure) | Validated only when the agreement record's `n` and `agreement` meet the thresholds it stores (the same test `meetsThresholds` makes, not the record's own `validated` flag) and its `rubricDigest` is the one the scorer's latest `score.recorded` names. A record or a latest score that names no rubric validates nothing; a scorer with no score at all is judged on its record alone. Anything else is unvalidated, with the reason. |
| Judge verdicts and cost (measure) | Verdicts are the judge labels of the run's trials; the cost is summed over the judge turns whose adapter reported one, which need not be the same trials. A verdict whose turn reported no cost is still a verdict, and a judge turn that gave no label still counts what it spent. |
| Cost against pass rate (measure) | One point per configuration of the shown run: the cost summed over the trials that reported one, against `pass / (pass + fail)`. A configuration that reported no cost, or that no code check decided, is listed under the chart instead of drawn at zero. |

## Security model

The control room is a read-only window for the person at this computer. What it does:

- **Listens on loopback only**: `127.0.0.1`, and `[::1]` when the machine has it. `ofs ui` has no
  option to listen on another address: `ofs ui --next --host <address>` refuses every other one.
  The one way to another address is `ofs start --serve --host`, which does not start without
  access control ([One command, and a hosted one](#one-command-and-a-hosted-one)).
- **Refuses any other Host** with 403: only `127.0.0.1:<port>`, `localhost:<port>` and
  `[::1]:<port>` are served. This blocks DNS-rebinding pages from reading it.
- **Answers only GET.** Any other method gets 405 with `Allow: GET`. No route changes state; the
  server has no code path that can: its import graph reaches no human-only module
  (`runtime/human.ts`) and nothing that runs a task (a test checks this).
- **Opens every store read-only** (SQLite's read-only flag): no folder, no migration, no write. A
  store with a newer schema is named on the overview, not migrated. When no other process has a
  database open, SQLite itself creates its `-shm` and `-wal` files beside it on the first read; the
  database file and every other file stay byte-for-byte the same (a test checks this).
- **Reads a factory's own measurement records** for the Measure view — the agreement record of each
  scorer and the `report.json` of each benchmark run, under that factory's folder in `$OFS_HOME`.
  They are opened for reading, parsed defensively and shown as text; a file it cannot read is
  reported with its run, never guessed at. Nothing outside the factory's folder is opened: a scorer
  slug or run id that could leave it is refused.
- **Reads a factory's files only to draw its map**, with the loader and resolver a run uses, and
  **offline**: a git component source is read from its cache or reported, never fetched, and
  nothing is written. No absolute path of this machine is ever in a response.
- **Reads the improve loop through its own read functions** (`improveReport`, `listProposals` in
  `src/improve/read.ts`): the event log, the factory's `x-ofs.improve` (parsed, not resolved) and
  the proposal records under `$OFS_HOME`. It reaches no module that starts a proposal session or
  writes a record (the import test checks this). The one git command it runs is the read-only
  `git merge-base` that says whether a proposal's commit is in the repository's current branch;
  diffs are never run, only shown as a command to copy. A proposal record holds paths of this
  machine (the repository, the worktree, the patch file, the commands of its benchmark); the
  answers hold none of them: the repository and the patch file go by their names, the commands
  name the proposal alone (`ofs improve diff`, `ofs improve compare`), and the folder of the
  record is named from the runtime's home. The answer about one task
  (`GET /api/task/<id>`) of `ofs ui` is the one that names folders of this machine, the task's
  workspace (`workspace`) and the worktree of each of its repositories (`repositories[].path`).
  `ofs ui --next` names them from the runtime's home: `workspace` is `folder`
  (`factories/<factory>/workspaces/<task>`) and `present`, whether it exists, and a repository has
  `folder` in place of `path`. `test/ui/no-paths.test.ts` holds both servers to that over a
  fixture home. Text a task's log holds, such as its request or the reason it failed, is sent as
  it was written.
- **No CORS header**, and these on every response: `Content-Security-Policy: default-src 'self';
  script-src 'self'; style-src 'self'; ... frame-src 'self'; frame-ancestors 'none'` (no inline
  script or style; the only thing it may frame is a document of its own), `X-Content-Type-Options:
  nosniff`, `Referrer-Policy: no-referrer`, `Cross-Origin-Resource-Policy: same-origin`,
  `Cache-Control: no-store`.
- **Treats all log text as untrusted.** The page writes it as text (React's text nodes); nothing
  writes markup from a string (`ui/quality/source-rules.ts` checks the source for every HTML sink). A URL in a log is
  plain text: nothing is clickable or loaded. Blobs are served by SHA-256 only (64 lowercase hex
  characters, inside the factory's blob folder) as `text/plain`, in pages.
- **Keeps the evidence sheet apart.** The sheet is HTML the runtime generates (`src/proof/sheet.ts`,
  docs/proof.md), never built from log text by the page. It is served from `/api/task/<id>/sheet`
  as its own document, under its own policy — `default-src 'none'; style-src 'unsafe-inline';
  img-src data:; media-src data:; script-src 'none'; frame-ancestors 'self'` — and the page frames
  it with an empty `sandbox` attribute, so it gets an opaque origin, runs no script, submits no
  form and reaches nothing of the page. The route answers only for a task with an approved proof
  plan; anything else is a 404.
- **Keeps a task's documents apart in the same way.** A document is a page written by a person or
  by an agent ([execution.md](execution.md#documents-of-a-task)), never built from log text by the
  page. It is served from `/api/task/<id>/document/<name>` (`?version=n`) as its own document
  under its own policy — `sandbox` with no allowances, `default-src 'none'; style-src
  'unsafe-inline'; img-src data:; script-src 'none'; connect-src 'none'; object-src 'none';
  base-uri 'none'; form-action 'none'; frame-ancestors 'self'` — and the page frames it with an
  empty `sandbox` attribute. Markdown and plain text are served as `text/plain` and are never
  rendered as HTML by the server. The name never reaches the file system: it is looked up in this
  task's own `document.attached` events and the text is read from that event's blob, so a name
  with path characters — a slash written as one or as `%2F` — or a malformed `%` is a 400, an
  unknown name or version a 404, and a document of another task is not reachable through this
  task's address. A `..` segment written as one is resolved away by the address itself before any
  route sees it, so it names no document and is a 404 (decision 271); either way nothing of
  the name reaches a file system.
- **Serves only the page's own files** by name: `index.html` at `/`, and files whose path is
  lower-case letters, digits and dashes with one `.js`, `.css` or `.svg` extension (the page's
  build names its files to fit, and fails if it did not). Anything else is a 404, and a path that
  leaves the page's folder is refused.
- **Reads one more file, named on the command line only**: the theme of `--theme`, served at the
  fixed path `/theme.css` as `text/css` with `nosniff` and `no-store`, under the same policy as the
  page. No request can name a file: a query or a path under `/theme.css` reads nothing else. A
  file over 256 KiB or that is not a regular file is refused, and the reason given names no path.
- **Writes nothing to disk** and has no export.

What it does **not** protect against:

- **Another user or process on this computer.** Any local process can connect to a loopback port;
  there is no login. On a shared machine, anyone with a shell can read what the page shows (they
  can usually read `$OFS_HOME` directly too, unless its permissions say otherwise).
- **Malware on this computer**, or a **malicious browser extension**: these can read any page you
  open, this one included.
- **Secrets in the log.** The page shows what the log holds. If an agent printed a secret, it is
  on the page.

## One command, and a hosted one

```sh
ofs start --serve                      # the runner and the new control room, one command, on 127.0.0.1
ofs start --serve --host 10.0.0.5      # refused unless OFS_ACCESS_TOKEN_SHA256 is set
```

`ofs start --serve` runs the runner and the server of `ofs ui --next` with one command, one lock
and one stop ([`cli.md`](cli.md#ofs-start---drain---serve---port-n---host-address)). It is the
proof of two rows of [the direction](design/direction.md#decisions): the runner and the server
together, and a hosted mode that refuses to start open (decisions D-hosted-proof-1 to
D-hosted-proof-4). Sign-in and roles are not built.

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
- **The server cannot act, twice over.** Its import graph reaches nothing that runs a task or
  answers a gate (`test/ui/imports.test.ts`), and now its process holds no runner either: the
  rule is a process boundary as well as a rule about imports. It still opens `$OFS_HOME`
  read-only.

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
bent, and it is the owner's to accept (decision D-hosted-proof-4). So
the token must be one that cannot be guessed from its digest: make it with
`openssl rand -hex 32`, and never choose it by hand.

**What this does not give yet.** The page itself cannot be opened in a browser against a server
that asks for the token: a browser sends no `Authorization` header for a page or an event stream.
Until sign-in is built, a hosted server is read with a client that sends the header (`curl`, an
agent), or through a proxy of your own that adds it. The connection is plain HTTP: on a network the
token and everything read travel in the clear unless something in front of the server speaks TLS.
One token is one identity: it names no person and has no role.

### The rules, and what holds each

The server that `ofs start --serve` supervises is the one function `ofs ui --next` starts
(`startAppServer`), so a rule held for one is held for both. Every file of `test/ui/` runs
against that server (the `next-server` project of `vitest.config.ts`);
`test/runtime/serve.test.ts` asks the server of a running `ofs start --serve` once more, with a
task in flight.

| Rule | Written in | Held by |
| --- | --- | --- |
| Listens on loopback only, unless told one address and given access control | [Security model](#security-model); [`ui-transition.md`](design/ui-transition.md), section 10 | `test/ui/server.test.ts` ("binding"); `test/runtime/serve-host.test.ts` ("stays on loopback…", "starts on another address…") |
| Answers only to its own `Host` | the same | `test/ui/server.test.ts` ("refuses with 403 any Host…"); `serve.test.ts` ("keeps every rule…"); `test/app/access.test.ts` ("answers only to the name…") |
| One policy on every response, errors included; no CORS header; no cookie | the same | `test/ui/server.test.ts` ("sends the security headers…"); `test/app/server.test.ts`; `serve.test.ts` ("keeps every rule…"); `access.test.ts` (the 401 and the 403) |
| Two narrower policies for framed content | the same | `test/ui/documents.test.ts`, `test/ui/inbox.test.ts` |
| Serves only its own built files, by name | the same | `test/ui/server.test.ts` ("serves the page and its files…"); `test/app/server.test.ts` |
| Reads only: every store opened read-only | the same | `test/ui/readonly.test.ts` |
| Cannot act: its import graph reaches nothing that runs a task or answers a gate | the same | `test/ui/imports.test.ts`, which also starts from `src/cli/actions/serve.ts` and `control-room.ts`, all that the server's process runs. Under `ofs start --serve` it is a process boundary too: the server's process holds no runner (`test/runtime/serve-supervised.test.ts`) |
| No path of this machine in an answer, but for the one about a task | the same | `test/ui/no-paths.test.ts` |
| GET only. Nothing is written, so there is no body to limit and no write to hold to its origin: both arrive with the first acting route | the same | `test/ui/server.test.ts` ("answers only GET…"); `serve.test.ts` ("keeps every rule…") |
| Text of a log is never markup | the same | the page's own check (`app/quality/source-rules.ts`, `app/src/page-source.test.ts`) |
| Every library of the page runs under the policy | [`proof-results.md`](design/proof-results.md) | `test/browser/next/proof.test.ts` (`npm run test:browser`), on the same server function; by hand once on `ofs start --serve` |
| The runtime never stores or logs a credential value, and reads one only from a request, to hash it | [`CONTRIBUTING.md`](../CONTRIBUTING.md), bent as said above | `serve-host.test.ts` ("…keeps the token nowhere"); `access.test.ts` ("refuses a value that is not a digest, without repeating it") |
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
- **Requests from another site.** A browser that holds a session will send it with requests from
  any page; sign-in brings a cookie, and with it the `Origin` check and the `SameSite` rule that
  section 10 of the plan already names for the acting routes.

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
`release-train`, is registered but never run: it is the blueprint the map view needs — a nested
build scope, three loops back to an earlier stage, a gate a command opens (`x-ofs.openIf`),
per-stage `maxVisits`, a permission rule of its own (`x-ofs.permissions`), and a worker that
`extends` a shared component from the local registry in `components/` beside the factories. Human
actions go through `runtime/human.ts`, nearly all as a non-interactive operator, so the log carries
what such an operator leaves; one gate answer (the completed task's `ship`) is recorded as a
person's at a terminal, so a reader can tell the two apart. `fixture.json` maps each
role to its task and gate ids. Counts, costs and texts are the same on every run; ids and commit
SHAs differ. The fixture's clock ends on 2026-03-08; ages on the page are measured against the real
clock unless a test passes the fixture's.

## Browser tests

```sh
npm run test:browser
```

Builds, then drives the page (`dist/ui/app`) in a real browser with Playwright (a pinned dev dependency), from
vitest (`vitest.browser.config.ts`). Not part of `npm test`. The browser is chosen by
`OFS_UI_BROWSER`: `chrome` (default: the installed Google Chrome; nothing is downloaded),
`msedge`, or `chromium` (Playwright's own build: run `npx playwright install chromium` first; CI
does this and sets `OFS_UI_BROWSER=chromium`).

The fixture home of a run is made in a folder of that run's own (`mkdtemp` under `/tmp` when the
machine has a writable one, else the system temporary folder) and removed again when the run ends:
two runs at the same time never share one, and no fixed path is in the tests or in this document
(decision 197). The base is preferred for carrying no user name, because the fixture's paths are
in the screenshots.

The tests are in `test/browser/app/`. They check each view's content on the fixture home, that markup in a reply shows as text with no
dialog, that **no request leaves the page's origin** (all others are intercepted and fail the
test), that there is no CSP violation or console error, that an appended event shows within 2 s
without a reload, that a gate's answer command can be reached and copied with the keyboard only
(on the overview and in the inbox), that the inbox's evidence frame runs no script (a script put
into it does not execute) and makes no request outside the origin, that "not live since" shows
when the stream stops, and that no view scrolls sideways in a window from 1360 px down to 320 px
wide, under each built-in theme. For what the page says
in words: that "Needs you" carries what it counts and the document title the same count, that a
failed task shows its `ofs retry` command with the note that only a person runs it, that the
overview says whether a runner is alive and the header badge names the event feed, that a
`running` task with no runner says so in the list, on the board and on its page, that the
Finished column sorts the list and the address keeps the sort, that no status meaning is cut off,
that Rework is stated in the same words in the list and in the Numbers view, that a task's stage
summary names who ran each visit and links into the timeline, and that Duration, a cost gap and a
check with no output all say what they mean. For a task's **documents**: that the block lists them
with their kind, size, version and who attached them, that the chosen one is shown in a frame with
an empty `sandbox` attribute and no `allow-scripts`, and that the script inside the fixture's
mock-up does not run — the page's title, a global on it and the request it would make all stay
untouched. For the map: that every
stage of a flat and of a nested blueprint is drawn in its own box, that loops come out as back
edges, that a stage is reached and opened with the keyboard only and shows its definition, its
permission rules and its recent visits, that the live counts match the tasks, that zoom and fit
change the drawing and not the page, that each factory card and the navigation reach it, that a
checkout whose folder is gone makes it say the machine cannot run the factory while the graph
stays, that a factory that does not load shows its diagnostics and no graph, and that a review
stage names its reviewer candidates rather than one model. For the numbers:
that the fixture's values appear, that each range, scope and split control can be reached and
worked with the keyboard only and changes the numbers, that a number links to exactly the tasks
behind it, that a range in which nothing finished says so instead of showing zeros and offers the
next wider range that has something, that "all" says all time with the first and last finish and
never 1970, that refused requests are grouped by the class of the request, one line each, with the
commands behind them, and that a
command the log holds which carries `<script>` is shown as text. For the measure: that both
scorers show with their state, their pass rate and their verdicts, that every score of the
unvalidated one carries "unvalidated", that the run's cells hold the outcomes with the one that did
not run, that the chart draws a point per configuration with a cost and lists the one without under
it with the same values in a table, that the judge's cost stands apart, that a run of the list is
reached and opened with the keyboard only, and that a provider's message holding `<script>` is
shown as text. For improve: that the fixture's
patterns show with their counts, candidates first, with the thresholds and the roll-up's members;
that a candidate's `ofs improve --pattern` command and an open proposal's
`ofs improve dismiss` command can each be reached and copied with the keyboard only; that one
proposal opens with its changes, the event links into the task timelines, the diff command and the
bench commands, and a refused one with its reasons; that a record text holding `<script>` is shown
as text; and that a factory with no signal says so and what to do next.
The new page's tests are in `test/browser/next/`: each library does its work under the strict
policy, no request leaves the page's origin, a new event shows without a reload, and axe-core finds
no violation of any impact. Those of its frame (`shell*.test.ts`) draw each of its states, walk the
navigation by keyboard, follow an old address, and read the sidebar and the toast frame by frame.

axe-core runs on each view under each built-in theme, in light and dark, and must
find no serious or critical violation; it is injected in a separate browser context that bypasses
the CSP, so the other tests keep the strict policy.

Each run writes one screenshot per view, theme and colour scheme to
`test-output/ui-screenshots/app/<theme>/` (git-ignored). `OFS_UI_DOCS_SCREENSHOTS=1 npm run
test:browser` also rewrites the screenshots this document and the README show, in
`docs/images/ui/`: the Default theme in light, as the window first shows each view. The fixture of a run lives in that run's own temporary folder, whose name holds
no personal path, so none appears in a screenshot. The inbox shot waits until the evidence sheet's
frame has rendered, so the sheet is in the picture and not an empty slot.

## Adding a view

1. **Data.** Add a read-only route in `src/ui/server/api/<name>.ts` (a `Route` with a pattern and
   a `handle` that returns JSON, or a promise of it) and list it in `ROUTES` in
   `src/ui/server/routes.ts`. Read
   through `UiContext` (the `ReadHome` and the per-factory numbers index); never import
   `runtime/api.ts`, `runtime/runtime.ts` or `runtime/human.ts`. Put any new number in
   `src/numbers/` with unit tests. Add the response type to `src/ui/server/api-types.ts`.
2. **View.** Build it in `ui/src/views/<name>/`, as [`ui/README.md`](../ui/README.md) describes:
   the view's file, its parts from the component kit, and a `schema.ts` typed by the response type,
   so the compiler says when the page and the server drift apart. Add its address and its entry in
   the navigation to `ui/src/shell/routes.ts`, and show it from `ui/src/app.tsx`.
3. **Rules.** Every text from the API is untrusted: React writes it as text, and nothing writes
   markup from a string or loads anything from another origin (`ui/`'s gate fails on either). No
   inline style sets the look; tokens and `data-slot` names do, so themes reach it. Every status shows its shape and label. Every empty state says what to do,
   with the command. Use the accent colour only for what needs a person. Anything drawn is also
   available as text, as the map's list of stages is.
4. **Tests.** An HTTP test in `test/ui/`, the view's own tests in `ui/`, and a browser test in
   `test/browser/app/` (content, no outside request, axe under every theme in light and dark).

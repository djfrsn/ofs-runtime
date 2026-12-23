# The Dashboard

A page of the new control room ([`ui.md`](../ui.md#the-new-control-room---next)), in
[`app/src/pages/dashboard/`](../../app/src/pages/dashboard).

The **Dashboard** is the first page of the control room. From top to bottom it has:

- **Its title**, with a button **Add a factory** that shows the command to register one.
- **The runner**: whether one is alive (a green dot with a faint ring while it is), a pip for each slot
  (none over 8; blue when in use, an empty outline when free), how many slots are in use and how many
  tasks are queued. **Change** shows how to open the config file, where
  `limits.parallelRuns` sets how many tasks run at once. A second line says how many tasks wait to be
  run again and hold no slot ("2 more tasks wait to be run again and hold no slot."), when there are
  any, or, when no runner is alive, how to start it; at its end it says whether the page is live
  ("Live · updated just now"), which the top bar says only while it is not.
- **Inbox**, with how many wait, across every factory: a row for each open gate, failed task and held
  task, newest first. It is everything that waits on a person, which is more than the gates: the
  **Inbox** page of a factory and `ofs gates` list the open gates alone, the same ones as here
  (`test/ui/waits-on-a-person.test.ts`), so on a machine with failed tasks and no open gate this
  list has rows and the page's **Open** tab has none. A failed task that a person finished by hand
  (`ofs resolve`) waits on nobody and has no row; it stays on the Tasks page as "Failed, resolved". A row begins with the mark of its state: a yellow square for a task that waits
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

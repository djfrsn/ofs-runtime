# Automations

A page of the new control room ([`ui.md`](../ui.md#the-new-control-room---next)), in
[`app/src/pages/automations/`](../../app/src/pages/automations).

The page of one factory at `/<factory>/automations`: every automation of its files, what fires
each, and for a poll trigger its polls. It reads and changes nothing: every control that would act
is drawn where the design has it, switched off, and says "Not built yet". It is built to the
owner's boards `Automations`, `AutomationPoll` and `AutomationNew`.

## What it reads

- `GET /api/factory/<id>/automations`: each automation of `automations/<name>/automation.md` with
  its kind (`poll`, `schedule`, `hook` or `none`), its schedule, whether its file switches it off,
  whether `ofs start` polls it, since when it is armed, its last poll, when it is next due and how
  many polls failed in a row; whether a runner polls; and the name this machine claims under where
  an automation claims.
- `GET /api/factory/<id>/automations/<name>?limit=<n>`: the same automation and its last `n` polls
  (20 unless asked, 200 at most), newest first, each with the tasks it started (their title and
  state), what it refused and why, what it held and what another machine had claimed; how many
  polls are kept; and how many polls of the last 24 hours there were and how many failed.

Both answer a GET only, from stores opened read-only, and name no folder of this machine: the
factory's folder in a command's output is written `<factory>` and the home folder `~`. What a
command wrote and why a poll failed are cut to a length on the server and drawn as plain text.

The page follows the live stream: a poll that is recorded while it is open, and a task that
changes, are read again without a reload. Times ("2m ago") are read again every minute.

## The list

The head with **New automation**, which leads to the form. A line that says whether a runner polls
and how many automations it polls. Then one card for each automation: its picture by kind, its
name (which leads to its page), what fires it, the first line of its text, its last poll, when it
is next, and its file. **Run now** and **Active on this machine** are off.

A schedule that starts a task by itself and a hook are not built in the runtime: such an
automation is drawn with its card, quieter, and says "Not built yet" for when it is next.

States: no automation (what one is, and the command that lists them), files that cannot be read
(why, without a path), no runner, long names, loading, a server that does not answer, an answer
that cannot be read.

## One automation

At `/<factory>/automations/<name>`. The head with the switch, **Poll now** and **Open in editor**,
all off. Four numbers: the last poll, the next, the tasks its polls started (of the polls shown,
and it says so where more are kept), and the polls that failed in the last 24 hours. Then:

- **Trigger**: what its file says: how often, the command, how a task starts, the claim and the
  name this machine claims under.
- **Poll history**: a row for each poll with its time, its result, the items it saw, the new ones
  and the tasks it started. A row with more to say opens in place: why it failed, the end of the
  command's output, each task it started (a link to the task), each item it refused, held or found
  claimed. **Show older polls** asks for forty more, up to 200.
- **Items in the last poll**: what the last poll started, refused or held, by key.
- **Limits**: what the file sets (`maxItems`, `timeoutSeconds`, `claim.leaseSeconds`); parallel
  tasks and a queue are drawn as not built.

An automation that nothing fires has its head and its trigger and says that it has no poll.

## The form

At `/<factory>/automations/new/automation` (two parts, so an automation named `new` keeps its
page). Every field of the board is drawn, empty and off; **Cancel** leads back.

## Differences from the boards

| On the board | On the page | Why |
| --- | --- | --- |
| "Last task" on a card | "Last poll" | A poll is what is recorded; most polls start no task. |
| A switch that is green when on, with a small label | The kit's switch, with its "On"/"Off" word | The kit's part is not restyled for one page. |
| A picture for each automation by what it does | A picture by kind (poll, schedule, hook) | The files do not say what an automation is for. |
| A poll's duration, an item's title and when it was first seen, "already seen" items | Not drawn | No record holds them. |
| A check or a cross before `exit 0` | The kit's pill | The kit's rows draw a state as a pill. |
| The trigger's rows under hairlines | The kit's pairs, without | The kit's part. |
| Meters for parallel tasks and the queue | Two lines that say "Not built yet" | The runtime has neither limit. |
| The form's fields filled in, and the file drawn | Empty fields, no file | Nothing here is an automation of this factory. |
| The actions of an automation beside its title | Beside the way back, 36 px higher | The kit's head puts them there or under the text. |
| The line about the runner, 66 px high where its words wrap | 48 px, one line | The board's own least height; its words here are shorter. |
| The four numbers in cards 67 px high | 84 px | The kit's number card. |
| The trigger's card with 16 px around it, labels in a column of 108 px | 24 px around it, a column of 185 px | The kit's card and pairs. |
| "What it starts" as three cards with a picture and a line each | The kit's segments | The kit has no such choice, and none can be chosen yet. |
| A pill's words at 11.5 px, a switch's label at 12.5 px, icons drawn 1.7 px thick | 12 px, 14 px, 1.5 px | The kit's parts. |

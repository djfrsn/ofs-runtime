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
factory's folder in a command's output is written `<factory>` and the home folder `<home>`; any other path from a root of the disk is written `<path>`. What a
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

Measured with the board and the page drawn at one width (1440 px, a main column of 1166 px). The
boxes of the page are the boards' boxes: the line about the runner is 66 px high, a card of the
list 120, a number card 67, the columns of one automation 782 and 300 with 20 px between, the poll
history 538 for eight polls, the columns of the form 585 and 485. What is left:

| On the board | On the page | Why |
| --- | --- | --- |
| "Last task" on every card | "Last task" where a kept poll started one; "Last poll" where none did, or where the last poll failed | A poll is what is recorded; most polls start no task. |
| A picture for each automation by what it does | A picture by what fires it: poll, schedule (the sun), hook; the bars and the trophy are in the kit and no file asks for them | The files do not say what an automation is for. |
| `exit 0 · 1.2s`, an item's title and when it was first seen, "Already seen" items | The exit alone; a started item has its task's title, the others say what was done with them | No record holds a poll's duration, an item's title or the items seen before. |
| Parallel tasks and Queued as meters with numbers | The same rows with empty meters, "Not built yet" | The runtime has neither limit. The limits a file does set stand above them in the same rows. |
| Controls of the form that work, filled in, and the file drawn | The same controls, off, with an example in grey where the board has a value; the file's card with its head and a sentence | The control room writes no file; nothing here is an automation of this factory. |
| "Poll now", "Open in editor", "Run now", "Create" in full ink | The kit's look of a button that is off | They do nothing yet, and say "Not built yet". |
| The line about the runner and the last card on `#fcfcfd` | `#fdfdfd`, the window's colour | No token is one step from the window; one level of 255. |
| A card that is not polled at 86% | Only its picture is quieter | Words at 86% fall under the contrast the checks require (D-automations-10). |
| The way back 16 px high | 19.5 px, its words 1 px lower | The kit's head; the title under it stands where the board's does. |
| The form's line under its title on a line of 16 px | 20 px, 5 px lower; the form itself starts within 1 px of the board's | The kit's head. |
| A text under the title with code in it, 41.5 px | 40.5 px, so all below is 1 px higher on one automation | The page's text has no code in it. |

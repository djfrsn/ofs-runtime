# Automations

A page of the control room ([`ui.md`](../ui.md#the-page)), in
[`app/src/pages/automations/`](../../app/src/pages/automations).

The page of one factory at `/<factory>/automations`: every automation of its files, what fires
each, when it last started a task and when it is due next. One can be run now, and switched on or off, in
the list and on its own page, a self-improvement loop also in [the list of loops](improvement.md#the-loops). Nothing else is changed
from here, and a control for what is not built is drawn where the design has it, off, and says "Not
built yet". It is built to the
owner's boards `Automations`, `AutomationPoll` and `AutomationNew`.

## What it reads

- `GET /api/factory/<id>/automations`: each automation of `automations/<name>/automation.md` with
  its kind (`poll`, `schedule`, `hook` or `none`), its schedule, whether its file switches it off,
  which loop it says it is, what it watches in the log, whether it has improvements proposed for that, why it
  starts nothing now and its `maxOpen`, whether `ofs start` fires it by itself, a request to run it that waits, since when a poll is armed,
  its last run, the last one that started a task, when it is next due and how many failed in a row;
  whether a runner is on; whether the agents are asked for complaints; and the name this machine claims
  under where an automation claims.
- `GET /api/factory/<id>/automations/<name>?limit=<n>`: the same automation and its last `n` polls, or starts of its task
  (20 unless asked, 200 at most), newest first, each with the tasks it started (their title and
  state), what it refused and why, what it held and what another machine had claimed; how many
  polls are kept; and how many polls of the last 24 hours there were and how many failed.

Both answer a GET only, from stores opened read-only, and name no folder of this machine: the
factory's folder in a command's output is written `<factory>` and the home folder `<home>`; any other path from a root of the disk is written `<path>`. What a
command wrote and why a poll failed are cut to a length on the server and drawn as plain text.

The page follows the live stream: a poll that is recorded while it is open, and a task that
changes, are read again without a reload. Times ("2m ago") are read again every minute.

## What it does

**Run now**, and **Poll now** on the page of a poll, send `POST /api/act/automation/run`
([ui.md](../ui.md#acting-from-the-page)), which does what
[`ofs triggers run`](../cli.md#ofs-triggers-run-automation---factory-f---json) does. A toast says that
the runner takes it at its next look, or that nothing starts until a runner is on, with `ofs start`.
Until a runner has taken it the card and the page say who asked, when, and what it waits for. A
refusal is said with its reason and the command. With `--read-only` the button is off and its tooltip
has the command.

**The switch**, on the card and on the page of an automation, shows whether its file has it on, and says **On** or **Off** beside it. Pressing it opens a
dialog with the file and the line that is written, `enabled: true` or `enabled: false`; nothing is
written before **Switch on** or **Switch off** is pressed there. Then it sends
`POST /api/act/automation/switch` ([ui.md](../ui.md#acting-from-the-page)), which changes that one value,
or adds the line where the file has none, and leaves every other character as it was.

- Switched on, it runs at the next time of its schedule after that. No time that passed while it was off
  is made up. Switched off, it does not run from its next time on; the tasks it started go on, and a
  person can still run it. A runner that is on reads the files again at most once a minute, so a time that
  comes before it has read the change still goes by the file as it was.
- The change is in the factory's folder and is not committed. Commit the file to keep it.
- Only a person switches. For a delegate, an agent's session and a control room started with `--read-only`
  the dialog says why, and has no button to confirm.
- A factory that is read from a branch is refused, since a file in its folder would change nothing that
  runs. So is a file that was changed meanwhile, or is written in a form that cannot be edited in place. A
  toast gives the reason, and the switch stays as the file has it.

The switch is a part of its own (`AutomationSwitch`, `app/src/pages/automations/switch.tsx`). The
[loops of the Self-improvement page](improvement.md#the-loops) have it in each row, the list here in each card. The switch of the agents' complaints there (`ComplaintsSwitch`, in the same file) does the same with
`x-ofs.complaints` in `factory.yaml`, by `POST /api/act/complaints/switch`.

## The list

The head with **New automation**, which leads to the form below. A line that says whether a runner is on
and how many automations fire by themselves. Then one card for each automation: its picture by kind, its
name (which leads to its page), what fires it, the first line of its text, when it
last started a task, when it is due next, and its file. What stands between code marks in that line is drawn
as code. At its end are **Run now** and [the switch](#what-it-does), **On** or **Off**; one that is off names no next time. Times of day are the reader's; a schedule that is not simply "every so often" is
shown as it is written, in UTC.

A hook is not built in the runtime: such an automation is drawn with its card, quieter, and says "Not
built yet: only when asked" for when it is next.

States: no automation (what one is, and the command that lists them), files that cannot be read
(why, without a path), no runner, long names, loading, a server that does not answer, an answer
that cannot be read.

## One automation

At `/<factory>/automations/<name>`. The head with the switch, **Poll now** or **Run now**, and
**Open in editor**, which is off. Four numbers: the last poll, the next, the tasks its polls started (of the polls shown,
and it says so where more are kept), and the polls that failed in the last 24 hours. Then:

- **Trigger**: what its file says: how often, the command, how a task starts, the claim and the
  name this machine claims under. One that watches the log says what it watches, and how much is enough, in place
  of a command.
- **Poll history**: a row for each poll with its time, its result, the items it saw, the new ones
  and the tasks it started. A row with more to say opens in place: why it failed, the end of the
  command's output (of a poll that failed, or that listed nothing and said why), each task it started (a link to the task), each item it refused, held or found
  claimed. **Show older polls** asks for forty more, up to 200.
- **Items in the last poll**: what the last poll started, refused or held, by key.
- **Limits**: what the file sets (`maxItems`, `maxOpen`, `timeoutSeconds`, `claim.leaseSeconds`); parallel
  tasks and a queue are drawn as not built.

An automation without a poll has the same parts in its own words: its last and next start, **Start
history** with the task of each start and who asked for it, and **The last start**. One that nothing
fires by itself says so over them, and one that watches the grades of a scorer that is not validated says that it
starts nothing until it is, and why.

## The form

At `/<factory>/automations/new/automation` (two parts, so an automation named `new` keeps its
page). Every field of the board is drawn, empty and off; **Cancel** leads back. Of what it can start, a scorer pass and a
benchmark are drawn only while [experimental features](../ui.md#experimental-features) are on. The one automation that can
be made from the page today is a self-improvement loop, by [its own form](improvement.md#a-new-loop).

## Differences from the boards

Measured with the board and the page drawn at one width (1440 px, a main column of 1166 px). The
boxes of the page are the boards' boxes: the line about the runner is 66 px high, a card of the
list 120, a number card 67, the columns of one automation 782 and 300 with 20 px between, the poll
history 538 for eight polls, the columns of the form 585 and 485. What is left:

| On the board | On the page | Why |
| --- | --- | --- |
| "Last task" on every card | "Last task" where a kept poll started one; "Last poll" or "Last start" where none did, and before it where the last one failed | A poll is what is recorded; most polls start no task. |
| A picture for each automation by what it does | A picture by what fires it: poll, schedule (the sun), hook; the bars and the trophy are in the kit and no file asks for them | The files do not say what an automation is for. |
| `exit 0 · 1.2s`, an item's title and when it was first seen, "Already seen" items | The exit alone; a started item has its task's title, the others say what was done with them | No record holds a poll's duration, an item's title or the items seen before. |
| Parallel tasks and Queued as meters with numbers | The same rows with empty meters, "Not built yet" | The runtime has neither limit. The limits a file does set stand above them in the same rows. |
| Controls of the form that work, filled in, and the file drawn | The same controls, off, with an example in grey where the board has a value; the file's card with its head and a sentence | The control room writes only the file of a loop; nothing here is an automation of this factory. |
| "Open in editor", "Create" in full ink | The kit's look of a button that is off | They do nothing yet, and say "Not built yet". |
| A switch "Active on this machine" | A switch that says "On" or "Off", on its card and on its page, which writes the file | An automation is on or off in its file, for this machine only for now (D-run-now-8). |
| "Next: In 2m" | "Next: In 2m · 14:50" | The time of day, in the reader's time zone. |
| The line about the runner and the last card on `#fcfcfd` | `#fdfdfd`, the window's colour | No token is one step from the window; one level of 255. |
| A card that is not polled at 86% | Only its picture is quieter | Words at 86% fall under the contrast the checks require (510). |
| The way back 16 px high | 19.5 px, its words 1 px lower | The kit's head; the title under it stands where the board's does. |
| The form's line under its title on a line of 16 px | 20 px, 5 px lower; the form itself starts within 1 px of the board's | The kit's head. |
| A text under the title with code in it, 41.5 px | 40.5 px, so all below is 1 px higher on one automation | The page's text has no code in it. |

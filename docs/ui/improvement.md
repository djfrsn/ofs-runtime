# Self-improvement

A page of the new control room ([`ui.md`](../ui.md#the-new-control-room---next)), in
[`app/src/pages/improvement/`](../../app/src/pages/improvement).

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
when the record has it, else the command that shows it) and **Compare on the benchmark** (the
commands, which are the reader's to start). Beside them **Your answer**, which is read only: for
an open proposal **Approve** says that the runtime merges nothing and names the branch to merge with git, **Send back** is off, and **Reject** gives the command that
dismisses it; a proposal that is answered says what became of it. Under it is what the record
says: the proposal, its pattern, the worker and model of its session, its branch and repository
or its patch file, when it was started and what it cost. What an agent wrote is drawn as text.
No folder of the machine the runtime is on is shown, and the server sends none: the repository
goes by its name and the diff is read "in the repository's folder"; a patch file goes by its name,
and it and the commands of the benchmark are run in the folder of the proposal's record, which is
named by its path from the runtime's home (`factories/<factory>/improve/<proposal>`).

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

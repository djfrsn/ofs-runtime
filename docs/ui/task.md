# The page of a task

A page of the new control room ([`ui.md`](../ui.md#the-new-control-room---next)), in
[`app/src/pages/task/`](../../app/src/pages/task).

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
page. It is a page of its own, with an entry of its own (`page.ts` of its folder: the list's id, and
`of: "task"`), and gives
the steps through `crumbs`, as the page of a proposal does; the frame asks for them at every
drawing of the page, so they may read the task's name.

The page reads neither the task's `workspace` nor a repository's folder, so it is the same over
the answer that names them by whole paths and the one that names them from the runtime's home.

**The page answers a gate, and changes nothing else.** It answers as whoever started the control
room, with the rights the command line would give them
([`ui.md`](../ui.md#acting-from-the-page-ofs-ui---next-ofs-start---serve)); the design's PIN and
its unlock step are not built and not drawn (the owner dropped the PIN). The form of a gate that
waits is the design's: **Your answer** with one card for each of the gate's answers (none for a
gate that takes any words), **Note to** the stage's worker, and the row **Send back to…**
(switched off) and **Answer**. It asks the server what this session may do at this gate
(`GET /api/session/gate/<gate>`) and is drawn by the answer:

| The session | The form |
| --- | --- |
| may answer (a person) | As the design has it. **Answer** sends the chosen answer, and the note as its text when it is not blank (`POST /api/act/answer`) |
| may answer as a delegate | The same, with "As *name*, a delegate" at the end of the line of **Your answer**. An answer the delegate's rule does not allow is a card that cannot be chosen, and says so |
| may not answer (a control room an agent started without a delegate, one started with `--read-only`, a delegate with no rule for this gate, a hosted one) | Marked **Read only**, with **Answer** switched off. Directly under the row is the command for the answer that is chosen, with the note as its text (`ofs answer <gate> <answer> --text '<note>'`, quoted for a shell), and the server's reason |

From the click until the page has read the task again, **Answer** shows the mark of something
under way and takes no second click. The page never shows the gate as answered on a guess: it reads
the task again when the server has taken the answer, and the gate becomes a row of what happened
by that read. When no runner is alive a toast says that the task goes on when one starts. An
answer the server refuses changes nothing: its reason stands under the form, said at once to a
screen reader, with the command that gives the same answer from a terminal, and what was chosen
and typed stays. The page then asks again what the session may do and what the task is. When the
gate is no longer open (somebody else answered it, or the task ended), the reason is a toast, and
the page shows the gate as it was answered. A server that was started again has a new token, so the page asks for the session once
more and sends the answer again before it reports a refusal.

Where the design has another form that is sent, the page has the command to copy instead:

| In the design | On the page |
| --- | --- |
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

- **The PIN and the lock** (the boards `LockedActions` and `PinUnlock`): who may act is decided by
  who started the control room, so there is nothing to unlock.
- **Criteria changed with an answer.** `POST /api/act/answer` takes them as `ofs answer` does; no
  board draws a form for them at a gate, so the page sends none.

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
- **The Documents view** (the board `RunEvidence`, its Documents tab): the tab is drawn and
  switched off with "Not built yet". The row of tabs is the kit's `Tabs`, whose type is 14 pixels
  with 16 between tabs where the boards have 13.5 and 22: the kit has no size for it that leaves
  other pages as they are; the Evidence tab has no count (the board's is the number of proofs).

## The acceptance criteria

The criteria of a task are read at every moment of its life, from `GET /api/task/<id>/evidence`
(asked for before the page is drawn, with the task and the map, so that nothing moves; a server
without the route leaves the Evidence tab off and the timeline as it was). They are the words of
`ofs show`: the list in force with its ids, who proposed it, at which gate it was approved and by
whom, and what answers at gates did to single criteria.

- **In what happened**, a line stands where the criteria came or changed, and opens to the card in
  place: "Started with 3 acceptance criteria" where the task began with them, "Proposed 3 acceptance
  criteria" under the stage that proposed them, "Approved 3 acceptance criteria at gate criteria"
  after that gate's row, and "Criteria changed at gate ship: added 1, changed 1, removed 1" after a
  gate whose answer changed them. The lines are found by what the log says (the proposal's time, the
  gate and time of each answer), not by the name of a stage. Opening one moves nothing over it; the
  card rises in 160 ms and leaves in 120.
- **The card** (the board's "Acceptance criteria" card, and the first part of the **Evidence**
  view): each criterion with its id and a mark. While a proposal waits at its gate the card lists
  the proposed criteria and says "3 proposed, not in force until gate criteria is answered"; a
  worker that could propose none says why. In force, the head says where the list is from. After a
  review each criterion is met or not met with the review's evidence, and the head counts them ("2
  of 3 met"); under a proof plan (docs/proof.md) it counts what is proven and says by which kind of
  proof, with "flagged proof" where a test file changed after the proof. A criterion an answer
  changed or added says at which gate, by whom and when; one that was removed stays in the list,
  struck through. A list that changed after the last review says "not reviewed since they changed".

What differs from the board: the board's rows are one line of words; the page puts the id before
them and lets them wrap. The board's head says "From the spec" at its end; the page says the real
source, on a second line where it does not fit (the first row then starts 20 pixels lower). "Evidence"
at the end of a row is on the first row only, in the timeline's card, and leads to the Evidence view.
The Proofs and Integrity sections of the board, the recorded decisions and the Documents view are
not on the page yet.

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
